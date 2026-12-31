//! Construction des messages Discord (embeds) — fonctions PURES, sans réseau.
//!
//! Un seul constructeur par type de notification, utilisé à la fois par :
//!   - l'envoi réel (`notify.rs`),
//!   - l'aperçu de l'onglet Discord › Notifications (`preview_discord_embed`),
//!   - le bouton « Envoyer un exemple » (`send_discord_test_notification`).
//! L'aperçu affiché dans l'interface est donc, par construction, ce que Discord reçoit.
//!
//! Charte commune : un titre d'état (une icône), des champs sans icône, des valeurs en
//! police fixe, un pied de page `RenCodeX · <type>` et un horodatage. Aucune image
//! hébergée à l'extérieur (liens imgur fragiles, rejetés par Discord s'ils sont vides).
//!
//! Choix des champs : `enabled` est la liste EXACTE des champs à afficher. Une liste
//! vide signifie « aucun champ » (titre + pied de page seulement) ; les valeurs par
//! défaut d'un type jamais configuré sont fournies en amont (`fields_for`).

use chrono::Utc;
use serde_json::{json, Value};

use crate::models::{EncodeSummary, FileResult, FileStatus, MachineSummary};

pub const BOT_NAME: &str = "RenCodeX";

/// Couleurs des embeds (barre latérale).
pub mod color {
    pub const SUCCESS: u32 = 0x2ECC71;
    pub const WARNING: u32 = 0xC8882A;
    pub const DANGER:  u32 = 0xE74C3C;
    pub const INFO:    u32 = 0x3498DB;
    pub const STATS:   u32 = 0x9B59B6;
    /// État inactif ou retour sans effet (bot).
    pub const NEUTRAL: u32 = 0x95A5A6;
}

// Limites de l'API Discord (https://discord.com/developers/docs/resources/message#embed-object-embed-limits)
const FIELD_NAME_MAX: usize = 256;
const FIELD_VALUE_MAX: usize = 1024;
const DETAIL_BUDGET: usize = 980;
const DETAIL_MAX_LINES: usize = 10;

// ── Mise en forme ───────────────────────────────────────────────────────────

/// Coupe à `max` CARACTÈRES (jamais au milieu d'un caractère multi-octets) et ajoute « … ».
pub fn truncate_chars(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_string();
    }
    let mut out: String = s.chars().take(max.saturating_sub(1)).collect();
    out.push('…');
    out
}

/// Texte mis entre backticks, sans retour à la ligne ni backtick interne.
pub fn inline_code(s: &str) -> String {
    let clean: String = s
        .chars()
        .map(|c| match c {
            '`' => '\'',
            '\n' | '\r' => ' ',
            c => c,
        })
        .collect();
    if clean.trim().is_empty() {
        "—".to_string()
    } else {
        format!("`{}`", clean.trim())
    }
}

/// Bloc de code multi-lignes qui ne peut pas être refermé par le texte qu'il contient.
pub fn code_block(s: &str, max: usize) -> String {
    let clean = s.replace("```", "'''");
    format!("```\n{}\n```", truncate_chars(clean.trim(), max))
}

pub fn fmt_duration(seconds: u64) -> String {
    let h = seconds / 3600;
    let m = (seconds % 3600) / 60;
    let s = seconds % 60;
    if h > 0 { format!("{h}h {m:02}m {s:02}s") }
    else if m > 0 { format!("{m}m {s:02}s") }
    else { format!("{s}s") }
}

/// Durée tolérante aux valeurs aberrantes (NaN, infini, négatif) → « — ».
fn fmt_duration_f(secs: f64) -> String {
    if secs.is_finite() && secs >= 0.0 { fmt_duration(secs as u64) } else { "—".to_string() }
}

pub fn fmt_size(mb: f64) -> String {
    let abs = mb.abs();
    if abs >= 1024.0 { format!("{:.2} GB", mb / 1024.0) }
    else if abs >= 100.0 { format!("{:.0} MB", mb) }
    else { format!("{:.1} MB", mb) }
}

fn gain_pct(original_mb: f64, encoded_mb: f64) -> f64 {
    if original_mb > 0.0 { 100.0 * (original_mb - encoded_mb) / original_mb } else { 0.0 }
}

/// « −62.6% » (réduction) ou « +3.0% » (sortie plus grosse que la source).
fn fmt_reduction(original_mb: f64, encoded_mb: f64) -> String {
    let g = gain_pct(original_mb, encoded_mb);
    if g >= 0.0 { format!("−{:.1}%", g) } else { format!("+{:.1}%", -g) }
}

fn field(name: &str, value: impl AsRef<str>, inline: bool) -> Value {
    let v = value.as_ref();
    let v = if v.trim().is_empty() { "—" } else { v };
    json!({
        "name":   truncate_chars(name, FIELD_NAME_MAX),
        "value":  truncate_chars(v, FIELD_VALUE_MAX),
        "inline": inline,
    })
}

/// Liste de champs activés (liste vide = aucun champ).
struct Enabled<'a>(&'a [String]);

impl Enabled<'_> {
    fn has(&self, id: &str) -> bool {
        self.0.iter().any(|f| f == id)
    }
}

/// Remplace `{nom}` par sa valeur en UNE passe : une valeur qui contiendrait elle-même
/// `{autre}` n'est pas réinterprétée, et un `{inconnu}` reste tel quel.
pub fn resolve_note(note: &str, vars: &[(&str, String)]) -> String {
    let mut out = String::with_capacity(note.len());
    let mut rest = note;
    while let Some(start) = rest.find('{') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        match after.find('}') {
            Some(end) => match vars.iter().find(|(k, _)| *k == &after[..end]) {
                Some((_, v)) => {
                    out.push_str(v);
                    rest = &after[end + 1..];
                }
                None => {
                    out.push('{');
                    rest = after;
                }
            },
            None => {
                out.push_str(&rest[start..]);
                rest = "";
            }
        }
    }
    out.push_str(rest);
    out
}

fn push_note(fields: &mut Vec<Value>, note: &str, vars: &[(&str, String)]) {
    let resolved = resolve_note(note.trim(), vars);
    if !resolved.trim().is_empty() {
        fields.push(field("Note", resolved, false));
    }
}

fn embed(title: String, color: u32, footer: &str, fields: Vec<Value>) -> Value {
    json!({
        "title":     truncate_chars(&title, 256),
        "color":     color,
        "fields":    fields,
        "footer":    { "text": format!("{BOT_NAME} · {footer}") },
        "timestamp": Utc::now().to_rfc3339(),
    })
}

/// Mention à ajouter à un message (erreur / résumé). IDs numériques (snowflakes) uniquement :
/// toute autre saisie est ignorée, ce qui empêche d'injecter `@everyone` ou un tag arbitraire.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Mention {
    pub user_id: String,
    pub role_id: String,
}

fn clean_snowflake(raw: &str) -> String {
    let t = raw.trim();
    if (1..=20).contains(&t.len()) && t.chars().all(|c| c.is_ascii_digit()) {
        t.to_string()
    } else {
        String::new()
    }
}

impl Mention {
    pub fn new(user_id: &str, role_id: &str) -> Self {
        Self { user_id: clean_snowflake(user_id), role_id: clean_snowflake(role_id) }
    }
    pub fn is_empty(&self) -> bool {
        self.user_id.is_empty() && self.role_id.is_empty()
    }
}

/// Mention configurée pour un type de notification (`"error"` ou `"summary"`).
/// Vide si l'option est désactivée ou si aucun ID valide n'est renseigné.
pub fn mention_for(cfg: &crate::models::AppConfig, notif_type: &str) -> Mention {
    let on = match notif_type {
        "error"   => cfg.discord_mention_on_error,
        "summary" => cfg.discord_mention_on_summary,
        _ => false,
    };
    if on {
        Mention::new(&cfg.discord_mention_user_id, &cfg.discord_mention_role_id)
    } else {
        Mention::default()
    }
}

/// Ajoute la mention au début du `content` et l'autorise explicitement dans
/// `allowed_mentions` (seuls cet utilisateur / ce rôle peuvent être notifiés).
pub fn with_mention(mut p: Value, m: &Mention) -> Value {
    if m.is_empty() {
        return p;
    }
    let mut tags = Vec::new();
    let mut users = Vec::new();
    let mut roles = Vec::new();
    if !m.user_id.is_empty() {
        tags.push(format!("<@{}>", m.user_id));
        users.push(m.user_id.clone());
    }
    if !m.role_id.is_empty() {
        tags.push(format!("<@&{}>", m.role_id));
        roles.push(m.role_id.clone());
    }
    let prefix = tags.join(" ");
    let content = match p["content"].as_str() {
        Some(c) if !c.is_empty() => format!("{prefix} {c}"),
        _ => prefix,
    };
    p["content"] = json!(content);
    p["allowed_mentions"] = json!({ "parse": [], "users": users, "roles": roles });
    p
}

fn payload(embed: Value, content: Option<&str>) -> Value {
    let mut p = json!({
        "embeds": [embed],
        // Jamais de @mention déclenchée par un nom de fichier ou un message d'erreur.
        "allowed_mentions": { "parse": [] },
    });
    if let Some(c) = content {
        p["content"] = json!(c);
    }
    p
}

// ── Démarrage ───────────────────────────────────────────────────────────────

pub struct StartInfo<'a> {
    pub total_files: usize,
    pub total_size_mb: f64,
    pub crf: u32,
    pub preset: &'a str,
    /// Config audio réelle, ex. `AAC 192k`, `EAC3 copy`.
    pub audio_label: &'a str,
    /// Codec vidéo du lot : `hevc` | `h264` (ré-encodage) ; `copy` si la vidéo est copiée.
    pub video_codec: &'a str,
}

/// Libellé du champ « Codec » : suit le codec réellement utilisé (`hevc` par défaut, comme `build_ffmpeg_args`).
fn codec_display(video_codec: &str) -> String {
    match video_codec.trim().to_ascii_lowercase().as_str() {
        "h264" => "H.264 NVENC".into(),
        "copy" => "Copie (sans ré-encodage)".into(),
        _ => "H.265 NVENC".into(),
    }
}

/// Champs : `files`, `size`, `crf`, `preset`, `audio`, `codec`.
pub fn build_start(info: &StartInfo, enabled: &[String], note: &str) -> Value {
    let on = Enabled(enabled);
    let size = fmt_size(info.total_size_mb);
    let preset = info.preset.to_uppercase();

    let mut f = Vec::new();
    if on.has("files")  { f.push(field("Fichiers", inline_code(&info.total_files.to_string()), true)); }
    if on.has("size")   { f.push(field("Taille totale", inline_code(&size), true)); }
    if on.has("crf")    { f.push(field("CRF", inline_code(&info.crf.to_string()), true)); }
    if on.has("preset") { f.push(field("Preset", inline_code(&preset), true)); }
    if on.has("audio")  { f.push(field("Audio", inline_code(info.audio_label), true)); }
    if on.has("codec")  { f.push(field("Codec", inline_code(&codec_display(info.video_codec)), true)); }
    push_note(&mut f, note, &[
        ("files",  info.total_files.to_string()),
        ("size",   size.clone()),
        ("crf",    info.crf.to_string()),
        ("preset", preset.clone()),
        ("audio",  info.audio_label.to_string()),
    ]);

    payload(embed("🎬 Encodage démarré".into(), color::INFO, "Démarrage", f), None)
}

// ── Progression ─────────────────────────────────────────────────────────────

pub struct ProgressInfo<'a> {
    pub file_name: &'a str,
    /// Index du fichier en cours, à partir de 0.
    pub file_index: usize,
    pub file_total: usize,
    pub percent: f64,
    pub speed: f64,
    pub remaining_secs: f64,
    pub elapsed_secs: f64,
}

const BAR_WIDTH: usize = 15;

fn progress_bar(percent: f64) -> String {
    let filled = ((percent / 100.0) * BAR_WIDTH as f64) as usize;
    let filled = filled.min(BAR_WIDTH);
    format!("{}{}", "█".repeat(filled), "░".repeat(BAR_WIDTH - filled))
}

/// Champs : `file`, `bar`, `speed`, `remaining`, `started`.
pub fn build_progress(info: &ProgressInfo, enabled: &[String], note: &str) -> Value {
    let on = Enabled(enabled);
    let pct = if info.percent.is_finite() { info.percent.clamp(0.0, 100.0) } else { 0.0 };
    let remaining = fmt_duration_f(info.remaining_secs);
    let speed = if info.speed.is_finite() && info.speed >= 0.0 { format!("{:.2}x", info.speed) } else { "—".into() };
    let position = format!("{}/{}", info.file_index + 1, info.file_total);
    let started_ts = Utc::now().timestamp() - info.elapsed_secs.max(0.0) as i64;

    let mut f = Vec::new();
    if on.has("file") {
        f.push(field(
            "Fichier",
            format!("{}\nFichier {} sur {}", inline_code(info.file_name), info.file_index + 1, info.file_total),
            false,
        ));
    }
    if on.has("bar")       { f.push(field("Progression", format!("{} **{:.1}%**", progress_bar(pct), pct), false)); }
    if on.has("speed")     { f.push(field("Vitesse", inline_code(&speed), true)); }
    if on.has("remaining") { f.push(field("Temps restant", inline_code(&remaining), true)); }
    if on.has("started")   { f.push(field("Début du fichier", format!("<t:{started_ts}:R>"), true)); }
    push_note(&mut f, note, &[
        ("file",      info.file_name.to_string()),
        ("index",     (info.file_index + 1).to_string()),
        ("total",     info.file_total.to_string()),
        ("percent",   format!("{:.1}%", pct)),
        ("speed",     speed.clone()),
        ("remaining", remaining.clone()),
    ]);

    payload(embed(format!("📈 Encodage en cours · {:.0}%", pct), color::INFO, &format!("Fichier {position}"), f), None)
}

// ── Fichier terminé ─────────────────────────────────────────────────────────

pub struct FileDoneInfo<'a> {
    pub file_name: &'a str,
    pub original_mb: f64,
    pub encoded_mb: f64,
    pub duration_secs: f64,
    pub crf: u32,
    pub preset: &'a str,
    /// Codec vidéo du job : `hevc` | `h264` ; `copy` si la vidéo n'a pas été ré-encodée.
    pub video_codec: &'a str,
}

/// Valeur du champ « Codec vidéo » de la notification « fichier terminé » : `H265` / `H264`
/// (nommage du reste de l'app). Toute valeur autre que `h264`/`copy` = HEVC, comme `build_ffmpeg_args`.
pub fn file_done_codec_label(video_codec: &str) -> &'static str {
    match video_codec.trim().to_ascii_lowercase().as_str() {
        "h264" => "H264",
        "copy" => "Copie",
        _ => "H265",
    }
}

/// Champs : `file`, `size`, `gain`, `duration`, `crf`, `preset`, `codec`.
pub fn build_file_done(info: &FileDoneInfo, enabled: &[String], note: &str) -> Value {
    let on = Enabled(enabled);
    let gain = gain_pct(info.original_mb, info.encoded_mb);
    let saved = fmt_size(info.original_mb - info.encoded_mb);
    let duration = fmt_duration_f(info.duration_secs);
    let preset = info.preset.to_uppercase();
    let codec = file_done_codec_label(info.video_codec);

    let (icon, title) = if gain < 0.0 {
        ("⚠️", "Fichier encodé (plus volumineux que la source)")
    } else if gain > 50.0 {
        ("🚀", "Fichier encodé")
    } else {
        ("✅", "Fichier encodé")
    };

    let mut f = Vec::new();
    if on.has("file") { f.push(field("Fichier", inline_code(info.file_name), false)); }
    if on.has("size") {
        f.push(field("Taille", format!("{} → {}", inline_code(&fmt_size(info.original_mb)), inline_code(&fmt_size(info.encoded_mb))), true));
    }
    if on.has("gain") {
        f.push(field("Gain", format!("{} ({})", inline_code(&format!("{:.1}%", gain)), inline_code(&saved)), true));
    }
    if on.has("duration") { f.push(field("Durée", inline_code(&duration), true)); }
    if on.has("crf")      { f.push(field("CRF", inline_code(&info.crf.to_string()), true)); }
    if on.has("preset")   { f.push(field("Preset", inline_code(&preset), true)); }
    if on.has("codec")    { f.push(field("Codec", inline_code(codec), true)); }
    push_note(&mut f, note, &[
        ("file",        info.file_name.to_string()),
        ("size_before", fmt_size(info.original_mb)),
        ("size_after",  fmt_size(info.encoded_mb)),
        ("gain",        format!("{:.1}%", gain)),
        ("saved",       saved.clone()),
        ("duration",    duration.clone()),
        ("crf",         info.crf.to_string()),
        ("preset",      preset.clone()),
        ("codec",       codec.to_string()),
    ]);

    payload(embed(format!("{icon} {title}"), color::SUCCESS, "Fichier terminé", f), None)
}

// ── Erreur ──────────────────────────────────────────────────────────────────

/// Champs : `file`, `error`.
pub fn build_error(file_name: &str, error_msg: &str, enabled: &[String], note: &str) -> Value {
    let on = Enabled(enabled);
    let error = truncate_chars(error_msg.trim(), 500);

    let mut f = Vec::new();
    if on.has("file")  { f.push(field("Fichier", inline_code(file_name), false)); }
    if on.has("error") { f.push(field("Erreur", code_block(&error, 900), false)); }
    push_note(&mut f, note, &[
        ("file",  file_name.to_string()),
        ("error", error.clone()),
    ]);

    payload(embed("❌ Erreur d'encodage".into(), color::DANGER, "Erreur", f), None)
}

// ── Bilan de session ────────────────────────────────────────────────────────

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Outcome { Success, Interrupted, Partial, Failed }

pub fn outcome(success: usize, errors: usize, cancelled: usize) -> Outcome {
    if errors > 0 && success == 0 { Outcome::Failed }
    else if errors > 0 { Outcome::Partial }
    else if cancelled > 0 { Outcome::Interrupted }
    else { Outcome::Success }
}

/// Une ligne par fichier, dans la limite de `DETAIL_MAX_LINES` lignes et `DETAIL_BUDGET`
/// caractères (une ligne n'est jamais coupée en deux).
fn detail_value(files: &[FileResult]) -> String {
    let mut out = String::new();
    let mut shown = 0usize;
    for f in files.iter().take(DETAIL_MAX_LINES) {
        let icon = match f.status {
            FileStatus::Ok        => "✅",
            FileStatus::Error     => "❌",
            FileStatus::Cancelled => "⏹️",
            FileStatus::Skipped   => "•",
        };
        let name = inline_code(&truncate_chars(&f.name, 42));
        let tail = match f.status {
            FileStatus::Ok => format!(
                " — {} → {} ({})",
                fmt_size(f.original_mb), fmt_size(f.encoded_mb), fmt_reduction(f.original_mb, f.encoded_mb),
            ),
            FileStatus::Error => f.error_msg.as_deref()
                .and_then(|m| m.lines().rev().find(|l| !l.trim().is_empty()))
                .map(|l| format!(" — {}", truncate_chars(&l.replace('`', "'"), 60)))
                .unwrap_or_default(),
            FileStatus::Cancelled => " — annulé".to_string(),
            FileStatus::Skipped => String::new(),
        };
        let line = format!("{icon} {name}{tail}\n");
        if out.chars().count() + line.chars().count() > DETAIL_BUDGET {
            break;
        }
        out.push_str(&line);
        shown += 1;
    }
    let hidden = files.len() - shown;
    if hidden > 0 {
        out.push_str(&format!("… et {hidden} autre{} fichier{}", if hidden > 1 { "s" } else { "" }, if hidden > 1 { "s" } else { "" }));
    }
    out.trim_end().to_string()
}

/// Vitesse moyenne du lot (« Lot terminé » fait le même calcul) : durée vidéo des fichiers encodés ÷ temps d'encodage.
pub fn average_speed(files: &[FileResult]) -> Option<f64> {
    let done = || files.iter().filter(|f| f.status == FileStatus::Ok && f.encode_secs > 0.0 && f.duration_secs > 0.0);
    let encode: f64 = done().map(|f| f.encode_secs).sum();
    (encode > 0.0).then(|| done().map(|f| f.duration_secs).sum::<f64>() / encode)
}

/// Récap de la machine, une ligne par composant ; une valeur illisible est nommée « indisponible ».
fn machine_value(m: &MachineSummary) -> String {
    const NONE: &str = "indisponible";
    let temp = |avg: Option<u32>, max: Option<u32>| match (avg, max) {
        (Some(a), Some(x)) => format!("{} (max {x} °C)", inline_code(&format!("{a} °C"))),
        _ => format!("température {NONE}"),
    };
    let load = |v: Option<u32>| v.map_or_else(|| format!("utilisation {NONE}"), |v| inline_code(&format!("{v} %")));
    format!(
        "Processeur : {} · {}\nCarte graphique : {} · {}\nEncodeur : {}",
        temp(m.cpu_temp_avg_c, m.cpu_temp_max_c), load(m.cpu_load_avg_pct),
        temp(m.gpu_temp_avg_c, m.gpu_temp_max_c), load(m.gpu_load_avg_pct),
        m.encoder_load_avg_pct.map_or_else(|| NONE.to_string(), |v| inline_code(&format!("{v} %"))),
    )
}

/// Champs : `files`, `gain`, `duration`, `saved`, `speed`, `quality`, `machine`, `detail`.
pub fn build_summary(summary: &EncodeSummary, enabled: &[String], note: &str) -> Value {
    let on = Enabled(enabled);

    let total     = summary.files.len();
    let success   = summary.files.iter().filter(|f| f.usable()).count();
    let suspect   = summary.files.iter().filter(|f| f.suspect()).count();
    let cancelled = summary.files.iter().filter(|f| f.status == FileStatus::Cancelled).count();
    let errors    = summary.files.iter().filter(|f| f.status == FileStatus::Error).count();

    let gain = gain_pct(summary.total_original_mb, summary.total_encoded_mb);
    let saved_mb = summary.total_original_mb - summary.total_encoded_mb;
    let saved = fmt_size(saved_mb);
    let duration = fmt_duration_f(summary.total_secs);

    let state = if suspect > 0 && errors == 0 { Outcome::Partial } else { outcome(success, errors, cancelled) };
    let (title, color, content) = match state {
        Outcome::Failed      => ("❌ Encodage échoué", color::DANGER,
            Some("❌ Aucun fichier n'a pu être encodé. Vérifiez votre configuration.")),
        Outcome::Partial     => ("⚠️ Encodage partiel", color::WARNING,
            Some("⚠️ Certains fichiers ont échoué. Consultez les logs pour plus d'informations.")),
        Outcome::Interrupted => ("⏹️ Encodage interrompu", color::WARNING,
            Some("⏹️ L'encodage a été interrompu.")),
        Outcome::Success     => ("✅ Encodage terminé", color::SUCCESS, None),
    };

    let mut f = Vec::new();
    if on.has("files") {
        let mut v = format!("{} réussis", inline_code(&format!("{success}/{total}")));
        if errors > 0 { v.push_str(&format!(" · {} en erreur", inline_code(&errors.to_string()))); }
        if cancelled > 0 { v.push_str(&format!(" · {} annulé{}", inline_code(&cancelled.to_string()), if cancelled > 1 { "s" } else { "" })); }
        f.push(field("Fichiers", v, true));
    }
    if on.has("gain")     { f.push(field("Gain total", inline_code(&format!("{:.1}%", gain)), true)); }
    if on.has("duration") { f.push(field("Durée", inline_code(&duration), true)); }
    if on.has("saved") && saved_mb > 0.0 {
        f.push(field("Espace libéré", inline_code(&saved), true));
    }
    if on.has("speed") {
        if let Some(speed) = average_speed(&summary.files) {
            f.push(field("Vitesse moyenne", inline_code(&format!("{speed:.1}×").replace('.', ",")), true));
        }
    }
    if on.has("quality") {
        if let (Some(metric), Some(score)) = (summary.quality_metric.as_deref(), summary.quality_score) {
            let value = if metric.eq_ignore_ascii_case("ssim") { format!("{:.3}", score) } else { format!("{:.1}", score) };
            f.push(field("Qualité moyenne", inline_code(&format!("{} {}", metric.to_uppercase(), value)), true));
        }
    }
    if on.has("machine") {
        if let Some(m) = &summary.machine {
            f.push(field("Machine (moyennes)", machine_value(m), false));
        }
    }
    if on.has("detail") && total > 0 {
        f.push(field("Détail", detail_value(&summary.files), false));
    }
    push_note(&mut f, note, &[
        ("files",     total.to_string()),
        ("success",   success.to_string()),
        ("errors",    errors.to_string()),
        ("cancelled", cancelled.to_string()),
        ("gain",      format!("{:.1}%", gain)),
        ("saved",     saved.clone()),
        ("duration",  duration.clone()),
    ]);

    payload(embed(title.into(), color, "Bilan", f), content)
}

// ── Statistiques cumulées (non configurable) ────────────────────────────────

pub fn build_stats(total_files: usize, total_original_mb: f64, total_encoded_mb: f64, total_duration_secs: f64) -> Value {
    let saved_mb = total_original_mb - total_encoded_mb;
    let gain = gain_pct(total_original_mb, total_encoded_mb);
    let average = if total_files > 0 { fmt_duration_f(total_duration_secs / total_files as f64) } else { "—".into() };

    let f = vec![
        field("Fichiers encodés", inline_code(&total_files.to_string()), true),
        field("Espace libéré", format!("{} ({})", inline_code(&fmt_size(saved_mb)), inline_code(&format!("{:.1}%", gain))), true),
        field("Temps total", inline_code(&fmt_duration_f(total_duration_secs)), true),
        field("Temps moyen / fichier", inline_code(&average), true),
    ];
    payload(embed("📊 Statistiques d'encodage".into(), color::STATS, "Statistiques", f), None)
}

// ── Exemples (aperçu de l'interface + bouton « Envoyer un exemple ») ───────

pub const SAMPLE_FILE: &str = "Mon.Film.2024.1080p.BluRay.mkv";

fn sample_summary() -> Option<EncodeSummary> {
    let file = |name: &str, original: f64, encoded: f64| json!({
        "job_id": name, "path": name, "name": name, "status": "ok",
        "original_mb": original, "encoded_mb": encoded,
        "duration_secs": 7200.0, "encode_secs": 1300.0, "error_msg": null,
    });
    serde_json::from_value(json!({
        "files": [
            file("Mon.Film.2024.1080p.BluRay.mkv", 8420.0, 3150.0),
            file("Serie.S01E01.1080p.WEB.mkv",     2310.0,  980.0),
            file("Serie.S01E02.1080p.WEB.mkv",     2290.0,  955.0),
        ],
        "total_original_mb": 13020.0,
        "total_encoded_mb":  5085.0,
        "total_secs":        3750.0,
        "machine": {
            "cpu_temp_avg_c": 68, "cpu_temp_max_c": 81, "cpu_load_avg_pct": 42,
            "gpu_temp_avg_c": 61, "gpu_temp_max_c": 67, "gpu_load_avg_pct": 27, "encoder_load_avg_pct": 88,
        },
    })).ok()
}

/// Message d'exemple pour un type de notification, avec les champs et la note donnés.
/// `None` si le type est inconnu.
pub fn sample_payload(notif_type: &str, enabled: &[String], note: &str) -> Option<Value> {
    match notif_type {
        "start" => Some(build_start(&StartInfo {
            total_files: 12, total_size_mb: 49_766.0, crf: 24, preset: "p5", audio_label: "AAC 192k", video_codec: "hevc",
        }, enabled, note)),
        "progress" => Some(build_progress(&ProgressInfo {
            file_name: SAMPLE_FILE, file_index: 1, file_total: 12,
            percent: 42.5, speed: 1.84, remaining_secs: 1_120.0, elapsed_secs: 960.0,
        }, enabled, note)),
        "file_done" => Some(build_file_done(&FileDoneInfo {
            file_name: SAMPLE_FILE, original_mb: 8_420.0, encoded_mb: 3_150.0,
            duration_secs: 1_325.0, crf: 24, preset: "p5", video_codec: "hevc",
        }, enabled, note)),
        "error" => Some(build_error(
            SAMPLE_FILE,
            "[hevc_nvenc @ 000001] OpenEncodeSessionEx failed: out of memory (10)\nError initializing output stream 0:0",
            enabled, note,
        )),
        "summary" => sample_summary().map(|s| build_summary(&s, enabled, note)),
        _ => None,
    }
}

// ── Erreurs HTTP de l'API Discord ───────────────────────────────────────────

/// Message lisible pour une réponse HTTP non réussie de Discord.
pub fn explain_http_error(status: u16, body: &str) -> String {
    let parsed: Option<Value> = serde_json::from_str(body).ok();
    let api_message = parsed.as_ref().and_then(|v| v["message"].as_str()).unwrap_or("").trim().to_string();
    let hint = match status {
        400 => "requête refusée par Discord (contenu invalide)",
        401 => "token invalide ou révoqué",
        403 => "permissions manquantes (Voir le salon / Envoyer des messages / Intégrer des liens)",
        404 => "salon introuvable (ID erroné, ou bot absent du serveur)",
        429 => "trop de requêtes, réessayez dans quelques secondes",
        500..=599 => "Discord rencontre un incident, réessayez plus tard",
        _ => "",
    };
    let mut out = format!("Discord HTTP {status}");
    if !api_message.is_empty() { out.push_str(&format!(" — {}", truncate_chars(&api_message, 200))); }
    if !hint.is_empty() { out.push_str(&format!(" → {hint}")); }
    out
}
