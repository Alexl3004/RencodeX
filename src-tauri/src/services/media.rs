//! Analyse et encodage des fichiers média

use std::process::Stdio;
use std::time::{Duration, Instant};

use tokio::process::Command;
use tokio::io::{AsyncBufReadExt, BufReader};
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;
use crate::naming::regex::{FFMPEG_FRAME, FFMPEG_OUT_TIME, normalize_hdr_tags};
use crate::services::eta::{RateEstimator, compute_eta};

use crate::models::{StreamInfo, EncodeJob, ProgressEvent, FileResult, EncodeSummary, StreamSubtitleRule};
use std::sync::atomic::Ordering;
use crate::state::{
    CANCEL, SKIP, PAUSE, ENCODING, CHILD_PID,
    PERCENT, SPEED, REMAINING, FILE_INDEX, FILE_TOTAL,
    store_f64, lock_meta,
};
use crate::utils::{filename_of, delete_partial_output, ffmpeg_path, ffprobe_path, normalize_lang, resolve_config};
use crate::services::notify::{
    discord_notify,
    discord_notify_start,
    discord_notify_file_done,
    discord_notify_error,
    discord_notify_progress,
};
use crate::commands::settings::load_config;

// ─── Piste de sous-titres « par défaut » ─────────────────────────────────────

/// Valeur de `default_sub_lang` : aucune piste de sous-titres par défaut.
pub const DEFAULT_SUB_NONE: &str = "__none__";

/// Met un argument entre guillemets s'il contient des espaces ou des caractères
/// spéciaux, pour que la commande affichée soit copiable/collable dans un terminal.
pub fn quote_arg(arg: &str) -> String {
    let needs_quote = arg.is_empty()
        || arg.chars().any(|c| c.is_whitespace() || "\"'$`\\&|;<>()[]{}*?!#~".contains(c));
    if needs_quote {
        format!("\"{}\"", arg.replace('"', "\\\""))
    } else {
        arg.to_string()
    }
}

/// Reconstruit la ligne de commande FFmpeg complète (pour affichage dans le front).
pub fn format_command_line(program: &str, args: &[String]) -> String {
    let mut out = quote_arg(program);
    for a in args {
        out.push(' ');
        out.push_str(&quote_arg(a));
    }
    out
}

/// Variante lisible : une option (et sa valeur) par ligne. Affichage uniquement —
/// pour copier/coller, utiliser `format_command_line`.
pub fn format_command_multiline(program: &str, args: &[String]) -> String {
    let mut out = quote_arg(program);
    for (i, a) in args.iter().enumerate() {
        if i > 0 && a.starts_with('-') && a.len() > 1 {
            out.push_str("\n  ");
        } else {
            out.push(' ');
        }
        out.push_str(&quote_arg(a));
    }
    out
}

/// Vrai si le titre d'une piste indique une piste « forcée » ou pour malentendants :
/// on évite de la choisir comme piste par défaut quand une piste complète existe.
pub fn is_forced_or_sdh_title(title: &str) -> bool {
    let t = title.to_lowercase();
    ["forced", "forcé", "force", "sdh", "malentendant", "sourd", "hearing", "closed caption", "cc"]
        .iter()
        .any(|k| {
            if *k == "cc" || *k == "force" {
                // mots courts : uniquement en mot entier (évite « enforcement », « accord »…)
                t.split(|c: char| !c.is_alphanumeric()).any(|w| w == *k)
            } else {
                t.contains(k)
            }
        })
}

/// Millisecondes → secondes décimales pour `-itsoffset` (ex. 1500 → "1.500", -250 → "-0.250").
/// Arithmétique entière : pas d'erreur d'arrondi flottant.
pub fn format_offset_secs(ms: i64) -> String {
    let sign = if ms < 0 { "-" } else { "" };
    let abs = ms.unsigned_abs();
    format!("{sign}{}.{:03}", abs / 1000, abs % 1000)
}

/// Choisit l'index (dans la liste des pistes de sortie) de la piste à marquer « par défaut ».
/// `tracks` = (langue, titre). Préfère une piste complète à une piste forcée/SDH de la
/// même langue ; à défaut, prend la première piste de cette langue.
pub fn pick_default_subtitle(tracks: &[(String, String)], wanted: &str) -> Option<usize> {
    let wanted = wanted.trim().to_lowercase();
    if wanted.is_empty() || wanted == DEFAULT_SUB_NONE {
        return None;
    }
    let same_lang = |t: &&(String, String)| t.0.trim().to_lowercase() == wanted;
    tracks
        .iter()
        .position(|t| same_lang(&t) && !is_forced_or_sdh_title(&t.1))
        .or_else(|| tracks.iter().position(|t| same_lang(&t)))
}

/// Arguments FFmpeg `-disposition:s:N` pour appliquer la piste par défaut.
///   - `wanted` vide  → aucun argument (les flags de la source sont conservés)
///   - `__none__`     → retire `default` de toutes les pistes
///   - une langue     → `+default` sur la piste choisie, `-default` sur les autres
///                      (les flags « forced » etc. ne sont jamais touchés)
///   - langue absente des pistes de sortie → aucun argument
pub fn subtitle_disposition_args(tracks: &[(String, String)], wanted: &str) -> Vec<String> {
    let wanted_trim = wanted.trim();
    if wanted_trim.is_empty() || tracks.is_empty() {
        return Vec::new();
    }
    let chosen = if wanted_trim == DEFAULT_SUB_NONE {
        None
    } else {
        match pick_default_subtitle(tracks, wanted_trim) {
            Some(i) => Some(i),
            None => return Vec::new(),
        }
    };
    let mut args = Vec::with_capacity(tracks.len() * 2);
    for i in 0..tracks.len() {
        args.push(format!("-disposition:s:{}", i));
        args.push(if Some(i) == chosen { "+default".to_string() } else { "-default".to_string() });
    }
    args
}

// ─── Corrections manuelles par piste (panneau « Pistes » d'un fichier) ──────

/// Réordonne des pistes selon `order` (index de flux SOURCE) : les pistes citées d'abord, dans
/// l'ordre cité, puis les autres dans l'ordre d'origine. Index inconnus ou répétés ignorés.
/// `order` vide → ordre d'origine inchangé.
pub fn order_streams<'a>(streams: Vec<&'a StreamInfo>, order: &[u32]) -> Vec<&'a StreamInfo> {
    let mut rest = streams;
    let mut out: Vec<&'a StreamInfo> = Vec::with_capacity(rest.len());
    for idx in order {
        if let Some(pos) = rest.iter().position(|s| s.index == *idx) {
            out.push(rest.remove(pos));
        }
    }
    out.extend(rest);
    out
}

/// `-metadata:s:<spec> title=…` imposé à la main (`spec` : `a:0`, `s:1`…). Un titre vide
/// SUPPRIME le tag (même mécanisme que `audio_title_args` en mode « clear »).
pub fn track_title_edit_args(spec: &str, title: &str) -> Vec<String> {
    vec![format!("-metadata:s:{spec}"), format!("title={title}")]
}

/// Fusionne les `-disposition:<kind>:N` AUTOMATIQUES (piste par défaut) et les choix MANUELS.
///
/// `kind` : `'a'` (audio) ou `'s'` (sous-titres) ; `manual[i]` = (défaut, forcé) de la piste de
/// SORTIE `i` (les pistes sans choix portent `(None, None)`).
///
/// - aucun choix manuel → `auto` repris tel quel (comportement historique inchangé) ;
/// - une piste « par défaut » désignée à la main → c'est la SEULE : toutes les autres perdent
///   `default`, y compris celles que les règles auto avaient choisies ;
/// - sinon, `default` retombe sur la règle auto pour les pistes sans choix ;
/// - `forced` n'est écrit que si l'utilisateur l'a demandé : sinon le flag de la source est conservé.
pub fn merge_dispositions(
    auto: &[String],
    kind: char,
    manual: &[(Option<bool>, Option<bool>)],
) -> Vec<String> {
    if manual.iter().all(|m| m.0.is_none() && m.1.is_none()) {
        return auto.to_vec();
    }
    let prefix = format!("-disposition:{kind}:");
    let mut auto_default: std::collections::HashMap<usize, bool> = std::collections::HashMap::new();
    for pair in auto.chunks(2) {
        if let [flag, val] = pair {
            if let Some(n) = flag.strip_prefix(prefix.as_str()).and_then(|n| n.parse::<usize>().ok()) {
                auto_default.insert(n, val.starts_with('+'));
            }
        }
    }
    let manual_pick = manual.iter().any(|m| m.0 == Some(true));
    let count = manual.len().max(auto_default.keys().max().map_or(0, |m| m + 1));
    let fl = |on: bool, name: &str| format!("{}{}", if on { '+' } else { '-' }, name);

    let mut args = Vec::new();
    for i in 0..count {
        let (m_def, m_forced) = manual.get(i).copied().unwrap_or((None, None));
        let def = m_def.or_else(|| {
            if manual_pick { Some(false) } else { auto_default.get(&i).copied() }
        });
        let mut val = String::new();
        if let Some(d) = def { val.push_str(&fl(d, "default")); }
        if let Some(f) = m_forced { val.push_str(&fl(f, "forced")); }
        if !val.is_empty() {
            args.push(format!("{prefix}{i}"));
            args.push(val);
        }
    }
    args
}

// ─── Métadonnées de sortie : titre du fichier et mention « encodeur » ───────

/// `EncodeJob::title_mode` : le titre de la source est conservé (défaut).
#[allow(dead_code)] // valeur par défaut : documentaire, le `_` des `match` la couvre
pub const TITLE_KEEP: &str = "keep";
/// `EncodeJob::title_mode` : le titre est supprimé.
pub const TITLE_CLEAR: &str = "clear";
/// `EncodeJob::title_mode` : le nom nettoyé devient le titre.
pub const TITLE_CLEANED: &str = "cleaned";

/// `EncodeJob::encoder_tag` : FFmpeg écrit sa mention habituelle (défaut).
#[allow(dead_code)] // valeur par défaut : documentaire, le `_` des `match` la couvre
pub const ENCODER_FFMPEG: &str = "ffmpeg";
/// `EncodeJob::encoder_tag` : les pistes encodées sont marquées « RenCodeX ».
pub const ENCODER_RENCODEX: &str = "rencodex";
/// `EncodeJob::encoder_tag` : mention minimale, sans numéro de version (`-fflags +bitexact`).
pub const ENCODER_NONE: &str = "none";

/// Valeur écrite dans le tag `encoder` des pistes quand `encoder_tag == "rencodex"`.
pub const ENCODER_BRAND: &str = "RenCodeX";

/// Texte sûr pour une valeur de métadonnée : sans caractères de contrôle
/// (retours à la ligne, tabulations…), sans espaces de bord.
pub fn sanitize_metadata_text(raw: &str) -> String {
    raw.chars().filter(|c| !c.is_control()).collect::<String>().trim().to_string()
}

/// Arguments FFmpeg du titre global du fichier de sortie.
///
/// - `keep` (et toute valeur inconnue) → rien : `-map_metadata 0` reporte le titre de la source ;
/// - `clear` → `-metadata title=` (une valeur vide SUPPRIME le tag, vérifié sur FFmpeg 6.1) ;
/// - `cleaned` → `-metadata title=<nom nettoyé>` ; un nom vide après nettoyage n'écrit rien
///   (on ne vide jamais un titre par accident).
pub fn title_metadata_args(mode: &str, cleaned_title: &str) -> Vec<String> {
    match mode {
        TITLE_CLEAR => vec!["-metadata".into(), "title=".into()],
        TITLE_CLEANED => {
            let t = sanitize_metadata_text(cleaned_title);
            if t.is_empty() {
                Vec::new()
            } else {
                vec!["-metadata".into(), format!("title={t}")]
            }
        }
        _ => Vec::new(),
    }
}

/// Arguments globaux (niveau fichier) de la mention « encodeur ».
///
/// Seul `none` ajoute quelque chose : `-fflags +bitexact` supprime les numéros de version
/// (« Lavf60.16.100 » → « Lavf » en MKV ; tag `encoder` du fichier absent en MP4).
///
/// ⚠ Le tag `encoder` du FICHIER ne peut pas être personnalisé : le muxer FFmpeg le réécrit
/// systématiquement (`-metadata encoder=RenCodeX` est ignoré en MKV comme en MP4, vérifié sur
/// FFmpeg 6.1). C'est pourquoi « rencodex » passe par les tags de PISTE (`encoder_stream_args`).
pub fn encoder_format_args(encoder_tag: &str) -> Vec<String> {
    if encoder_tag == ENCODER_NONE {
        vec!["-fflags".into(), "+bitexact".into()]
    } else {
        Vec::new()
    }
}

/// `-metadata:s:<spec> encoder=RenCodeX` pour une piste de sortie ENCODÉE (`spec` : `v:0`, `a:1`,
/// `s:0`, ou `a` pour toutes les pistes audio). Vide hors mode « rencodex ».
///
/// Seules les pistes que FFmpeg encode reçoivent la marque (celles qu'il marque lui-même
/// « Lavc… ») : une piste copiée garde le tag de sa source.
pub fn encoder_stream_args(encoder_tag: &str, spec: &str) -> Vec<String> {
    if encoder_tag == ENCODER_RENCODEX {
        vec![format!("-metadata:s:{spec}"), format!("encoder={ENCODER_BRAND}")]
    } else {
        Vec::new()
    }
}

// ─── Métadonnées de sortie : titres des pistes audio et chapitres ───────────

/// `EncodeJob::track_title_mode` : titres des pistes audio de la source conservés (défaut).
#[allow(dead_code)] // valeur par défaut : documentaire, le `_` des `match` la couvre
pub const TRACK_TITLE_KEEP: &str = "keep";
/// `EncodeJob::track_title_mode` : titres des pistes audio supprimés.
pub const TRACK_TITLE_CLEAR: &str = "clear";
/// `EncodeJob::track_title_mode` : titres réécrits « <Langue> <canaux> » (ex. « Français 5.1 »).
pub const TRACK_TITLE_NORMALIZE: &str = "normalize";

/// `EncodeJob::chapters_mode` : chapitres de la source conservés (défaut).
#[allow(dead_code)] // valeur par défaut : documentaire, le `_` des `match` la couvre
pub const CHAPTERS_KEEP: &str = "keep";
/// `EncodeJob::chapters_mode` : aucun chapitre dans la sortie.
pub const CHAPTERS_REMOVE: &str = "remove";

/// Disposition « usuelle » d'un nombre de canaux (`6` → `5.1`), ou `None` si inconnu / 0.
///
/// Le nombre de canaux (ffprobe `channels`) suffit : on ne se fie pas à `channel_layout`,
/// dont les variantes (`5.1(side)`, `5.1(back)`…) désignent toutes un 5.1.
pub fn channel_layout_label(channels: u32) -> Option<&'static str> {
    match channels {
        1 => Some("1.0"),
        2 => Some("2.0"),
        3 => Some("2.1"),
        4 => Some("4.0"),
        5 => Some("5.0"),
        6 => Some("5.1"),
        7 => Some("6.1"),
        8 => Some("7.1"),
        _ => None,
    }
}

/// Titre normalisé d'une piste audio : « Français 5.1 », « Anglais 2.0 »…
///
/// - langue inconnue (`und`, code hors table) → `None` : on ne remplace pas un titre par
///   un libellé inventé, le titre de la source est alors conservé ;
/// - nombre de canaux inconnu (analyse ancienne) ou sans disposition usuelle → la langue seule.
pub fn normalized_audio_title(lang: &str, channels: Option<u32>) -> Option<String> {
    let name = crate::utils::lang_display_name(lang);
    if name == "Inconnu" {
        return None;
    }
    Some(match channels.and_then(channel_layout_label) {
        Some(layout) => format!("{name} {layout}"),
        None => name.to_string(),
    })
}

/// `-metadata:s:<spec> title=…` d'une piste audio de sortie (`spec` : `a:0`, `a:1`…).
///
/// - `keep` (et toute valeur inconnue) → rien : le titre de la source est reporté ;
/// - `clear` → `title=` (valeur vide = tag SUPPRIMÉ, même mécanisme que le titre du fichier) ;
/// - `normalize` → `title=<Langue> <canaux>` ; langue inconnue → rien (voir `normalized_audio_title`).
///
/// `lang` est la langue EFFECTIVE de la piste (surcharges « und » déjà appliquées).
pub fn audio_title_args(mode: &str, spec: &str, lang: &str, channels: Option<u32>) -> Vec<String> {
    match mode {
        TRACK_TITLE_CLEAR => vec![format!("-metadata:s:{spec}"), "title=".into()],
        TRACK_TITLE_NORMALIZE => match normalized_audio_title(lang, channels) {
            Some(t) => vec![format!("-metadata:s:{spec}"), format!("title={t}")],
            None => Vec::new(),
        },
        _ => Vec::new(),
    }
}

/// Valeur de `-map_chapters` : `0` (chapitres de l'entrée 0, défaut) ou `-1` (aucun chapitre).
/// Toute valeur inconnue conserve les chapitres : on ne supprime jamais par accident.
pub fn chapters_map_value(mode: &str) -> &'static str {
    if mode == CHAPTERS_REMOVE { "-1" } else { "0" }
}

// ─── Métadonnées de sortie : tags globaux et pièces jointes ─────────────────

/// `EncodeJob::metadata_mode` : tags globaux de la source reportés (défaut).
#[allow(dead_code)] // valeur par défaut : documentaire, le `_` des `match` la couvre
pub const METADATA_KEEP: &str = "keep";
/// `EncodeJob::metadata_mode` : aucun tag global.
pub const METADATA_CLEAR: &str = "clear";
/// `EncodeJob::metadata_mode` : aucun tag global, sauf le titre de la source.
pub const METADATA_TITLE_ONLY: &str = "title_only";

/// `EncodeJob::attachments_mode` : aucune pièce jointe mappée (défaut = comportement historique).
#[allow(dead_code)] // valeur par défaut : documentaire, le `_` des `match` la couvre
pub const ATTACHMENTS_REMOVE: &str = "remove";
/// `EncodeJob::attachments_mode` : pièces jointes de la source reprises (`-map 0:t?`).
pub const ATTACHMENTS_KEEP: &str = "keep";

/// Arguments `-map_metadata` des tags GLOBAUX du fichier de sortie.
///
/// - `keep` (et toute valeur inconnue) → `-map_metadata 0` : tags de la source reportés
///   (commande historique, inchangée) ;
/// - `clear` / `title_only` → `-map_metadata:g -1` : aucun tag global reporté.
///
/// ⚠ Le suffixe `:g` est indispensable : un `-map_metadata -1` nu supprime AUSSI les tags de
/// piste (langue, titres) et ceux des pièces jointes (`filename` / `mimetype`) — sans eux,
/// FFmpeg refuse d'écrire une pièce jointe MKV (« Attachment stream has no filename tag »).
/// Vérifié sur FFmpeg 6.1 : avec `:g`, langues et pièces jointes sont conservées.
pub fn metadata_map_args(mode: &str) -> Vec<String> {
    match mode {
        METADATA_CLEAR | METADATA_TITLE_ONLY => vec!["-map_metadata:g".into(), "-1".into()],
        _ => vec!["-map_metadata".into(), "0".into()],
    }
}

/// Titre de la source à réécrire en mode `title_only` (`-metadata title=…`).
///
/// Vide si le mode n'est pas `title_only` ou si la source n'a pas de titre. L'appelant ne
/// l'ajoute que si `title_metadata_args` n'a rien écrit : « clear » / « cleaned » sont un choix
/// explicite de titre de sortie et l'emportent (deux `-metadata title=` seraient ambigus).
pub fn kept_source_title_args(metadata_mode: &str, source_title: &str) -> Vec<String> {
    if metadata_mode != METADATA_TITLE_ONLY {
        return Vec::new();
    }
    let t = sanitize_metadata_text(source_title);
    if t.is_empty() {
        Vec::new()
    } else {
        vec!["-metadata".into(), format!("title={t}")]
    }
}

/// `-map 0:t?` : reprend les pièces jointes de la source (polices ASS, jaquette).
///
/// - `remove` (et toute valeur inconnue) → rien : FFmpeg ne reprend pas les pièces jointes
///   avec des `-map` explicites (comportement historique) ;
/// - `keep` → `-map 0:t?` (le `?` rend le flux optionnel : source sans pièce jointe = pas d'erreur) ;
/// - MP4 → rien dans tous les cas : le muxer MP4 ne sait pas écrire de flux « attachment »
///   (FFmpeg échouerait), la demande est donc ignorée.
pub fn attachments_map_args(mode: &str, container: &str) -> Vec<String> {
    if mode == ATTACHMENTS_KEEP && container != "mp4" {
        vec!["-map".into(), "0:t?".into()]
    } else {
        Vec::new()
    }
}

/// Profondeur de bits d'une piste vidéo : `bits_per_raw_sample` si présent,
/// sinon déduite du `pix_fmt` (ex: `yuv420p10le` → 10, `p010le` → 10).
/// `bits_per_raw_sample` est souvent absent pour AV1/VP9 : le pix_fmt fait foi.
pub fn bit_depth_from(pix_fmt: &str, bits_per_raw_sample: Option<&str>) -> Option<u32> {
    if let Some(b) = bits_per_raw_sample.and_then(|s| s.parse::<u32>().ok()).filter(|b| *b > 0) {
        return Some(b);
    }
    if pix_fmt.is_empty() { return None; }
    let p = pix_fmt.to_lowercase();
    if p.contains("p010") || p.contains("p10") || p.contains("10le") || p.contains("10be") { return Some(10); }
    if p.contains("p012") || p.contains("p12") || p.contains("12le") || p.contains("12be") { return Some(12); }
    if p.contains("p016") || p.contains("16le") || p.contains("16be") { return Some(16); }
    Some(8)
}

/// Lit un entier ffprobe qui peut être un nombre JSON ou une chaîne.
fn json_u64(v: &serde_json::Value) -> Option<u64> {
    v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
}

/// Extrait les détails techniques d'une piste ffprobe.
pub fn stream_extra_from(s: &serde_json::Value) -> crate::models::StreamExtra {
    let codec_type = s["codec_type"].as_str().unwrap_or("");
    let pix_fmt = s["pix_fmt"].as_str().unwrap_or("").to_string();
    let bit_depth = match codec_type {
        "video" => bit_depth_from(&pix_fmt, s["bits_per_raw_sample"].as_str()),
        "audio" => s["bits_per_raw_sample"].as_str()
            .and_then(|b| b.parse::<u32>().ok())
            .filter(|b| *b > 0),
        _ => None,
    };
    // Débit : `bit_rate`, sinon tag MKV `BPS` (mkvmerge/ffmpeg ne remplissent pas
    // toujours `bit_rate` dans les Matroska).
    let bit_rate = json_u64(&s["bit_rate"])
        .or_else(|| s["tags"]["BPS"].as_str().and_then(|b| b.parse::<u64>().ok()))
        .or_else(|| s["tags"]["BPS-eng"].as_str().and_then(|b| b.parse::<u64>().ok()));
    crate::models::StreamExtra {
        index: s["index"].as_u64().unwrap_or(0) as u32,
        profile: s["profile"].as_str().unwrap_or("").to_string(),
        level: s["level"].as_i64().filter(|l| *l > 0),
        pix_fmt,
        bit_depth,
        bit_rate,
        color_range: s["color_range"].as_str().unwrap_or("").to_string(),
        field_order: s["field_order"].as_str().unwrap_or("").to_string(),
        display_aspect_ratio: s["display_aspect_ratio"].as_str().unwrap_or("").to_string(),
        channels: s["channels"].as_u64().map(|c| c as u32),
        channel_layout: s["channel_layout"].as_str().unwrap_or("").to_string(),
        sample_rate: json_u64(&s["sample_rate"]).map(|r| r as u32),
        default_flag: s["disposition"]["default"].as_i64().unwrap_or(0) == 1,
        forced_flag: s["disposition"]["forced"].as_i64().unwrap_or(0) == 1,
    }
}

pub async fn analyze_file(path: String) -> Result<crate::models::FileAnalysis, String> {
    let ffprobe = ffprobe_path();
    // BUG-04 : CREATE_NO_WINDOW (0x08000000) est un flag Win32 ; on l'applique
    // uniquement sur Windows pour que le code compile sur les autres cibles.
    let mut ffprobe_cmd = tokio::process::Command::new(&ffprobe);
    ffprobe_cmd
        .args(["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "-show_chapters", &path])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(target_os = "windows")]
    ffprobe_cmd.creation_flags(0x08000000);
    let output = ffprobe_cmd
        .output()
        .await
        .map_err(|e| format!("ffprobe error: {e}"))?;

    let stderr_txt = String::from_utf8_lossy(&output.stderr);
    let json: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|e| crate::services::probe::probe_error_message(&stderr_txt, &format!("JSON parse: {e}")))?;

    // ffprobe en échec (fichier illisible/tronqué) sans aucun flux : message explicite
    // plutôt qu'une analyse vide. Un code retour ≠ 0 avec des flux reste toléré.
    let has_streams = json["streams"].as_array().map_or(false, |a| !a.is_empty());
    if !output.status.success() && !has_streams {
        return Err(crate::services::probe::probe_error_message(&stderr_txt, "aucun flux détecté"));
    }

    let format = &json["format"];
    let duration = crate::services::probe::duration_secs(&json);

    let size_mb = std::fs::metadata(&path)
        .map(|m| m.len()).unwrap_or(0) as f64 / 1_048_576.0;

    // Flux vidéo principal (même choix que `-map 0:v:0` à l'encodage).
    let video_stream = crate::services::probe::main_video_stream(&json);
    let fps = crate::services::probe::pick_fps(video_stream);

    let container = format["format_long_name"].as_str()
        .or_else(|| format["format_name"].as_str())
        .unwrap_or("")
        .to_string();
    let file_bit_rate = json_u64(&format["bit_rate"]);
    let stream_extras: Vec<crate::models::StreamExtra> = json["streams"].as_array()
        .map(|a| a.iter().map(stream_extra_from).collect())
        .unwrap_or_default();

    let mut streams = Vec::new();
    let mut audio_langs = Vec::new();
    let mut sub_langs = Vec::new();

    for s in json["streams"].as_array().unwrap_or(&vec![]) {
        let codec_type = s["codec_type"].as_str().unwrap_or("").to_string();
        let codec_name = s["codec_name"].as_str().unwrap_or("").to_string();
        let index = s["index"].as_u64().unwrap_or(0) as u32;
        let language = normalize_lang(s["tags"]["language"].as_str().unwrap_or("und"));
        let width = s["width"].as_u64().map(|v| v as u32);
        let height = s["height"].as_u64().map(|v| v as u32);
        let title = s["tags"]["title"].as_str().unwrap_or("").to_string();
        // Région : lue sur le tag langue BRUT (fr-CA) puis sur le titre (VFQ, Québec…).
        // `language` reste le code ISO normalisé ; la région ne sert qu'au nom de fichier.
        let region = if codec_type == "audio" {
            crate::naming::lang_tags::detect_region_global(
                &language,
                s["tags"]["language"].as_str().unwrap_or(""),
                &title,
            )
        } else { None };

        match codec_type.as_str() {
            "audio" => { if !audio_langs.contains(&language) { audio_langs.push(language.clone()); } }
            "subtitle" => { if !sub_langs.contains(&language) { sub_langs.push(language.clone()); } }
            _ => {}
        }
        // Nombre de canaux : audio uniquement (titre « normalisé » des pistes).
        let channels = if codec_type == "audio" { s["channels"].as_u64().map(|c| c as u32) } else { None };
        streams.push(crate::models::StreamInfo { index, codec_type, codec_name, language, width, height, title, region, channels });
    }

    let order = ["fre", "eng", "jpn", "kor", "ger", "spa", "ita", "por", "rus", "chi", "und"];
    let sort = |v: &mut Vec<String>| {
        v.sort_by_key(|l| order.iter().position(|o| *o == l).unwrap_or(999));
    };
    sort(&mut audio_langs);
    sort(&mut sub_langs);

    let filename = std::path::Path::new(&path).file_name()
        .and_then(|f| f.to_str()).unwrap_or("").to_string();

    // ── Extraction des métadonnées HDR / Dolby Vision depuis le flux vidéo principal ──
    let color_primaries = video_stream
        .and_then(|v| v["color_primaries"].as_str())
        .unwrap_or("")
        .to_string();

    let color_transfer = video_stream
        .and_then(|v| v["color_transfer"].as_str())
        .unwrap_or("")
        .to_string();

    let color_space = video_stream
        .and_then(|v| v["color_space"].as_str())
        .unwrap_or("")
        .to_string();

    // Dolby Vision lu dans les métadonnées (side data), indépendamment du nom de fichier.
    let dolby_vision = crate::services::probe::dolby_vision_from(video_stream);

    // Le tag du nom de fichier reste prioritaire (choix de l'utilisateur) ; à défaut,
    // on déduit « DV HDR10 », « HDR10+ », « HLG »… des métadonnées ffprobe.
    let hdr_from_name = normalize_hdr_tags(&filename);
    let hdr_format = if !hdr_from_name.is_empty() {
        hdr_from_name
    } else {
        crate::services::probe::hdr_from_probe(video_stream, dolby_vision.as_ref())
    };

    let format_tags = crate::services::probe::format_tags_from(&json);
    let chapters = crate::services::probe::chapters_from(&json);

    Ok(crate::models::FileAnalysis {
        path, filename, size_mb, duration_secs: duration, fps, streams, audio_langs, sub_langs,
        hdr_format,
        color_primaries,
        color_transfer,
        color_space,
        container,
        bit_rate: file_bit_rate,
        stream_extras,
        dolby_vision,
        format_tags,
        chapters,
    })
}

/// Construit les arguments FFmpeg d'un job (sans le binaire ni le spawn).
///
/// Fonction pure, partagée entre l'encodage réel et l'aperçu de commande affiché
/// dans le front. Retourne les arguments et, le cas échéant, l'avertissement de
/// repli audio (aucune piste ne correspond aux langues demandées).
pub fn build_ffmpeg_args(job: &EncodeJob) -> (Vec<String>, Option<String>) {
    let mut audio_fallback_warning: Option<String> = None;

    // Build FFmpeg args

    // ⚠️ Ordre critique : tous les -i doivent précéder les -map.
    // Input 0 = fichier principal, inputs 1..N = sous-titres externes.
    let mut cmd_args: Vec<String> = vec![
        "-i".into(), job.input_path.clone(),
    ];

    // Inputs externes sous-titres (index 1, 2, … dans la liste FFmpeg)
    // `-itsoffset` est une option d'entrée : il doit précéder immédiatement son `-i`.
    for ext in &job.external_subs {
        if ext.offset_ms != 0 {
            cmd_args.extend(["-itsoffset".into(), format_offset_secs(ext.offset_ms)]);
        }
        cmd_args.extend(["-i".into(), ext.path.clone()]);
    }

    cmd_args.extend(["-map".into(), "0:v:0".into()]);

    let audio_streams: Vec<&StreamInfo> = job.streams.iter().filter(|s| s.codec_type == "audio").collect();
    let mut audio_codec_args: Vec<String> = Vec::new();
    // Tags `encoder` par piste (mode « rencodex ») : uniquement les pistes ré-encodées.
    let mut encoder_meta: Vec<String> = Vec::new();
    let mut audio_index = 0usize;
    // Chaque piste audio de SORTIE, dans l'ordre (langue, titre, région) → flag « par défaut »
    let mut out_audios: Vec<crate::services::default_audio::OutAudio> = Vec::new();
    // Ordre de sortie voulu (panneau « Pistes ») : appliqué AVANT la boucle, donc avant tout
    // rang `a:N` (titres, flags, piste par défaut). Vide → ordre de la source.
    let ordered_audio = order_streams(audio_streams.clone(), &job.audio_order);
    // (défaut, forcé) manuels de chaque piste audio de SORTIE, dans l'ordre.
    let mut audio_manual: Vec<(Option<bool>, Option<bool>)> = Vec::new();
    for stream in &ordered_audio {
        let raw_lang = normalize_lang(&stream.language);
        let eff_lang = job.audio_overrides.get(&stream.index.to_string())
            .map(|s| s.as_str()).unwrap_or(&raw_lang).to_string();

        let include = job.audio_langs.contains(&eff_lang)
            || (eff_lang == "und" && job.audio_langs.contains(&"und".to_string()));

        if include {
            cmd_args.push("-map".into());
            cmd_args.push(format!("0:{}", stream.index));
            let edit = job.track_edits.get(&stream.index.to_string());
            let edit_title = edit.and_then(|e| e.title.as_deref()).map(sanitize_metadata_text);
            // Les règles « audio par défaut » voient le titre corrigé à la main.
            let eff_title = edit_title.clone().unwrap_or_else(|| stream.title.clone());
            audio_manual.push((edit.and_then(|e| e.default), edit.and_then(|e| e.forced)));
            out_audios.push(crate::services::default_audio::OutAudio::new(
                &eff_lang,
                &eff_title,
                stream.region.as_deref().unwrap_or(""),
            ));

            // Résoudre la règle pour ce stream
            let default_rule = crate::models::StreamAudioRule {
                action: "reencode".to_string(),
                target_codec: "aac".to_string(),
            };
            let rule = job.stream_audio_rules
                .get(&stream.index.to_string())
                .unwrap_or(&default_rule);

            if rule.action == "copy" {
                audio_codec_args.extend([
                    format!("-c:a:{}", audio_index), "copy".into(),
                    format!("-metadata:s:a:{}", audio_index), format!("language={}", eff_lang),
                ]);
            } else {
                let codec = match rule.target_codec.as_str() {
                    "ac3"  => "ac3",
                    "opus" => "libopus",
                    _      => "aac",
                };
                audio_codec_args.extend([
                    format!("-c:a:{}", audio_index), codec.into(),
                    format!("-b:a:{}", audio_index), format!("{}k", job.audio_bitrate),
                    format!("-metadata:s:a:{}", audio_index), format!("language={}", eff_lang),
                ]);
                encoder_meta.extend(encoder_stream_args(&job.encoder_tag, &format!("a:{}", audio_index)));
            }
            // Titre de la piste (copiée ou ré-encodée) : conservé / effacé / normalisé, sauf titre
            // corrigé à la main, qui l'emporte (une seule écriture : pas de `-metadata` en double).
            match &edit_title {
                Some(t) => audio_codec_args.extend(track_title_edit_args(&format!("a:{}", audio_index), t)),
                None => audio_codec_args.extend(audio_title_args(
                    &job.track_title_mode,
                    &format!("a:{}", audio_index),
                    &eff_lang,
                    stream.channels,
                )),
            }
            audio_index += 1;
        }
    }
    if audio_index == 0 {
        // Fallback : aucune piste ne correspond aux langues — on mappe tout et on applique la règle __default__.
        // BUG-05 : on avertit explicitement l'UI et les logs Rust pour que l'utilisateur sache
        // que des pistes non désirées (commentaires, audiodescription…) peuvent être incluses.
        let langs_str = job.audio_langs.join(", ");
        eprintln!(
            "[WARN][audio-fallback] Aucune piste audio ne correspond aux langues [{}] \
             pour « {} » — fallback sur 0:a (toutes les pistes incluses).",
            langs_str,
            job.input_path,
        );
        audio_fallback_warning = Some(format!(
            "Aucune piste audio ne correspond aux langues demandées [{}]. \
             Toutes les pistes audio sont incluses en fallback.",
            langs_str,
        ));
        cmd_args.extend(["-map".into(), "0:a".into()]);
        let default_rule = crate::models::StreamAudioRule {
            action: "reencode".to_string(),
            target_codec: "aac".to_string(),
        };
        let rule = job.stream_audio_rules.get("__default__").unwrap_or(&default_rule);
        if rule.action == "copy" {
            audio_codec_args.extend(["-c:a".into(), "copy".into()]);
        } else {
            let codec = match rule.target_codec.as_str() {
                "ac3"  => "ac3",
                "opus" => "libopus",
                _      => "aac",
            };
            audio_codec_args.extend(["-c:a".into(), codec.into(), "-b:a".into(), format!("{}k", job.audio_bitrate)]);
            encoder_meta.extend(encoder_stream_args(&job.encoder_tag, "a"));
        }
        // `-map 0:a` reprend TOUTES les pistes audio, dans l'ordre de la source : leur rang de
        // sortie est donc connu, ce qui permet d'effacer / normaliser les titres piste par piste.
        for (i, stream) in audio_streams.iter().enumerate() {
            let raw_lang = normalize_lang(&stream.language);
            let eff_lang = job.audio_overrides.get(&stream.index.to_string())
                .map(|s| s.as_str()).unwrap_or(&raw_lang).to_string();
            audio_codec_args.extend(audio_title_args(
                &job.track_title_mode,
                &format!("a:{i}"),
                &eff_lang,
                stream.channels,
            ));
        }
    }

    // Flag « par défaut » audio : première règle (ordre de l'utilisateur) dont les conditions
    // correspondent ET dont la piste visée existe ; sinon `ifNone` (1re piste ou source inchangée).
    // Pas appliqué dans le repli « toutes les pistes » (audio_index == 0) : les pistes de
    // sortie ne sont alors pas connues une à une.
    let audio_auto_disposition = if job.default_audio.enabled && audio_index > 0 {
        // Langues des sous-titres de SORTIE (mêmes critères d'inclusion que plus bas) → conditions « ST ».
        let mut out_sub_langs: Vec<String> = job.streams.iter()
            .filter(|s| s.codec_type == "subtitle")
            .filter_map(|s| {
                let raw = normalize_lang(&s.language);
                let eff = job.sub_overrides.get(&s.index.to_string())
                    .map(|v| v.as_str()).unwrap_or(&raw).to_string();
                job.sub_langs.contains(&eff).then_some(eff)
            })
            .collect();
        out_sub_langs.extend(job.external_subs.iter().map(|e| normalize_lang(&e.language)));
        let ctx = crate::services::default_audio::AudioContext {
            kind: job.media_kind.trim(),
            subs: &out_sub_langs,
        };
        crate::services::default_audio::audio_disposition_args(&out_audios, &job.default_audio, &ctx)
    } else {
        Vec::new()
    };
    // Choix manuels « défaut » / « forcé » : passent après les règles auto, piste par piste.
    let audio_disposition_args = merge_dispositions(&audio_auto_disposition, 'a', &audio_manual);

    let sub_streams: Vec<&StreamInfo> = job.streams.iter().filter(|s| s.codec_type == "subtitle").collect();
    let mut sub_mapped = false;
    let mut sub_index = 0usize;
    let mut sub_meta: Vec<String> = Vec::new();
    // (langue, titre) de chaque piste de sous-titres de SORTIE, dans l'ordre → flag « par défaut »
    let mut out_subs: Vec<(String, String)> = Vec::new();
    // Codec args par piste (index → args), pour gérer les conversions mixtes
    let mut sub_codec_args: Vec<String> = Vec::new();

    // Règle par défaut : copier, ou convertir selon le container si non spécifié
    let default_sub_rule = if job.container == "mp4" {
        StreamSubtitleRule { action: "convert".to_string(), target_codec: "mov_text".to_string() }
    } else {
        StreamSubtitleRule { action: "copy".to_string(), target_codec: "srt".to_string() }
    };

    // Même principe que l'audio : ordre voulu, puis choix manuels par piste de SORTIE.
    let ordered_subs = order_streams(sub_streams.clone(), &job.sub_order);
    let mut sub_manual: Vec<(Option<bool>, Option<bool>)> = Vec::new();
    for stream in &ordered_subs {
        let raw_lang = normalize_lang(&stream.language);
        let eff_lang = job.sub_overrides.get(&stream.index.to_string())
            .map(|s| s.as_str()).unwrap_or(&raw_lang).to_string();
        if job.sub_langs.contains(&eff_lang) {
            cmd_args.push("-map".into());
            cmd_args.push(format!("0:{}", stream.index));
            sub_meta.extend([
                format!("-metadata:s:s:{}", sub_index), format!("language={}", eff_lang),
            ]);
            let edit = job.track_edits.get(&stream.index.to_string());
            let edit_title = edit.and_then(|e| e.title.as_deref()).map(sanitize_metadata_text);
            if let Some(t) = &edit_title {
                sub_meta.extend(track_title_edit_args(&format!("s:{}", sub_index), t));
            }
            // Le choix de la piste par défaut (évite « forcé »/SDH) voit le titre corrigé.
            out_subs.push((eff_lang.clone(), edit_title.unwrap_or_else(|| stream.title.clone())));
            sub_manual.push((edit.and_then(|e| e.default), edit.and_then(|e| e.forced)));

            // Résoudre la règle pour ce stream (par codec source, puis __default__)
            let src_codec = stream.codec_name.to_lowercase();
            let rule = job.stream_subtitle_rules
                .get(&stream.index.to_string())
                .unwrap_or_else(|| {
                    job.stream_subtitle_rules
                        .get(&src_codec)
                        .unwrap_or(&default_sub_rule)
                });

            if rule.action == "copy" {
                sub_codec_args.extend([
                    format!("-c:s:{}", sub_index), "copy".into(),
                ]);
            } else {
                // Conversion : choisir l'encodeur ffmpeg selon le codec cible
                let ffmpeg_codec = match rule.target_codec.as_str() {
                    "ass"      => "ass",
                    "mov_text" => "mov_text",
                    _          => "subrip",  // "srt" → encodeur subrip
                };
                sub_codec_args.extend([
                    format!("-c:s:{}", sub_index), ffmpeg_codec.into(),
                ]);
                encoder_meta.extend(encoder_stream_args(&job.encoder_tag, &format!("s:{}", sub_index)));
            }

            sub_index += 1;
            sub_mapped = true;
        }
    }
    // ── Sous-titres externes (.srt / .ass) ───────────────────────────
    // Les inputs externes sont à l'index 1 + i dans la liste FFmpeg.
    // On mappe le premier (et unique) stream sous-titre de chaque input externe.
    for (i, ext) in job.external_subs.iter().enumerate() {
        let input_index = i + 1; // 0 = fichier principal
        cmd_args.push("-map".into());
        cmd_args.push(format!("{}:s:0", input_index));

        sub_meta.extend([
            format!("-metadata:s:s:{}", sub_index),
            format!("language={}", ext.language),
        ]);
        if !ext.title.is_empty() {
            sub_meta.extend([
                format!("-metadata:s:s:{}", sub_index),
                format!("title={}", ext.title),
            ]);
        }

        let ffmpeg_codec = if ext.codec == "ass" { "ass" } else { "subrip" };
        sub_codec_args.extend([
            format!("-c:s:{}", sub_index), ffmpeg_codec.into(),
        ]);
        // Un sous-titre externe est toujours encodé (srt/ass) → marqué comme tel.
        encoder_meta.extend(encoder_stream_args(&job.encoder_tag, &format!("s:{}", sub_index)));
        out_subs.push((ext.language.clone(), ext.title.clone()));
        sub_manual.push((None, None)); // un sous-titre externe n'est pas éditable : rang aligné

        sub_index += 1;
        sub_mapped = true;
    }

    // Flag « par défaut » : la piste choisie est lue directement par les lecteurs.
    let sub_disposition_args = merge_dispositions(
        &subtitle_disposition_args(&out_subs, &job.default_sub_lang),
        's',
        &sub_manual,
    );

    if !sub_mapped { cmd_args.push("-sn".into()); }

    // Pièces jointes de la source (polices ASS, jaquette) : mappées en DERNIER pour ne pas
    // décaler l'ordre des autres flux. Défaut « remove » → aucun argument ajouté.
    cmd_args.extend(attachments_map_args(&job.attachments_mode, &job.container));

    // ── Codec vidéo : copie ou réencodage NVENC ───────────────────────
    if job.video_mode == "copy" {
        // Remuxage pur : le flux vidéo est copié bit-à-bit, aucune dégradation.
        // Les paramètres CRF, preset, AQ et multipass sont ignorés.
        cmd_args.extend([
            "-c:v".into(), "copy".into(),
        ]);
    } else {
        // Paramètres d'encodage DYNAMIQUES (CRF et Preset depuis le job)
        cmd_args.extend([
            "-c:v".into(), "hevc_nvenc".into(),
            "-profile:v".into(), "main10".into(),
            "-pix_fmt".into(), "p010le".into(),
            "-preset".into(), job.preset.clone(),
            "-cq".into(), job.crf.to_string(),
        ]);
        // Seule la vidéo ré-encodée (NVENC) est marquée ; en copie le tag source est conservé.
        encoder_meta.extend(encoder_stream_args(&job.encoder_tag, "v:0"));

        // Préservation des métadonnées de couleur HDR
        // Si les champs sont remplis (source HDR), on les copie explicitement.
        // Si vides (source SDR), on ne touche pas — FFmpeg utilisera ses propres défauts.
        if !job.color_primaries.is_empty() {
            cmd_args.extend([
                "-color_primaries".into(), job.color_primaries.clone(),
                "-color_trc".into(),       job.color_transfer.clone(),
                "-colorspace".into(),      job.color_space.clone(),
            ]);
        }
        // color_range : les sources BD/streaming HDR sont toujours "tv" (limited range).
        // On force "tv" si HDR, on laisse FFmpeg décider sinon.
        if !job.hdr_tag.is_empty() {
            cmd_args.extend(["-color_range".into(), "tv".into()]);
        }

        // Qualité NVENC avancée : AQ spatiale/temporelle + multipass
        cmd_args.extend([
            "-spatial-aq".into(), if job.spatial_aq { "1".into() } else { "0".into() },
            "-temporal-aq".into(), if job.temporal_aq { "1".into() } else { "0".into() },
        ]);
        if job.spatial_aq || job.temporal_aq {
            cmd_args.extend(["-aq-strength".into(), job.aq_strength.to_string()]);
        }
        // Dolby Vision — transmission du RPU à travers l'encodeur NVENC.
        //
        // `-strict experimental` est nécessaire parce que le support des
        // side-data Dolby Vision (RPU) dans les encodeurs n'est pas encore
        // stabilisé dans l'API publique de FFmpeg. Sans ce flag, FFmpeg
        // silencieusement supprime les side-data DV et le fichier de sortie
        // ne contiendra que la couche HDR10 de base.
        //
        // Pré-requis :
        //   • FFmpeg ≥ 5.1 compilé avec le support Dolby Vision (libdovi ou
        //     le patch interne, selon la build).
        //   • Source contenant un flux DV valide (profil 5, 7 ou 8).
        //   • Container MKV recommandé — MP4 ne supporte pas le DV RPU natif.
        //
        // Si la source ne contient pas de DV, le flag est inoffensif.
        if job.preserve_dv {
            cmd_args.extend(["-strict".into(), "experimental".into()]);
        }

        let multipass_val = match job.multipass.as_str() {
            "qres" => "qres",
            "fullres" => "fullres",
            _ => "disabled",
        };
        cmd_args.extend(["-multipass".into(), multipass_val.into()]);
    }

    cmd_args.extend(audio_codec_args);
    cmd_args.extend(audio_disposition_args);
    if !sub_meta.is_empty() {
        cmd_args.extend(sub_meta);
        // Les codecs sont spécifiés par piste via sub_codec_args (ex: -c:s:0 subrip -c:s:1 copy)
        cmd_args.extend(sub_codec_args);
        cmd_args.extend(sub_disposition_args);
    }

    // Mention « encodeur » des pistes encodées (mode « rencodex »).
    cmd_args.extend(encoder_meta);

    // Conteneur de sortie : MKV (matroska) ou MP4
    let container_fmt = if job.container == "mp4" { "mp4" } else { "matroska" };
    cmd_args.extend(metadata_map_args(&job.metadata_mode));
    cmd_args.extend([
        "-map_chapters".into(), chapters_map_value(&job.chapters_mode).into(),
    ]);
    // Métadonnées globales du fichier (après `-map_metadata 0` : elles écrasent les valeurs
    // reportées de la source). Défauts « keep » / « ffmpeg » → aucun argument ajouté.
    let title_args = title_metadata_args(&job.title_mode, &job.cleaned_title);
    if title_args.is_empty() {
        // Aucun titre de sortie choisi : en mode « titre seul », on réécrit celui de la source.
        cmd_args.extend(kept_source_title_args(&job.metadata_mode, &job.source_title));
    } else {
        cmd_args.extend(title_args);
    }
    cmd_args.extend(encoder_format_args(&job.encoder_tag));
    cmd_args.extend([
        "-f".into(), container_fmt.into(),
        "-progress".into(), "pipe:1".into(),
        "-nostats".into(),
        "-stats_period".into(), "1".into(),
        // BUG-07 : `-y` reste nécessaire pour éviter que FFmpeg ne bloque sur un
        // prompt interactif, mais toute collision de nom de sortie a déjà été
        // détectée et écartée plus haut (avant le spawn) — cet écrasement ne
        // concerne donc plus que le fichier de sortie de cette exécution même.
        "-y".into(),
        job.output_path.clone(),
    ]);

    (cmd_args, audio_fallback_warning)
}

/// Collision détectée pour un job avant de lancer FFmpeg (qui tourne avec `-y`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OutputCollision {
    pub job_id: String,
    /// Un job précédent de la même file vise déjà ce `output_path`.
    pub duplicate: bool,
    /// Le fichier de sortie existe déjà (run précédent, fichier source, etc.).
    pub already_exists: bool,
}

/// Détecte, avant tout encodage, les jobs dont la sortie en écraserait une autre.
///
/// Fonction pure : `exists` est injecté pour ne pas dépendre du disque.
/// - `duplicate` : le job n'est pas le premier de la file à viser ce `output_path`
///   (le premier est conservé, les suivants sont refusés).
/// - `already_exists` : `exists(output_path)` — couvre aussi le cas où la sortie
///   est le fichier source lui-même.
///
/// Ne retourne que les jobs en collision, dans l'ordre de la file.
pub fn find_collisions(jobs: &[EncodeJob], exists: impl Fn(&str) -> bool) -> Vec<OutputCollision> {
    let mut seen: std::collections::HashSet<&str> = std::collections::HashSet::new();
    let mut out = Vec::new();
    for job in jobs {
        let duplicate = !seen.insert(job.output_path.as_str());
        let already_exists = exists(&job.output_path);
        if duplicate || already_exists {
            out.push(OutputCollision { job_id: job.job_id.clone(), duplicate, already_exists });
        }
    }
    out
}

/// Politique appliquée quand le fichier de sortie existe déjà.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OnExists {
    /// Le job est ignoré, rien n'est écrasé (défaut).
    Skip,
    /// FFmpeg écrase la sortie existante (sauf si c'est le fichier source).
    Overwrite,
    /// La sortie est écrite sous « nom (1).ext », « nom (2).ext »…
    Number,
}

impl OnExists {
    /// Valeur inconnue ou absente → `Skip` : on ne perd jamais de données par défaut.
    pub fn parse(s: Option<&str>) -> Self {
        match s.map(str::trim) {
            Some("overwrite") => OnExists::Overwrite,
            Some("number") => OnExists::Number,
            _ => OnExists::Skip,
        }
    }
}

fn normalize_path_for_compare(p: &str) -> String {
    p.replace('/', "\\").to_lowercase()
}

/// Deux chemins désignent-ils le même fichier (séparateurs et casse ignorés) ?
pub fn same_path(a: &str, b: &str) -> bool {
    normalize_path_for_compare(a) == normalize_path_for_compare(b)
}

/// Premier chemin libre de la forme `dossier/nom (N).ext` (N à partir de 1).
///
/// Fonction pure : `taken` est injecté. Le séparateur d'origine est conservé.
/// `None` si aucun numéro n'est libre (jamais en pratique) : l'appelant ne doit
/// alors surtout pas retomber sur le chemin d'origine pour l'écraser.
pub fn numbered_output_path(path: &str, taken: impl Fn(&str) -> bool) -> Option<String> {
    let cut = path.rfind(|c: char| c == '\\' || c == '/').map(|i| i + 1).unwrap_or(0);
    let (dir, file) = path.split_at(cut);
    let (stem, ext) = match file.rfind('.') {
        Some(i) if i > 0 => file.split_at(i),
        _ => (file, ""),
    };
    (1..10_000u32)
        .map(|n| format!("{dir}{stem} ({n}){ext}"))
        .find(|candidate| !taken(candidate))
}

/// Collision réellement bloquante pour un job, selon la politique choisie.
///
/// - `Skip` : toute collision détectée bloque (ignoré ou erreur).
/// - `Number` : rien ne bloque, les doublons sont numérotés à la volée.
/// - `Overwrite` : écraser une sortie existante est permis, mais deux jobs du
///   même lot visant le même fichier restent refusés, et une sortie identique
///   au fichier source l'est aussi (FFmpeg lirait et écrirait le même fichier).
pub fn effective_collision(
    policy: OnExists,
    found: Option<&OutputCollision>,
    output_is_source: bool,
) -> Option<OutputCollision> {
    let c = found?;
    match policy {
        OnExists::Skip => Some(c.clone()),
        OnExists::Number => None,
        OnExists::Overwrite => (c.duplicate || output_is_source).then(|| c.clone()),
    }
}

/// Faut-il supprimer le fichier de sortie après la fin d'un job ?
///
/// Oui pour un échec ou un « skip » ; jamais pour un succès, ni pour une
/// annulation (gérée par le nettoyage différé de `cancel_encoding_and_cleanup`).
/// `skipped` implique `!ok` par construction (voir `ok` dans `start_encoding`).
pub fn should_delete_partial(ok: bool, cancelled: bool, _skipped: bool) -> bool {
    !ok && !cancelled
}

pub async fn start_encoding(
    app: AppHandle,
    jobs: Vec<EncodeJob>,
    on_exists: Option<String>,
) -> Result<EncodeSummary, String> {
    let on_exists = OnExists::parse(on_exists.as_deref());
    // Initialisation de la session — ordre délibéré : ENCODING=true en dernier
    // pour qu'un snapshot concurrent voie un état déjà cohérent.
    {
        CANCEL.store(false, Ordering::Relaxed);
        SKIP.store(false, Ordering::Relaxed);
        // PAUSE n'a pas besoin d'être réinitialisé ici : kill_ffmpeg_process
        // et resume_ffmpeg_process le gèrent, mais on le remet par sécurité.
        PAUSE.store(false, Ordering::Relaxed);
        CHILD_PID.store(u32::MAX, Ordering::Relaxed);
        FILE_TOTAL.store(jobs.len(), Ordering::Relaxed);
        FILE_INDEX.store(0, Ordering::Relaxed);
        store_f64(&PERCENT, 0.0);
        store_f64(&SPEED, 0.0);
        store_f64(&REMAINING, 0.0);
        {
            let mut meta = lock_meta();
            meta.current_file = String::new();
            meta.current_out = None;
            meta.start_time = Some(Instant::now());
            meta.queue_names = jobs.iter().map(|j| filename_of(&j.input_path)).collect();
        }
        // Release en dernier : garantit la visibilité des stores précédents.
        ENCODING.store(true, Ordering::Release);
    }

    // Bloque la mise en veille du système pendant toute la file : un lot de
    // plusieurs heures ne doit pas être interrompu. Garde RAII : relâchée aussi
    // sur `?`, retour anticipé ou panic.
    let sleep_guard = crate::services::power::prevent_sleep();

    let ffmpeg = ffmpeg_path();
    let total = jobs.len();
    let start_all = Instant::now();
    let mut results: Vec<FileResult> = Vec::new();

    // Charger la configuration avec resolve_config pour prendre en compte les variables d'environnement
    let cfg = resolve_config(load_config());
    
    // Notification de début d'encodage (si activée)
    if cfg.discord_enabled && cfg.discord_notify_start && !cfg.discord_bot_token.is_empty() && !cfg.discord_log_channel_id.is_empty() {
        let total_size_mb: f64 = jobs.iter()
            .filter_map(|j| std::fs::metadata(&j.input_path).ok().map(|m| m.len() as f64 / 1_048_576.0))
            .sum();
        let crf_value = jobs.first().map(|j| j.crf).unwrap_or(28);
        let preset_value = jobs.first().map(|j| j.preset.clone()).unwrap_or_else(|| "p5".to_string());
        let total_jobs = jobs.len();
        let token = cfg.discord_bot_token.clone();
        let channel = cfg.discord_log_channel_id.clone();
        
        let fields_start = crate::commands::discord::fields_for(&cfg, "start");
        let note_start = cfg.discord_custom_notes.get("start").cloned().unwrap_or_default();
        // Construire le label audio depuis la règle __default__ du premier job.
        // notify.rs ne connaît pas les prefs — c'est ici qu'on résout la valeur réelle.
        let audio_label = {
            let default_rule = crate::models::StreamAudioRule {
                action: "reencode".to_string(),
                target_codec: "aac".to_string(),
            };
            let rule = jobs.first()
                .and_then(|j| j.stream_audio_rules.get("__default__"))
                .unwrap_or(&default_rule);
            if rule.action == "copy" {
                format!("{} copy", rule.target_codec.to_uppercase())
            } else {
                let bitrate = jobs.first().map(|j| j.audio_bitrate).unwrap_or(192);
                format!("{} {}k", rule.target_codec.to_uppercase(), bitrate)
            }
        };
        tokio::spawn(async move {
            discord_notify_start(
                &token,
                &channel,
                total_jobs,
                total_size_mb,
                crf_value,
                &preset_value,
                &audio_label,
                &fields_start,
                &note_start,
            ).await;
        });
    }

    // BUG-07 : FFmpeg est invoqué avec `-y`, qui écrase silencieusement tout
    // fichier de sortie existant sans avertissement. Deux cas de collision
    // sont détectés ici, avant de lancer quoi que ce soit :
    //   1. Deux jobs de la même file visent le même output_path (ex. deux
    //      fichiers source homonymes dans des dossiers différents, dont le
    //      nom nettoyé produit la même sortie) — seul le premier serait
    //      conservé, le second écraserait silencieusement le premier.
    //   2. Le fichier de sortie existe déjà sur le disque (run précédent,
    //      fichier déposé manuellement, etc.) et serait écrasé sans prévenir.
    // Dans les deux cas, on refuse d'encoder ce job plutôt que de laisser
    // `-y` écraser une donnée existante : le job est marqué en erreur et
    // un événement `output-collision` est émis pour que l'UI puisse alerter
    // l'utilisateur (et lui proposer de renommer / choisir un autre dossier).
    let collisions: std::collections::HashMap<String, OutputCollision> =
        find_collisions(&jobs, |p| std::path::Path::new(p).exists())
            .into_iter()
            .map(|c| (c.job_id.clone(), c))
            .collect();

    // File d'attente mutable : permet à l'UI de réordonner les fichiers
    // "queued" pendant que le fichier courant encode (drag & drop en cours
    // d'encodage). On dépile en tête plutôt que d'itérer `jobs` directement,
    // pour que les réordonnancements demandés via la commande `reorder_queue`
    // pendant le traitement d'un fichier soient bien pris en compte pour les
    // suivants.
    crate::state::set_pending_queue(jobs.clone());
    let mut idx = 0usize;
    // Vitesse finale du dernier fichier réussi : sert d'estimation de départ au
    // fichier suivant (voir services::eta).
    let mut prior_rate: Option<f64> = None;
    // Sorties déjà attribuées dans ce lot (minuscules) : sert à numéroter aussi les
    // doublons entre jobs du même lot, pas seulement ceux déjà présents sur le disque.
    let mut claimed: std::collections::HashSet<String> = std::collections::HashSet::new();
    while let Some(mut job) = crate::state::pop_next_job() {
        if CANCEL.load(Ordering::Relaxed) {
            results.push(FileResult {
                job_id: job.job_id.clone(),
                path: job.input_path.clone(),
                name: filename_of(&job.input_path),
                status: "cancelled".to_string(),
                original_mb: 0.0, encoded_mb: 0.0, duration_secs: 0.0, encode_secs: 0.0, error_msg: None,
                verify: None,
                size_guard: None,
                source_action: None,
                quality_metric: None,
                quality_score: None,
            });
            idx += 1;
            continue;
        }

        // Politique « sortie déjà existante ». En mode « numéroter », on cherche le
        // premier « nom (N).ext » libre (disque + sorties déjà attribuées au lot).
        // Si aucun n'est libre, on retombe sur « ignorer » : jamais d'écrasement par surprise.
        let mut policy = on_exists;
        if policy == OnExists::Number {
            let wanted = job.output_path.clone();
            let taken = |p: &str| {
                std::path::Path::new(p).exists() || claimed.contains(&p.to_lowercase())
            };
            let chosen = if taken(&wanted) {
                numbered_output_path(&wanted, &taken)
            } else {
                Some(wanted.clone())
            };
            match chosen {
                Some(path) => {
                    claimed.insert(path.to_lowercase());
                    if path != wanted {
                        let _ = app.emit("output-renamed", serde_json::json!({
                            "job_id":    job.job_id,
                            "from":      wanted,
                            "from_name": filename_of(&wanted),
                            "path":      path,
                            "name":      filename_of(&path),
                        }));
                        job.output_path = path;
                    }
                }
                None => policy = OnExists::Skip,
            }
        }
        let job = &job;

        // BUG-07 : collision de nom de sortie détectée — on n'invoque pas
        // FFmpeg pour ce job (qui écraserait silencieusement un autre fichier
        // via `-y`), on le marque en erreur et on prévient l'UI.
        // (Selon la politique, une sortie existante peut être écrasée ou numérotée :
        // voir `effective_collision`.)
        let output_is_source = same_path(&job.input_path, &job.output_path);
        let collision = effective_collision(policy, collisions.get(&job.job_id), output_is_source);
        let is_duplicate_in_batch = collision.as_ref().map_or(false, |c| c.duplicate);
        let output_already_exists = collision.as_ref().map_or(false, |c| c.already_exists);
        if collision.is_some() {
            let reason = if is_duplicate_in_batch {
                "Plusieurs fichiers de la file produisent le même nom de sortie."
            } else if output_is_source {
                "La sortie est le fichier source : il ne peut pas être écrasé."
            } else {
                "Le fichier de sortie existe déjà et ne sera pas écrasé."
            };
            let _ = app.emit("output-collision", serde_json::json!({
                "job_id":      job.job_id,
                "path":        job.output_path,
                "name":        filename_of(&job.output_path),
                "duplicate":   is_duplicate_in_batch,
                "already_exists": output_already_exists,
                "message":     reason,
            }));
            eprintln!("[WARN][output-collision] {} — « {} »", reason, job.output_path);
            // Sortie déjà présente = fichier ignoré (rien n'a échoué, rien n'est écrasé).
            // Un doublon dans le lot reste une erreur : c'est un problème de configuration.
            let only_exists = output_already_exists && !is_duplicate_in_batch;
            results.push(FileResult {
                job_id: job.job_id.clone(),
                path: job.input_path.clone(),
                name: filename_of(&job.input_path),
                status: (if only_exists { "skipped" } else { "error" }).to_string(),
                original_mb: 0.0, encoded_mb: 0.0, duration_secs: 0.0, encode_secs: 0.0,
                error_msg: if only_exists { None } else { Some(reason.to_string()) },
                verify: None,
                size_guard: None,
                source_action: None,
                quality_metric: None,
                quality_score: None,
            });
            idx += 1;
            continue;
        }

        // Reset du flag skip pour ce fichier — skip_ffmpeg_process() le remettra
        // à true si l'utilisateur demande à passer ce fichier spécifiquement.
        SKIP.store(false, Ordering::Relaxed);

        let file_start = Instant::now();
        let original_mb = std::fs::metadata(&job.input_path)
            .map(|m| m.len() as f64 / 1_048_576.0).unwrap_or(0.0);

        { lock_meta().current_out = Some(job.output_path.clone()); }
        // Marqueur anti-crash : si l'app plante pendant cet encodage, le fichier
        // partiel sera supprimé au prochain démarrage (voir recover_from_crash).
        crate::utils::write_encode_marker(&job.output_path);

        // Build FFmpeg args (logique partagée avec l'aperçu de commande)
        let (cmd_args, audio_fallback_warning) = build_ffmpeg_args(job);
        if let Some(message) = audio_fallback_warning {
            let _ = app.emit("encode-warning", serde_json::json!({
                "job_id":  job.job_id,
                "file":    job.input_path,
                "message": message,
            }));
        }

        // Spawn ffmpeg
        // BUG-04 : CREATE_NO_WINDOW uniquement sur Windows.
        let mut ffmpeg_cmd = Command::new(&ffmpeg);
        ffmpeg_cmd
            .args(&cmd_args)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(target_os = "windows")]
        ffmpeg_cmd.creation_flags(0x08000000);

        let mut child = match ffmpeg_cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                results.push(FileResult {
                    job_id: job.job_id.clone(),
                    path: job.input_path.clone(),
                    name: filename_of(&job.input_path),
                    status: "error".to_string(),
                    original_mb, encoded_mb: 0.0,
                    duration_secs: 0.0, encode_secs: 0.0,
                    error_msg: Some(e.to_string()),
                    verify: None,
                    size_guard: None,
                    source_action: None,
                    quality_metric: None,
                    quality_score: None,
                });
                continue;
            }
        };

        // BUG-03 : stocker le PID **immédiatement** après le spawn, avant toute
        // autre opération. Si l'on attend (comme avant) d'avoir configuré stdout/
        // stderr, il existe une fenêtre race où skip_ffmpeg_process() lit NO_PID,
        // ne tue rien, mais renvoie false sans jamais setter SKIP — le fichier
        // continue alors de s'encoder silencieusement.
        //
        // En stockant ici avec Release, tout thread qui lit CHILD_PID avec
        // Acquire après ce point verra le vrai PID.
        if let Some(pid) = child.id() {
            CHILD_PID.store(pid, Ordering::Release);
        }
        // Check de rattrapage : SKIP a peut-être été positionné dans la très
        // courte fenêtre entre le reset de CHILD_PID en tête d'itération et le
        // store ci-dessus. Dans ce cas, skip_ffmpeg_process() a lu NO_PID et n'a
        // pas pu tuer le process. On le fait maintenant via child.kill() (handle
        // encore disponible) et on passe au fichier suivant.
        if SKIP.load(Ordering::Acquire) {
            let _ = child.kill().await;
            CHILD_PID.store(u32::MAX, Ordering::Release);
            results.push(FileResult {
                job_id: job.job_id.clone(),
                path: job.input_path.clone(),
                name: filename_of(&job.input_path),
                status: "skipped".to_string(),
                original_mb, encoded_mb: 0.0,
                duration_secs: 0.0, encode_secs: 0.0,
                error_msg: None,
                verify: None,
                size_guard: None,
                source_action: None,
                quality_metric: None,
                quality_score: None,
            });
            continue;
        }

        // Lecture progression
        let stdout = child.stdout.take().unwrap();
        let mut reader = BufReader::new(stdout);
        let mut line = String::new();

        // Drainer stderr en arrière-plan dans un buffer circulaire borné.
        //
        // Stratégie : on ne garde que les STDERR_MAX_LINES dernières lignes de ffmpeg,
        // tronquées à STDERR_MAX_LINE_BYTES chacune. Cela borne la mémoire à ~1 MB
        // dans le pire cas (500 lignes × 2 048 octets) quelle que soit la durée de
        // l'encodage, tout en conservant les lignes les plus récentes — les seules
        // utiles pour diagnostiquer une erreur ffmpeg.
        const STDERR_MAX_LINES: usize = 500;
        const STDERR_MAX_LINE_BYTES: usize = 2048;

        let stderr_buf = std::sync::Arc::new(
            std::sync::Mutex::new(std::collections::VecDeque::<String>::with_capacity(STDERR_MAX_LINES + 1))
        );
        let stderr_buf_clone = stderr_buf.clone();
        let stderr_task = {
            let stderr = child.stderr.take().unwrap();
            tokio::spawn(async move {
                let mut stderr_reader = BufReader::new(stderr);
                let mut err_line = String::new();
                while let Ok(n) = stderr_reader.read_line(&mut err_line).await {
                    if n == 0 { break; }
                    // Tronquer les lignes anormalement longues (bannières, dumps hex…)
                    let stored = if err_line.len() > STDERR_MAX_LINE_BYTES {
                        format!("{}…[tronqué]\n", &err_line[..STDERR_MAX_LINE_BYTES])
                    } else {
                        err_line.clone()
                    };
                    if let Ok(mut ring) = stderr_buf_clone.lock() {
                        if ring.len() >= STDERR_MAX_LINES {
                            ring.pop_front(); // éjecte la plus ancienne
                        }
                        ring.push_back(stored);
                    }
                    err_line.clear();
                }
            })
        };

        let re_frame = &*FFMPEG_FRAME;
        let re_out_time = &*FFMPEG_OUT_TIME;

        let mut current_frame: Option<f64> = None;
        let mut out_time_us: Option<f64> = None;
        // Estimateur de vitesse (fenêtre glissante sur out_time, démarrage exclu).
        // On n'utilise volontairement PAS `speed=` de ffmpeg : cumulatif depuis
        // le lancement du process, il est sous-estimé au début (surtout NVENC).
        let mut rate_est = RateEstimator::new(prior_rate);
        let mut last_emit = Instant::now();
        let mut last_discord_progress = Instant::now();
        let progress_interval = cfg.discord_progress_interval.max(10);
        let file_duration = job.duration_secs;
        let file_fps = job.fps.max(1.0);
        let total_frames = (file_duration * file_fps).max(1.0);
        let file_name = filename_of(&job.input_path);

        {
            // Le PID est déjà stocké plus haut (BUG-03). On met à jour les
            // métadonnées stables ici (une fois par fichier, jamais depuis la
            // boucle chaude).
            FILE_INDEX.store(idx, Ordering::Relaxed);
            lock_meta().current_file = file_name.clone();
        }

        loop {
            line.clear();
            match reader.read_line(&mut line).await {
                Ok(0) | Err(_) => break,
                Ok(_) => {}
            }

            // Chemin chaud : lecture atomique, aucun lock, aucune contention.
            if CANCEL.load(Ordering::Relaxed) { break; }

            let l = line.trim();

            if let Some(cap) = re_frame.captures(l) {
                if let Ok(f) = cap[1].parse::<f64>() {
                    current_frame = Some(f);
                }
            }
            if let Some(cap) = re_out_time.captures(l) {
                if let Ok(us) = cap[1].parse::<f64>() {
                    out_time_us = Some(us / 1_000_000.0);
                }
            }
            let is_progress_line = l.starts_with("progress=");
            let should_emit = is_progress_line || last_emit.elapsed() >= Duration::from_millis(800);

            if should_emit {
                last_emit = Instant::now();

                // Avancement : out_time_us, sinon frame/fps, sinon 0. Plus de
                // progression « inventée » à partir du temps écoulé : avant la
                // première donnée réelle, on affiche 0 % et pas d'ETA.
                let done = out_time_us.filter(|&t| t > 0.0)
                    .or_else(|| current_frame.filter(|&f| f > 0.0).map(|f| f / file_fps))
                    .unwrap_or(0.0)
                    .min(file_duration);

                // Un point par bloc `progress=` (1/s avec -stats_period 1).
                if is_progress_line {
                    rate_est.push(file_start.elapsed().as_secs_f64(), done);
                }

                let percent = if file_duration > 0.0 {
                    (done / file_duration * 100.0).clamp(0.0, 99.9)
                } else if total_frames > 0.0 {
                    (current_frame.unwrap_or(0.0) / total_frames * 100.0).clamp(0.0, 99.9)
                } else {
                    0.0
                };

                // Somme des durées des jobs encore en attente. Recalculée en
                // direct depuis la file partagée (plutôt qu'un tableau figé
                // au démarrage) car elle peut avoir été réordonnée — sa
                // longueur, elle, ne change pas, donc la somme reste exacte.
                let remaining_next: f64 = crate::state::pending_durations_sum();

                // `None` tant que la vitesse est inconnue : l'UI affiche « — »
                // (remaining = 0 et speed = 0) au lieu d'un nombre faux.
                let rate = rate_est.rate();
                let (remaining_file, remaining_total) =
                    compute_eta(rate, file_duration, done, remaining_next).unwrap_or((0.0, 0.0));
                let avg_speed = rate.unwrap_or(0.0);

                // Métriques de progression : stores atomiques indépendants,
                // pas de lock. La boucle chaude ci-dessus reste libre de lire
                // CANCEL sans contention même pendant ces écritures.
                store_f64(&PERCENT, percent);
                store_f64(&SPEED, avg_speed);
                store_f64(&REMAINING, remaining_total);

                let _ = app.emit("encode-progress", ProgressEvent {
                    file_index: idx,
                    file_total: total,
                    file_name: file_name.clone(),
                    percent,
                    speed: avg_speed,
                    remaining_file,
                    remaining_total,
                });

                if cfg.discord_enabled
                    && cfg.discord_notify_progress
                    && !cfg.discord_bot_token.is_empty()
                    && !cfg.discord_log_channel_id.is_empty()
                    && last_discord_progress.elapsed() >= Duration::from_secs(progress_interval)
                {
                    last_discord_progress = Instant::now();
                    let token = cfg.discord_bot_token.clone();
                    let channel = cfg.discord_log_channel_id.clone();
                    let fname = file_name.clone();
                    let elapsed_file = file_start.elapsed().as_secs_f64();
                    let pct = percent;
                    let spd = avg_speed;
                    let rem = remaining_total;
                    let fields_progress = crate::commands::discord::fields_for(&cfg, "progress");
                    let note_progress = cfg.discord_custom_notes.get("progress").cloned().unwrap_or_default();
                    tokio::spawn(async move {
                        discord_notify_progress(
                            &token, &channel, &fname,
                            idx, total, pct, spd, rem, elapsed_file,
                            &fields_progress,
                            &note_progress,
                        ).await;
                    });
                }
            }
        }

        let status = child.wait().await;
        // Attendre que la tâche stderr ait fini de lire avant d'utiliser le buffer.
        let _ = stderr_task.await;
        // Matérialise le buffer circulaire en une seule String pour les rapports d'erreur.
        // On ne joint que les dernières lignes (déjà bornées par STDERR_MAX_LINES).
        let ffmpeg_stderr: Option<String> = stderr_buf.lock().ok().and_then(|ring| {
            if ring.is_empty() { return None; }
            let joined: String = ring.iter().map(|s| s.as_str()).collect::<Vec<_>>().join("");
            if joined.trim().is_empty() { None } else { Some(joined) }
        });
        let elapsed = file_start.elapsed().as_secs_f64();
        let cancelled = CANCEL.load(Ordering::Relaxed);
        let skipped   = SKIP.load(Ordering::Relaxed);
        let ok = status.map(|s| s.success()).unwrap_or(false) && !cancelled && !skipped;
        // Mémorise la vitesse mesurée pour amorcer le fichier suivant.
        if ok {
            if let Some(r) = rate_est.measured_rate() { prior_rate = Some(r); }
        }
        // Fichier terminé avec succès : on retire le marqueur tout de suite, pour
        // qu'un crash juste après ne fasse jamais supprimer un fichier complet.
        if ok { crate::utils::clear_encode_marker(); }
        // Même raison : la sortie est complète, elle ne doit plus être visée par le nettoyage
        // d'une annulation. Sans cela, annuler pendant les contrôles (VMAF/SSIM peut durer aussi
        // longtemps que l'encodage) supprimait la sortie terminée via `cancel_encoding_and_cleanup`.
        if ok { crate::state::release_current_output(); }

        // BUG-02 : un fichier "skipped" (via !skip Discord ou le bouton UI)
        // laissait son fichier de sortie partiel sur le disque — seule
        // l'annulation (cancelled) le supprimait auparavant. On l'inclut
        // désormais dans le même nettoyage que les échecs d'encodage.
        // Le cas "cancelled" reste géré séparément par le nettoyage différé
        // de `cancel_encoding_and_cleanup` (délai de 500 ms pour laisser
        // l'OS relâcher le handle après le kill), donc on ne le duplique pas ici.
        if should_delete_partial(ok, cancelled, skipped) {
            let deleted = delete_partial_output(&job.output_path);
            let out_name = filename_of(&job.output_path);
            if deleted {
                let _ = app.emit("partial-file-deleted", serde_json::json!({
                    "path": job.output_path,
                    "name": out_name,
                }));
            } else if skipped {
                let _ = app.emit("partial-file-delete-failed", serde_json::json!({
                    "path": job.output_path,
                    "name": out_name,
                }));
            }
        }

        let encoded_mb = if ok {
            std::fs::metadata(&job.output_path)
                .map(|m| m.len() as f64 / 1_048_576.0)
                .unwrap_or(0.0)
        } else { 0.0 };

        // Garde-fou « sortie ≥ source » (désactivé par défaut). Placé AVANT la vérification :
        // une sortie supprimée n'a plus rien à vérifier. Seule la SORTIE peut être supprimée,
        // jamais la source (et jamais si les deux chemins désignent le même fichier).
        let mut size_hit = if ok {
            crate::services::size_guard::evaluate(&job.size_guard_mode, &job.video_mode, original_mb, encoded_mb)
        } else { None };
        if let Some(hit) = size_hit.as_mut() {
            let mut warn_msg: Option<String> = None;
            if hit.discarded {
                let can_delete = !same_path(&job.input_path, &job.output_path);
                if can_delete && delete_partial_output(&job.output_path) {
                    let _ = app.emit("partial-file-deleted", serde_json::json!({
                        "path": job.output_path,
                        "name": filename_of(&job.output_path),
                    }));
                } else {
                    // Suppression impossible (fichier verrouillé…) : on garde la sortie et on prévient.
                    hit.discarded = false;
                    warn_msg = Some(format!(
                        "{} Suppression impossible : la sortie est conservée.",
                        crate::services::size_guard::message(&file_name, hit)
                    ));
                }
            } else {
                warn_msg = Some(crate::services::size_guard::message(&file_name, hit));
            }
            if let Some(message) = warn_msg {
                let _ = app.emit("encode-warning", serde_json::json!({
                    "job_id":  job.job_id,
                    "file":    job.input_path,
                    "message": message,
                }));
            }
        }
        let guard_discarded = size_hit.as_ref().map_or(false, |h| h.discarded);
        // Une sortie supprimée n'est ni un succès ni une erreur : le fichier est « ignoré »,
        // sans historique, sans notification d'échec, et ne compte pas dans les totaux.
        let ok = ok && !guard_discarded;
        let skipped = skipped || guard_discarded;
        let encoded_mb = if guard_discarded { 0.0 } else { encoded_mb };

        // Vérification post-encodage (désactivée par défaut) : seulement pour un fichier
        // réellement encodé. ffprobe est bloquant → hors du runtime async. Un résultat
        // `None` (vérification off, ou tâche avortée) n'affiche aucun badge : elle ne doit
        // jamais faire échouer l'encodage lui-même.
        let mut verify_report = if ok && job.verify_enabled {
            let job_for_verify = job.clone();
            let probe = ffprobe_path();
            tokio::task::spawn_blocking(move || {
                crate::services::verify::verify_output(&job_for_verify, std::path::Path::new(&probe))
            })
            .await
            .ok()
        } else { None };
        // Volume audio de la sortie (désactivé par défaut) : piste muette, écrêtage. Il faut
        // décoder l'audio, donc FFmpeg, bloquant → hors du runtime async. Ne fait JAMAIS échouer
        // l'encodage ; le résultat est un critère du rapport (avertissement au pire).
        let audio_check: Option<crate::models::VerifyCheck> = if ok && job.audio_check_enabled {
            let job_for_audio = job.clone();
            let ffmpeg_for_audio = ffmpeg.clone();
            tokio::task::spawn_blocking(move || {
                let count = crate::services::verify::expected_tracks(&job_for_audio).audio as usize;
                let langs: Vec<String> = crate::services::verify::output_plan(&job_for_audio)
                    .audio
                    .iter()
                    .map(|t| t.lang.clone())
                    .collect();
                crate::services::audio_levels::analyze_output(
                    &ffmpeg_for_audio,
                    &job_for_audio.output_path,
                    count,
                    &langs,
                )
            })
            .await
            .ok()
            .flatten()
        } else { None };

        // Score de qualité optionnel (VMAF / SSIM) : sortie comparée à la source, seulement
        // pour un ré-encodage vidéo réussi. Désactivé par défaut. Ne fait JAMAIS échouer
        // l'encodage : en cas de problème, pas de score et un avertissement.
        // Calculé AVANT l'action sur la source : la comparaison lit la source (elle ne doit pas
        // avoir été déplacée / mise à la corbeille) et le seuil (ci-dessous) doit pouvoir
        // bloquer cette action.
        let quality_metric = crate::services::quality::QualityMetric::parse(job.quality_metric.as_deref());
        let mut quality_score: Option<f32> = None;
        if ok
            && quality_metric.is_enabled()
            && job.video_mode == "encode"
            && !same_path(&job.input_path, &job.output_path)
        {
            let _ = app.emit("encode-quality-start", serde_json::json!({
                "job_id": job.job_id,
                "metric": quality_metric.as_str(),
            }));
            match crate::services::quality::compute_quality_score(
                &ffmpeg, quality_metric, &job.output_path, &job.input_path,
            ).await {
                Ok(score) => quality_score = Some(score),
                Err(msg) => {
                    eprintln!("[WARN][quality] {} : {msg}", job.output_path);
                    // Calcul interrompu par l'utilisateur (annuler / ignorer) : ce n'est pas une
                    // anomalie à signaler, la source est de toute façon protégée plus bas.
                    let user_interrupted = CANCEL.load(Ordering::Acquire) || SKIP.load(Ordering::Acquire);
                    if !user_interrupted {
                        let _ = app.emit("encode-warning", serde_json::json!({
                            "job_id":  job.job_id,
                            "file":    job.input_path,
                            "message": format!("{file_name} : score {} non calculé — {msg}", quality_metric.as_str().to_uppercase()),
                        }));
                    }
                }
            }
            let _ = app.emit("encode-quality-done", serde_json::json!({
                "job_id": job.job_id,
                "metric": quality_metric.as_str(),
                "score":  quality_score,
            }));
        }
        let quality_metric_out: Option<String> = quality_score
            .map(|_| quality_metric.as_str().to_string());

        // Seuil de qualité + volume audio : deviennent des critères du rapport de vérification,
        // dont le statut global décide ensuite de l'action sur la source (`Ok` exigé). Sans
        // rapport (vérification désactivée) il n'y a pas de badge où les afficher : un résultat
        // qui n'est pas OK est alors signalé par un avertissement.
        let quality_check = crate::services::quality::threshold_check(
            quality_metric,
            quality_score,
            job.quality_threshold,
            crate::services::quality::ThresholdMode::parse(&job.quality_threshold_mode),
            job.crf,
            original_mb,
            encoded_mb,
        );
        let extra_checks: Vec<crate::models::VerifyCheck> =
            audio_check.into_iter().chain(quality_check).collect();
        if !extra_checks.is_empty() {
            match verify_report.as_mut() {
                Some(r) => crate::services::verify::append_checks(r, extra_checks),
                None => {
                    for c in extra_checks.iter().filter(|c| c.status != crate::models::VerifyStatus::Ok) {
                        let _ = app.emit("encode-warning", serde_json::json!({
                            "job_id":  job.job_id,
                            "file":    job.input_path,
                            "message": format!("{file_name} : {}", c.message),
                        }));
                    }
                }
            }
        }

        // Réglages par critère (ignorer / plafonner à l'avertissement / exiger l'échec) : appliqués au
        // rapport complet (ffprobe + volume audio + qualité) AVANT l'action sur la source, qui se
        // base sur le statut global résultant.
        if let Some(r) = verify_report.as_mut() {
            crate::services::verify::apply_overrides(r, &job.verify_check_overrides);
        }

        if let Some(r) = &verify_report {
            if r.status != crate::models::VerifyStatus::Ok {
                let details: Vec<String> = r.checks.iter()
                    .filter(|c| c.status != crate::models::VerifyStatus::Ok)
                    .map(|c| c.message.clone())
                    .collect();
                eprintln!("[WARN][verify] {} : {:?} — {}", job.output_path, r.status, details.join(" ; "));
            }
        }

        // Action sur la SOURCE (déplacer / corbeille ; défaut « keep » = rien). Après la vérification
        // et seulement si elle est OK (voir `services::source_action::plan`). Une erreur n'affecte
        // jamais l'encodage : la sortie est bonne, la source reste en place et on le dit.
        let source_action_result = if ok {
            use crate::services::source_action as sa;
            let output_has_data = std::fs::metadata(&job.output_path)
                .map(|m| m.is_file() && m.len() > 0)
                .unwrap_or(false);
            let plan = sa::plan(
                &job.source_action,
                job.verify_enabled,
                verify_report.as_ref().map(|r| r.status),
                same_path(&job.input_path, &job.output_path),
                output_has_data,
            );
            // Annulation / skip pendant les contrôles : lus ICI, après VMAF/SSIM et volume audio
            // (et non une fois pour toutes juste après FFmpeg). Un contrôle interrompu n'a produit
            // aucun critère, le rapport resterait `Ok` : sans ce garde, la source partait quand
            // même à la corbeille / dans `_originals` alors que l'utilisateur venait d'annuler.
            let interrupted = CANCEL.load(Ordering::Acquire) || SKIP.load(Ordering::Acquire);
            let plan = sa::hold_if_interrupted(plan, interrupted);
            match plan {
                sa::Plan::Nothing => None,
                sa::Plan::Kept(action, reason) => Some(sa::kept(action, &file_name, &reason)),
                sa::Plan::Run(action) => {
                    let (src, dir, name) = (
                        job.input_path.clone(),
                        job.source_move_dir.clone(),
                        file_name.clone(),
                    );
                    // Déplacement inter-volumes = copie complète : bloquant, hors runtime async.
                    let res = tokio::task::spawn_blocking(move || {
                        sa::run(action, std::path::Path::new(&src), &dir, &name, &sa::system_trash)
                    })
                    .await
                    .unwrap_or_else(|_| {
                        sa::failed(action, &file_name, "tâche interrompue")
                    });
                    Some(res)
                }
            }
        } else { None };
        if let Some(r) = &source_action_result {
            eprintln!("[source-action] {} : {} ({})", job.input_path, r.outcome, r.message);
        }

        // Historique par fichier + réglages : base de l'estimation de taille à
        // réglages identiques. Une erreur SQLite ne doit jamais faire échouer l'encodage.
        if ok {
            if let Err(e) = crate::db::record_encoded_file_with_quality(
                &file_name, original_mb, encoded_mb, file_duration, elapsed,
                job.crf, &job.preset, &job.video_mode,
                quality_metric_out.as_deref(), quality_score,
            ).await {
                eprintln!("[db] Enregistrement du fichier encodé impossible : {e}");
            }
        }

        if cfg.discord_enabled && !cfg.discord_bot_token.is_empty() && !cfg.discord_log_channel_id.is_empty() {
            let token = cfg.discord_bot_token.clone();
            let channel = cfg.discord_log_channel_id.clone();
            let file_name_clone = file_name.clone();
            
            if ok && cfg.discord_notify_file_done {
                let crf_val = job.crf;
                let preset_val = job.preset.clone();
                let fields_file_done = crate::commands::discord::fields_for(&cfg, "file_done");
                let note_file_done = cfg.discord_custom_notes.get("file_done").cloned().unwrap_or_default();
                tokio::spawn(async move {
                    discord_notify_file_done(
                        &token,
                        &channel,
                        &file_name_clone,
                        original_mb,
                        encoded_mb,
                        elapsed,
                        crf_val,
                        &preset_val,
                        &fields_file_done,
                        &note_file_done,
                    ).await;
                });
            } else if !ok && !cancelled && !skipped && cfg.discord_notify_error {
                let fields_error = crate::commands::discord::fields_for(&cfg, "error");
                let note_error = cfg.discord_custom_notes.get("error").cloned().unwrap_or_default();
                // Extraire les dernières lignes utiles du stderr FFmpeg (max 800 chars
                // pour rester dans les limites d'un embed Discord).
                let err_msg = ffmpeg_stderr
                    .as_deref()
                    .unwrap_or("Échec de l'encodage")
                    .chars()
                    .rev()
                    .take(800)
                    .collect::<String>()
                    .chars()
                    .rev()
                    .collect::<String>();
                tokio::spawn(async move {
                    discord_notify_error(
                        &token,
                        &channel,
                        &file_name_clone,
                        &err_msg,
                        &fields_error,
                        &note_error,
                    ).await;
                });
            }
        }

        if ok {
            let gain = if original_mb > 0.0 {
                100.0 * (original_mb - encoded_mb) / original_mb
            } else { 0.0 };
            let _ = app.notification()
                .builder()
                .title("✅ Encodage terminé")
                .body(&format!(
                    "{} — {:.0}% de gain ({:.1} MB → {:.1} MB)",
                    file_name, gain, original_mb, encoded_mb,
                ))
                .show();
        } else if guard_discarded {
            let _ = app.notification()
                .builder()
                .title("↩ Sortie supprimée")
                .body(&format!("{} — pas plus légère que la source, source conservée", file_name))
                .show();
        } else if cancelled {
            let _ = app.notification()
                .builder()
                .title("⏹ Fichier annulé")
                .body(&format!("{} — fichier partiel supprimé", file_name))
                .show();
        } else if skipped {
            let _ = app.notification()
                .builder()
                .title("⏭ Fichier ignoré")
                .body(&format!("{} — passé au suivant", file_name))
                .show();
        } else {
            let _ = app.notification()
                .builder()
                .title("❌ Échec d'encodage")
                .body(&format!("{} — fichier partiel supprimé", file_name))
                .show();
        }

        results.push(FileResult {
            job_id: job.job_id.clone(), 
            path: job.input_path.clone(),
            name: file_name.clone(),
            status: if cancelled     { "cancelled".to_string() }
                    else if skipped { "skipped".to_string() }
                    else if ok      { "ok".to_string() }
                    else            { "error".to_string() },
            original_mb, encoded_mb, duration_secs: file_duration, encode_secs: elapsed,
            error_msg: if ok || cancelled || skipped { None } else { ffmpeg_stderr.clone() },
            verify: verify_report.clone(),
            size_guard: size_hit.clone(),
            source_action: source_action_result.clone(),
            quality_metric: quality_metric_out.clone(),
            quality_score,
        });

        let _ = app.emit("encode-file-done", serde_json::json!({
            "job_id":      job.job_id,                   
            "index":       idx,
            "path":        job.input_path,                
            "name":        filename_of(&job.input_path),
            "status":      if ok      { "ok" }
                           else if skipped { "skipped" }
                           else       { "error" },
            "original_mb": original_mb,
            "encoded_mb":  encoded_mb,
            "encode_secs": elapsed,
            "verify":      verify_report,
            "size_guard":  size_hit,
            "source_action": source_action_result,
            "quality_metric": quality_metric_out,
            "quality_score":  quality_score,
            "error_msg":   if ok || cancelled || skipped { serde_json::Value::Null }
                           else { serde_json::Value::String(
                               ffmpeg_stderr.clone().unwrap_or_default()
                           )},
        }));

        { lock_meta().current_out = None; }
        // Échec / annulation / skip : le nettoyage du partiel est déjà fait
        crate::utils::clear_encode_marker();
        idx += 1;
    }

    // Résumé global
    let success_count = results.iter().filter(|r| r.status == "ok").count();
    // Un fichier dont la sortie a été supprimée (garde-fou taille) ne doit pas gonfler le gain.
    let counted = |r: &&FileResult| !r.size_guard.as_ref().map_or(false, |h| h.discarded);
    let total_original: f64 = results.iter().filter(counted).map(|r| r.original_mb).sum();
    let total_encoded: f64 = results.iter().filter(counted).map(|r| r.encoded_mb).sum();
    let gain_pct = if total_original > 0.0 {
        100.0 * (total_original - total_encoded) / total_original
    } else { 0.0 };
    let elapsed_secs = start_all.elapsed().as_secs();

    let _ = app.notification()
        .builder()
        .title("📦 RenCodeX — File terminée")
        .body(&format!(
            "{}/{} fichiers réussis · Gain total {:.1}% · Durée {}m{}s",
            success_count, total, gain_pct,
            elapsed_secs / 60, elapsed_secs % 60,
        ))
        .show();

    let scores: Vec<f32> = results.iter().filter_map(|r| r.quality_score).collect();
    let session_quality_score = crate::services::quality::mean_score(&scores);
    let session_quality_metric = results.iter().find_map(|r| {
        r.quality_score.and(r.quality_metric.clone())
    });
    let summary = EncodeSummary {
        files: results,
        total_original_mb: total_original,
        total_encoded_mb: total_encoded,
        total_secs: start_all.elapsed().as_secs_f64(),
        quality_metric: session_quality_metric,
        quality_score: session_quality_score,
    };

    // Teardown de session — même ordre que l'init : ENCODING=false en dernier.
    {
        store_f64(&PERCENT, 0.0);
        store_f64(&SPEED, 0.0);
        store_f64(&REMAINING, 0.0);
        {
            let mut meta = lock_meta();
            meta.current_file = String::new();
            meta.queue_names = Vec::new();
            meta.start_time = None;
        }
        ENCODING.store(false, Ordering::Release);
    }
    // Fin de session : la mise en veille redevient possible.
    drop(sleep_guard);

    // BUG-06 : "encode-done" est écouté côté front (BotTab.svelte, pour
    // réinitialiser l'affichage de progression du panneau Discord) mais
    // n'était jamais émis par le backend. On l'émet ici, une fois la file
    // terminée (que ce soit un succès complet, partiel, ou une annulation).
    let _ = app.emit("encode-done", serde_json::json!({
        "success_count": success_count,
        "total": total,
    }));

    if cfg.discord_enabled
        && cfg.discord_notify_summary
        && !cfg.discord_bot_token.is_empty()
        && !cfg.discord_log_channel_id.is_empty()
    {
        let fields_summary = crate::commands::discord::fields_for(&cfg, "summary");
        let note_summary = cfg.discord_custom_notes.get("summary").map(|s| s.as_str()).unwrap_or("");
        discord_notify(&cfg.discord_bot_token, &cfg.discord_log_channel_id, &summary, &fields_summary, note_summary).await;
    }

    Ok(summary)
}