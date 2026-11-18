//! Vérification post-encodage du fichier produit (Windows-only, ffprobe).
//!
//! Résultat par critère, puis agrégé (le pire l'emporte). Critères :
//!   - `probe`           : ffprobe lit le fichier sans erreur ;
//!   - `duration`        : durée sortie vs source, tolérance configurable ;
//!   - `*_tracks`        : nombre de pistes vidéo / audio / sous-titres attendu vs réel ;
//!   - `video_codec`     : en mode encodage, HEVC « Main 10 » (`video_codec = "hevc"`) ou H.264
//!                         « High » (`"h264"`) — détecte un repli silencieux ou une copie
//!                         involontaire ; même codec que la source en mode copie ;
//!   - `video_pixfmt`    : espace pixel en mode encodage : 4:2:0 10 bits (HEVC) ou 4:2:0 8 bits
//!                         `yuv420p` (H.264) ;
//!   - `video_resolution` / `video_fps` : identiques à la source ;
//!   - `hdr`             : `color_primaries` / `color_transfer` / `color_space` conservés quand
//!                         la source est HDR ; `dolby_vision` : RPU conservé si `preserve_dv`
//!                         (sans objet quand on encode en H.264) ;
//!   - `video_bitrate`   : débit vidéo plausible pour le CRF visé (encodage seulement) ;
//!   - `audio_languages` / `sub_languages` : langues ET ordre des pistes de sortie ;
//!   - `audio_default` / `sub_default`     : drapeaux « par défaut » / « forcé » demandés ;
//!   - `track_titles` / `title` / `chapters` : modes de titres et de chapitres appliqués ;
//!   - `av_sync`         : décalage de départ (`start_time`) et durée de chaque piste audio
//!                         comparés à ceux de la vidéo (voir `av_sync_check`) ;
//!   - `audio_levels`    : piste muette / écrêtage (ajouté par `services::audio_levels`, car il
//!                         faut décoder l'audio : ce n'est pas un critère ffprobe) ;
//!   - `quality`         : seuil sur le score VMAF / SSIM (ajouté par `services::quality`).
//!
//! Règles de sévérité :
//!   - fichier illisible, flux absents, durée illisible ou hors tolérance → `Failed` ;
//!   - moins de pistes que prévu → `Failed` (une piste perdue = contenu perdu) ;
//!   - codec / profil / résolution / fps / métadonnées HDR / langue de piste différents de
//!     ce que le job demandait → `Failed` (le contenu n'est pas celui attendu) ;
//!   - drapeau « par défaut » faux → `Failed` en MKV, `Warning` en MP4 (le MP4 stocke ce
//!     drapeau autrement : la lecture par ffprobe y est moins fiable) ;
//!   - plus de pistes que prévu, ordre ou drapeau « forcé » différent, titres, chapitres,
//!     débit atypique, durée source inconnue, ffprobe bavard sur stderr → `Warning`.
//!
//! Ce que chaque piste de sortie doit porter (langue, titre, drapeaux) est lu dans les arguments
//! de `build_ffmpeg_args` : c'est la commande réellement lancée, donc la vérité du job, sans
//! recopier la logique des règles (audio par défaut, corrections manuelles, ordre…).
//! Seuls les réglages EXPLICITES du job sont contrôlés : ce que la source portait et que le job
//! ne touche pas (drapeaux de la source, titres conservés) n'est pas connu du job, donc pas vérifié.
//!
//! `evaluate` / `parse_probe` / `expected_tracks` / `output_plan` sont purs (testés sans ffprobe).
//! `verify_output` est bloquant : l'appeler dans `spawn_blocking`.

use crate::models::{EncodeJob, VerifyCheck, VerifyReport, VerifyStatus};
use crate::utils::normalize_lang;
use serde_json::Value;
use std::path::Path;
use std::process::Command;

/// Flux vidéo principal du fichier produit (le premier hors jaquette).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct VideoProbe {
    pub codec_name: String,
    /// Profil ffprobe (« Main 10 »…), vide si absent.
    pub profile: String,
    pub pix_fmt: String,
    pub width: u32,
    pub height: u32,
    /// `avg_frame_rate` (à défaut `r_frame_rate`), `None` si absent ou 0/0.
    pub fps: Option<f64>,
    pub color_primaries: String,
    pub color_transfer: String,
    pub color_space: String,
    /// Débit du flux en bit/s (champ `bit_rate`, à défaut tag `BPS` du MKV).
    pub bit_rate: Option<u64>,
    /// Side data « DOVI configuration record » présente (RPU Dolby Vision conservé).
    pub has_dovi: bool,
    /// `start_time` du flux en secondes (peut être négatif), `None` si absent (`N/A`).
    pub start_secs: Option<f64>,
    /// Durée du flux en secondes : champ `duration`, à défaut tag MKV `DURATION`.
    pub duration_secs: Option<f64>,
}

/// Une piste audio ou de sous-titres du fichier produit.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct TrackProbe {
    /// Tag `language` brut (vide si absent).
    pub language: String,
    /// Tag `title` (vide si absent).
    pub title: String,
    pub default: bool,
    pub forced: bool,
    /// Disposition `hearing_impaired` (SDH), `visual_impaired` (audiodescription), `comment`
    /// (commentaire) et `original` (langue originale) du flux produit.
    pub hearing_impaired: bool,
    pub visual_impaired: bool,
    pub comment: bool,
    pub original: bool,
    pub bit_rate: Option<u64>,
    /// `start_time` du flux en secondes (peut être négatif), `None` si absent (`N/A`).
    pub start_secs: Option<f64>,
    /// Durée du flux en secondes : champ `duration`, à défaut tag MKV `DURATION`.
    pub duration_secs: Option<f64>,
}

/// Ce que ffprobe a relevé dans le fichier produit.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ProbeData {
    pub duration_secs: Option<f64>,
    pub video: u32,
    pub audio: u32,
    pub subtitle: u32,
    /// Sortie d'erreur de ffprobe (`-v error`) même quand il a réussi : fichier lisible mais suspect.
    pub stderr: String,
    /// Détail du flux vidéo principal (`None` si aucun flux vidéo).
    pub video_stream: Option<VideoProbe>,
    /// Pistes audio / sous-titres, dans l'ordre du fichier.
    pub audio_streams: Vec<TrackProbe>,
    pub subtitle_streams: Vec<TrackProbe>,
    /// Nombre de chapitres du fichier.
    pub chapters: u32,
    /// Titre global (`format.tags.title`), `None` si absent.
    pub format_title: Option<String>,
    /// Débit global du fichier en bit/s (`format.bit_rate`).
    pub format_bit_rate: Option<u64>,
}

/// Nombre de pistes attendu dans la sortie.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ExpectedTracks {
    pub video: u32,
    pub audio: u32,
    pub subtitle: u32,
}

/// Pistes attendues dans la sortie, déduites du job.
///
/// Reflète `services::media::build_ffmpeg_args` (le test `drift::expected_matches_real_mapping`
/// compare les deux : s'il échoue, la sélection de pistes a changé d'un côté seulement) :
///   - vidéo : un seul flux (`-map 0:v:0`) ;
///   - audio : choix manuel par piste (`track_edits[..].included`) sinon langue normalisée +
///     `audio_overrides` gardée si dans `audio_langs` ; si AUCUNE ne correspond ET qu'aucun choix
///     manuel n'existe, fallback `-map 0:a` = toutes ;
///   - sous-titres : langue normalisée + `sub_overrides`, gardée si dans `sub_langs` (pas de
///     fallback), plus tous les sous-titres externes.
pub fn expected_tracks(job: &EncodeJob) -> ExpectedTracks {
    let eff_lang = |index: u32, language: &str, overrides: &std::collections::HashMap<String, String>| {
        overrides
            .get(&index.to_string())
            .cloned()
            .unwrap_or_else(|| normalize_lang(language))
    };

    let video = job.streams.iter().any(|s| s.codec_type == "video") as u32;

    // Choix manuel par piste (panneau « Pistes ») : prioritaire sur le filtre de langue,
    // comme dans `build_ffmpeg_args`.
    let manual = |index: u32| job.track_edits.get(&index.to_string()).and_then(|e| e.included);

    let audio_streams: Vec<_> = job.streams.iter().filter(|s| s.codec_type == "audio").collect();
    let audio_all = audio_streams.len() as u32;
    let audio_kept = audio_streams
        .iter()
        .filter(|s| {
            manual(s.index).unwrap_or_else(|| {
                let lang = eff_lang(s.index, &s.language, &job.audio_overrides);
                job.audio_langs.contains(&lang)
            })
        })
        .count() as u32;
    // Repli « toutes les pistes » seulement si l'utilisateur n'a rien décidé à la main :
    // tout décocher volontairement donne une sortie sans audio.
    let has_manual = audio_streams.iter().any(|s| manual(s.index).is_some());
    let audio = if audio_kept == 0 && !has_manual { audio_all } else { audio_kept };
    // Pistes audio externes (Studio › Ajouter) : toujours ajoutées après celles de la source.
    let audio = audio + job.external_audios.len() as u32;

    let internal_subs = job
        .streams
        .iter()
        .filter(|s| s.codec_type == "subtitle")
        .filter(|s| {
            manual(s.index).unwrap_or_else(|| {
                job.sub_langs.contains(&eff_lang(s.index, &s.language, &job.sub_overrides))
            })
        })
        .count() as u32;

    ExpectedTracks {
        video,
        audio,
        subtitle: internal_subs + job.external_subs.len() as u32,
    }
}

/// Valeur d'un tag ffprobe, sans tenir compte de la casse de la clé (MKV : `BPS`, `title`…).
fn tag<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v.get("tags")?
        .as_object()?
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(key))
        .and_then(|(_, val)| val.as_str())
}

/// Nombre ffprobe : ffprobe sérialise la plupart des entiers en chaînes (`"bit_rate":"4500000"`).
fn num_u64(v: Option<&Value>) -> Option<u64> {
    let v = v?;
    v.as_u64().or_else(|| v.as_str().and_then(|s| s.trim().parse::<u64>().ok()))
}

/// `"24000/1001"` → 23.976… ; `"0/0"`, absent ou illisible → `None`.
fn parse_rate(s: &str) -> Option<f64> {
    let (n, d) = s.split_once('/').unwrap_or((s, "1"));
    let (n, d) = (n.trim().parse::<f64>().ok()?, d.trim().parse::<f64>().ok()?);
    let r = n / d;
    (r.is_finite() && r > 0.0).then_some(r)
}

fn flag(s: &Value, name: &str) -> bool {
    s.pointer(&format!("/disposition/{name}")).and_then(Value::as_i64).unwrap_or(0) == 1
}

/// Secondes d'un champ ffprobe (chaîne `"0.007000"` ou nombre) ; `N/A`, illisible ou non fini → `None`.
fn secs_field(s: &Value, key: &str) -> Option<f64> {
    let v = s.get(key)?;
    v.as_f64()
        .or_else(|| v.as_str().and_then(|t| t.trim().parse::<f64>().ok()))
        .filter(|f| f.is_finite())
}

/// Tag MKV `DURATION` (`"01:30:05.123000000"`) → secondes. Absent ou illisible → `None`.
fn tag_duration_secs(s: &Value) -> Option<f64> {
    let raw = tag(s, "DURATION")?.trim();
    let mut total = 0.0_f64;
    let mut parts = 0;
    for part in raw.split(':') {
        total = total * 60.0 + part.trim().parse::<f64>().ok()?;
        parts += 1;
    }
    (parts == 3 && total.is_finite() && total >= 0.0).then_some(total)
}

/// Durée d'un flux : champ `duration`, sinon tag `DURATION` (le MKV n'écrit souvent que lui).
fn stream_duration_secs(s: &Value) -> Option<f64> {
    secs_field(s, "duration").filter(|d| *d >= 0.0).or_else(|| tag_duration_secs(s))
}

fn track_probe(s: &Value) -> TrackProbe {
    TrackProbe {
        start_secs: secs_field(s, "start_time"),
        duration_secs: stream_duration_secs(s),
        language: tag(s, "language").unwrap_or("").to_string(),
        title: tag(s, "title").unwrap_or("").to_string(),
        default: flag(s, "default"),
        forced: flag(s, "forced"),
        hearing_impaired: flag(s, "hearing_impaired"),
        visual_impaired: flag(s, "visual_impaired"),
        comment: flag(s, "comment"),
        original: flag(s, "original"),
        bit_rate: num_u64(s.get("bit_rate")).or_else(|| tag(s, "BPS").and_then(|b| b.trim().parse().ok())),
    }
}

fn video_probe(s: &Value) -> VideoProbe {
    let text = |k: &str| s.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    VideoProbe {
        start_secs: secs_field(s, "start_time"),
        duration_secs: stream_duration_secs(s),
        codec_name: text("codec_name"),
        profile: text("profile"),
        pix_fmt: text("pix_fmt"),
        width: num_u64(s.get("width")).unwrap_or(0) as u32,
        height: num_u64(s.get("height")).unwrap_or(0) as u32,
        fps: s
            .get("avg_frame_rate")
            .and_then(Value::as_str)
            .and_then(parse_rate)
            .or_else(|| s.get("r_frame_rate").and_then(Value::as_str).and_then(parse_rate)),
        color_primaries: text("color_primaries"),
        color_transfer: text("color_transfer"),
        color_space: text("color_space"),
        bit_rate: num_u64(s.get("bit_rate")).or_else(|| tag(s, "BPS").and_then(|b| b.trim().parse().ok())),
        has_dovi: s
            .get("side_data_list")
            .and_then(Value::as_array)
            .is_some_and(|l| {
                l.iter().any(|d| {
                    d.get("side_data_type")
                        .and_then(Value::as_str)
                        .is_some_and(|t| t.to_ascii_lowercase().contains("dovi"))
                })
            }),
    }
}

/// Interprète la sortie JSON de `ffprobe -show_format -show_streams -show_chapters`.
pub fn parse_probe(stdout: &[u8], stderr: String) -> Result<ProbeData, String> {
    let v: Value = serde_json::from_slice(stdout)
        .map_err(|e| format!("sortie ffprobe illisible : {e}"))?;
    let streams = v
        .get("streams")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty())
        .ok_or_else(|| "ffprobe ne trouve aucun flux dans le fichier".to_string())?;

    let mut d = ProbeData { stderr, ..Default::default() };
    for s in streams {
        match s.get("codec_type").and_then(Value::as_str).unwrap_or("") {
            "video" if !flag(s, "attached_pic") => {
                d.video += 1;
                if d.video_stream.is_none() {
                    d.video_stream = Some(video_probe(s));
                }
            }
            "audio" => {
                d.audio += 1;
                d.audio_streams.push(track_probe(s));
            }
            "subtitle" => {
                d.subtitle += 1;
                d.subtitle_streams.push(track_probe(s));
            }
            _ => {}
        }
    }
    d.duration_secs = v
        .pointer("/format/duration")
        .and_then(|x| x.as_str().map(str::to_owned).or_else(|| x.as_f64().map(|f| f.to_string())))
        .and_then(|s| s.parse::<f64>().ok())
        .filter(|f| f.is_finite() && *f > 0.0);
    d.chapters = v.get("chapters").and_then(Value::as_array).map_or(0, |c| c.len() as u32);
    d.format_title = v.get("format").and_then(|f| tag(f, "title")).map(str::to_string);
    d.format_bit_rate = num_u64(v.pointer("/format/bit_rate")).filter(|b| *b > 0);
    Ok(d)
}

/// Lance ffprobe sur le fichier produit.
pub fn probe_file(ffprobe: &Path, file: &Path) -> Result<ProbeData, String> {
    if !file.is_file() {
        return Err("le fichier de sortie est introuvable".to_string());
    }
    let mut cmd = Command::new(ffprobe);
    cmd.args(["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "-show_chapters"])
        .arg(file);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd
        .output()
        .map_err(|e| format!("ffprobe n'a pas pu démarrer ({}) : {e}", ffprobe.display()))?;
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    if !out.status.success() {
        return Err(if stderr.is_empty() {
            format!("ffprobe a échoué ({})", out.status)
        } else {
            stderr
        });
    }
    parse_probe(&out.stdout, stderr)
}

fn check(id: &str, status: VerifyStatus, expected: String, actual: String, message: String) -> VerifyCheck {
    VerifyCheck { id: id.to_string(), status, expected, actual, message }
}

fn fmt_secs(s: f64) -> String {
    format!("{s:.1} s")
}

fn tracks_check(id: &str, label: &str, expected: u32, actual: u32) -> VerifyCheck {
    let (status, message) = if actual == expected {
        (VerifyStatus::Ok, format!("{label} : {actual} piste(s), comme prévu"))
    } else if actual < expected {
        (
            VerifyStatus::Failed,
            format!("{label} : {} piste(s) manquante(s)", expected - actual),
        )
    } else {
        (
            VerifyStatus::Warning,
            format!("{label} : {} piste(s) en trop", actual - expected),
        )
    };
    check(id, status, expected.to_string(), actual.to_string(), message)
}

#[cfg(test)]
fn duration_check(job: &EncodeJob, out_secs: Option<f64>) -> VerifyCheck {
    duration_check_with_offset(job, out_secs, 0.0)
}

/// Comme `duration_check`, mais la durée attendue est allongée de `extra_secs` : une piste audio
/// décalée vers l'avenir finit plus tard que la vidéo, donc le conteneur dure d'autant plus.
fn duration_check_with_offset(job: &EncodeJob, out_secs: Option<f64>, extra_secs: f64) -> VerifyCheck {
    let src = job.duration_secs;
    let sane = |v: f64, default: f64| if v.is_finite() && v >= 0.0 { v } else { default };
    let tol_secs = sane(job.verify_duration_tol_secs, 2.0);
    let tol_pct = sane(job.verify_duration_tol_pct, 1.0);

    if !(src.is_finite() && src > 0.0) {
        return check(
            "duration",
            VerifyStatus::Warning,
            "—".into(),
            out_secs.map(fmt_secs).unwrap_or_else(|| "—".into()),
            "Durée source inconnue : comparaison impossible".into(),
        );
    }
    let src = src + extra_secs.max(0.0);
    // Tolérance effective : la plus large de « ± N s » et « ± N % de la source ».
    let tol = tol_secs.max(src * tol_pct / 100.0);
    let expected = format!("{} ± {}", fmt_secs(src), fmt_secs(tol));

    let Some(out) = out_secs else {
        return check(
            "duration",
            VerifyStatus::Failed,
            expected,
            "illisible".into(),
            "Le fichier produit n'indique aucune durée (écriture interrompue ?)".into(),
        );
    };
    let delta = (out - src).abs();
    let (status, message) = if delta <= tol {
        (VerifyStatus::Ok, format!("Écart de {} (tolérance ± {})", fmt_secs(delta), fmt_secs(tol)))
    } else {
        (
            VerifyStatus::Failed,
            format!(
                "Écart de {} : {} que la source (tolérance ± {})",
                fmt_secs(delta),
                if out < src { "plus court" } else { "plus long" },
                fmt_secs(tol)
            ),
        )
    };
    check("duration", status, expected, fmt_secs(out), message)
}

// ─── Ce que le job demande à chaque piste de sortie ─────────────────────────

/// Dispositions « d'attribut » vérifiées en plus de `default` / `forced`.
const ATTR_DISPOSITIONS: [&str; 4] = ["hearing_impaired", "visual_impaired", "comment", "original"];

/// Libellé français d'une disposition d'attribut.
fn attr_label(name: &str) -> &'static str {
    match name {
        "hearing_impaired" => "sourds et malentendants",
        "visual_impaired" => "audiodescription",
        "comment" => "commentaire",
        _ => "langue originale",
    }
}

/// Valeur de la disposition `name` relevée dans le fichier produit.
fn attr_actual(t: &TrackProbe, name: &str) -> bool {
    match name {
        "hearing_impaired" => t.hearing_impaired,
        "visual_impaired" => t.visual_impaired,
        "comment" => t.comment,
        _ => t.original,
    }
}

/// Ce que le job impose à UNE piste de sortie. `None` = le job n'y touche pas (la source fait foi,
/// et le job ne la connaît pas) : ce champ n'est alors pas vérifié.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct PlannedTrack {
    /// Langue demandée, normalisée (`fre`, `eng`…).
    pub lang: String,
    /// Titre imposé (`Some("")` = titre effacé).
    pub title: Option<String>,
    /// Drapeau « par défaut » imposé.
    pub default: Option<bool>,
    /// Drapeau « forcé » imposé.
    pub forced: Option<bool>,
    /// Flags d'attribut imposés (nom de disposition FFmpeg, activé) : `hearing_impaired`,
    /// `visual_impaired`, `comment`, `original`. Absent = la source fait foi.
    pub attrs: Vec<(&'static str, bool)>,
    /// Décalage de synchronisation voulu (ms, `-itsoffset`), 0 = aucun. Renseigné pour l'audio :
    /// la vérification de synchro l'attend dans le fichier produit au lieu de le signaler.
    pub delay_ms: i64,
}

/// Pistes audio / sous-titres de sortie dans l'ordre voulu, et titre global demandé.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct OutputPlan {
    pub audio: Vec<PlannedTrack>,
    pub subs: Vec<PlannedTrack>,
    /// Titre global imposé (`Some("")` = aucun titre) ; `None` = titre de la source conservé.
    pub title: Option<String>,
}

/// `a:2` / `s:0` → `('a', 2)` ; `a` seul (toutes les pistes) ou autre chose → `None`.
fn split_spec(spec: &str) -> Option<(char, usize)> {
    let (kind, n) = spec.split_once(':')?;
    let kind = kind.chars().next().filter(|c| (*c == 'a' || *c == 's') && kind.len() == 1)?;
    Some((kind, n.parse().ok()?))
}

/// Déduit le plan de sortie de la commande FFmpeg du job (voir l'en-tête du module).
pub fn output_plan(job: &EncodeJob) -> OutputPlan {
    let (args, _) = crate::services::media::build_ffmpeg_args(job);
    plan_from_args(job, &args)
}

pub fn plan_from_args(job: &EncodeJob, args: &[String]) -> OutputPlan {
    let mut plan = OutputPlan::default();
    let planned = |lang: &str| PlannedTrack { lang: normalize_lang(lang), ..Default::default() };

    // Chemin de chaque entrée FFmpeg, dans l'ordre des `-i` (index d'entrée = rang).
    let inputs: Vec<&String> = args.windows(2).filter(|w| w[0] == "-i").map(|w| &w[1]).collect();

    // 1. Pistes de sortie, dans l'ordre des `-map` (= l'ordre d'écriture de FFmpeg).
    for w in args.windows(2).filter(|w| w[0] == "-map") {
        let m = w[1].as_str();
        if m == "0:a" {
            // Repli « toutes les pistes audio » : ordre de la source.
            plan.audio.extend(
                job.streams.iter().filter(|s| s.codec_type == "audio").map(|s| planned(&s.language)),
            );
        } else if let Some(idx) = m.strip_prefix("0:").and_then(|n| n.parse::<u32>().ok()) {
            if let Some(s) = job.streams.iter().find(|s| s.index == idx) {
                match s.codec_type.as_str() {
                    "audio" => plan.audio.push(planned(&s.language)),
                    "subtitle" => plan.subs.push(planned(&s.language)),
                    _ => {}
                }
            }
        } else if let Some(k) = m.strip_suffix(":s:0").and_then(|n| n.parse::<usize>().ok()) {
            // Sous-titre externe : entrée `k` = `external_subs[k - 1]`.
            if let Some(ext) = k.checked_sub(1).and_then(|i| job.external_subs.get(i)) {
                plan.subs.push(planned(&ext.language));
            } else if let Some(s) = inputs.get(k).and_then(|path| {
                // Sous-titre interne stylé : entrée = son fichier ASS (`styled_subs`), langue du flux source.
                job.styled_subs.iter().chain(job.cut_subs.iter()).find(|(_, p)| p == path)
                    .and_then(|(idx, _)| job.streams.iter().find(|s| s.index.to_string() == *idx))
            }) {
                plan.subs.push(planned(&s.language));
            }
        } else if let Some(ext) = m.strip_suffix(":a:0").and_then(|_| {
            // Piste audio externe : entrée = son fichier (`external_audios`).
            let k = m.split(':').next()?.parse::<usize>().ok()?;
            let path = inputs.get(k)?;
            job.external_audios.iter().find(|e| &e.path == *path)
        }) {
            plan.audio.push(PlannedTrack { delay_ms: ext.offset_ms, ..planned(&ext.language) });
        } else if let Some((k, idx)) = m.split_once(':').and_then(|(k, n)| {
            Some((k.parse::<usize>().ok()?, n.parse::<u32>().ok()?))
        }) {
            // Piste décalée (audio ou sous-titre interne) : le fichier principal relu après les
            // sous-titres externes (entrée > `external_subs.len()`), `idx` = index du flux SOURCE.
            if k > job.external_subs.len() {
                if let Some(s) = job.streams.iter().find(|s| s.index == idx) {
                    match s.codec_type.as_str() {
                        "audio" => {
                            // Même source que `audio_delay_ms` de `ffmpeg_args.rs`.
                            let delay_ms = job
                                .track_edits
                                .get(&s.index.to_string())
                                .and_then(|e| e.audio_delay_ms)
                                .unwrap_or(0);
                            plan.audio.push(PlannedTrack { delay_ms, ..planned(&s.language) });
                        }
                        "subtitle" => plan.subs.push(planned(&s.language)),
                        _ => {}
                    }
                }
            }
        }
    }

    // 2. Langue, titre et drapeaux imposés piste par piste.
    let track = |plan: &OutputPlan, kind: char, n: usize| -> Option<usize> {
        let list = if kind == 'a' { &plan.audio } else { &plan.subs };
        (n < list.len()).then_some(n)
    };
    for w in args.windows(2) {
        let (flag, val) = (w[0].as_str(), w[1].as_str());
        if let Some((kind, n)) = flag.strip_prefix("-metadata:s:").and_then(split_spec) {
            let (Some(n), Some((key, v))) = (track(&plan, kind, n), val.split_once('=')) else { continue };
            let t = if kind == 'a' { &mut plan.audio[n] } else { &mut plan.subs[n] };
            match key {
                "language" => t.lang = normalize_lang(v),
                "title" => t.title = Some(v.to_string()),
                _ => {}
            }
        } else if let Some((kind, n)) = flag.strip_prefix("-disposition:").and_then(split_spec) {
            let Some(n) = track(&plan, kind, n) else { continue };
            let t = if kind == 'a' { &mut plan.audio[n] } else { &mut plan.subs[n] };
            let parse = |name: &str| {
                if val.contains(&format!("+{name}")) {
                    Some(true)
                } else if val.contains(&format!("-{name}")) {
                    Some(false)
                } else {
                    None
                }
            };
            t.default = parse("default").or(t.default);
            t.forced = parse("forced").or(t.forced);
            for name in ATTR_DISPOSITIONS {
                if let Some(on) = parse(name) {
                    t.attrs.retain(|(n, _)| *n != name);
                    t.attrs.push((name, on));
                }
            }
        } else if flag == "-metadata" {
            if let Some(t) = val.strip_prefix("title=") {
                plan.title = Some(t.to_string());
            }
        }
    }
    // Pas de titre explicite mais tags globaux non reportés : le titre de la source disparaît.
    if plan.title.is_none() && args.iter().any(|a| a == "-map_metadata:g") {
        plan.title = Some(String::new());
    }
    plan
}

// ─── Critères vidéo ──────────────────────────────────────────────────────────

fn is_copy(job: &EncodeJob) -> bool {
    job.video_copied()
}

/// Encodage H.264 (`h264_nvenc`) demandé ? Sans objet en copie (aucun encodeur lancé : la valeur de
/// `video_codec` est alors ignorée). Toute autre valeur que « h264 » = HEVC, comme `build_ffmpeg_args`.
fn encodes_h264(job: &EncodeJob) -> bool {
    !is_copy(job) && job.video_codec.trim().eq_ignore_ascii_case("h264")
}

fn source_video(job: &EncodeJob) -> Option<&crate::models::StreamInfo> {
    job.streams.iter().find(|s| s.codec_type == "video")
}

fn video_codec_check(job: &EncodeJob, v: &VideoProbe) -> Option<VerifyCheck> {
    let actual_codec = if v.codec_name.is_empty() { "inconnu" } else { v.codec_name.as_str() };
    if is_copy(job) {
        let src = source_video(job)?.codec_name.to_lowercase();
        if src.is_empty() {
            return None;
        }
        let (status, message) = if v.codec_name.eq_ignore_ascii_case(&src) {
            (VerifyStatus::Ok, format!("Copie : codec {src} conservé"))
        } else {
            (
                VerifyStatus::Failed,
                format!("Codec {actual_codec} au lieu de {src} : la vidéo n'a pas été copiée telle quelle"),
            )
        };
        return Some(check("video_codec", status, src, actual_codec.to_string(), message));
    }

    let profile = v.profile.trim();
    let actual = if profile.is_empty() { actual_codec.to_string() } else { format!("{actual_codec} · {profile}") };
    if encodes_h264(job) {
        // `-profile:v high` : ffprobe indique exactement « High » (« High 10 », « Main »… = échec).
        let (status, message) = if !v.codec_name.eq_ignore_ascii_case("h264") {
            (
                VerifyStatus::Failed,
                format!("Codec {actual_codec} au lieu de H.264 : repli silencieux ou copie involontaire ?"),
            )
        } else if profile.is_empty() {
            (VerifyStatus::Warning, "H.264, mais ffprobe n'indique pas le profil (High attendu)".into())
        } else if profile.eq_ignore_ascii_case("high") {
            (VerifyStatus::Ok, "H.264 High, comme demandé".into())
        } else {
            (VerifyStatus::Failed, format!("Profil H.264 « {profile} » au lieu de High"))
        };
        return Some(check("video_codec", status, "h264 · High".into(), actual, message));
    }
    let (status, message) = if !v.codec_name.eq_ignore_ascii_case("hevc") {
        (
            VerifyStatus::Failed,
            format!("Codec {actual_codec} au lieu de HEVC : repli silencieux ou copie involontaire ?"),
        )
    } else if profile.is_empty() {
        (VerifyStatus::Warning, "HEVC, mais ffprobe n'indique pas le profil (Main 10 attendu)".into())
    } else if profile.to_lowercase().replace(' ', "").contains("main10") {
        (VerifyStatus::Ok, "HEVC Main 10, comme demandé".into())
    } else {
        (VerifyStatus::Failed, format!("Profil HEVC « {profile} » au lieu de Main 10"))
    };
    Some(check("video_codec", status, "hevc · Main 10".into(), actual, message))
}

/// Espace pixel : en encodage NVENC la sortie doit être en 4:2:0 10 bits (HEVC, `-pix_fmt p010le`)
/// ou en 4:2:0 8 bits `yuv420p` (H.264, NVENC ne fait pas de 10 bits).
/// En copie, le job ne connaît pas le `pix_fmt` de la source : rien à comparer.
fn video_pixfmt_check(job: &EncodeJob, v: &VideoProbe) -> Option<VerifyCheck> {
    if is_copy(job) {
        return None;
    }
    if encodes_h264(job) {
        let (status, message) = if v.pix_fmt.is_empty() {
            (VerifyStatus::Warning, "ffprobe n'indique pas l'espace pixel".to_string())
        } else if v.pix_fmt == "yuv420p" {
            (VerifyStatus::Ok, "Espace pixel yuv420p (4:2:0 8 bits)".to_string())
        } else {
            (VerifyStatus::Failed, format!("Espace pixel {} au lieu de 4:2:0 8 bits (yuv420p)", v.pix_fmt))
        };
        return Some(check("video_pixfmt", status, "yuv420p".into(), v.pix_fmt.clone(), message));
    }
    let (status, message) = if v.pix_fmt.is_empty() {
        (VerifyStatus::Warning, "ffprobe n'indique pas l'espace pixel".to_string())
    } else if v.pix_fmt.starts_with("yuv420p10") {
        (VerifyStatus::Ok, format!("Espace pixel {} (4:2:0 10 bits)", v.pix_fmt))
    } else {
        (VerifyStatus::Failed, format!("Espace pixel {} au lieu de 4:2:0 10 bits (yuv420p10le)", v.pix_fmt))
    };
    Some(check("video_pixfmt", status, "yuv420p10le".into(), v.pix_fmt.clone(), message))
}

fn video_resolution_check(job: &EncodeJob, v: &VideoProbe) -> VerifyCheck {
    let src = source_video(job).and_then(|s| Some((s.width.filter(|w| *w > 0)?, s.height.filter(|h| *h > 0)?)));
    let actual = format!("{}×{}", v.width, v.height);
    let Some((w, h)) = src else {
        return check(
            "video_resolution",
            VerifyStatus::Warning,
            "—".into(),
            actual,
            "Résolution source inconnue : comparaison impossible".into(),
        );
    };
    let expected = format!("{w}×{h}");
    let (status, message) = if (v.width, v.height) == (w, h) {
        (VerifyStatus::Ok, format!("Résolution {expected}, identique à la source"))
    } else {
        (VerifyStatus::Failed, format!("Résolution {actual} au lieu de {expected} (source)"))
    };
    check("video_resolution", status, expected, actual, message)
}

fn fmt_fps(f: f64) -> String {
    format!("{f:.3} fps")
}

/// Écart de fréquence d'images toléré (relatif) : absorbe 23,976 vs 24000/1001 et les sources VFR.
const FPS_TOLERANCE: f64 = 0.01;

fn video_fps_check(job: &EncodeJob, v: &VideoProbe) -> VerifyCheck {
    let src = job.fps;
    let actual = v.fps.map(fmt_fps).unwrap_or_else(|| "illisible".into());
    if !(src.is_finite() && src > 0.0) {
        return check(
            "video_fps",
            VerifyStatus::Warning,
            "—".into(),
            actual,
            "Fréquence d'images source inconnue : comparaison impossible".into(),
        );
    }
    let expected = fmt_fps(src);
    let Some(out) = v.fps else {
        return check(
            "video_fps",
            VerifyStatus::Warning,
            expected,
            actual,
            "ffprobe n'indique pas la fréquence d'images du fichier produit".into(),
        );
    };
    let (status, message) = if (out - src).abs() / src <= FPS_TOLERANCE {
        (VerifyStatus::Ok, format!("{actual}, identique à la source"))
    } else {
        (VerifyStatus::Failed, format!("{actual} au lieu de {expected} (source)"))
    };
    check("video_fps", status, expected, actual, message)
}

/// La source est-elle HDR ? Le tag HDR du job, ou des métadonnées de couleur HDR (BT.2020, PQ, HLG).
fn is_hdr(job: &EncodeJob) -> bool {
    let t = job.color_transfer.to_lowercase();
    !job.hdr_tag.trim().is_empty()
        || t == "smpte2084"
        || t == "arib-std-b67"
        || job.color_primaries.eq_ignore_ascii_case("bt2020")
}

fn hdr_check(job: &EncodeJob, v: &VideoProbe) -> Option<VerifyCheck> {
    if !is_hdr(job) {
        return None;
    }
    // Seules les métadonnées que le job porte sont comparées (une source sans l'une d'elles n'en exige pas).
    let fields = [
        ("color_primaries", &job.color_primaries, &v.color_primaries),
        ("color_transfer", &job.color_transfer, &v.color_transfer),
        ("color_space", &job.color_space, &v.color_space),
    ];
    let wanted: Vec<_> = fields.iter().filter(|(_, e, _)| !e.trim().is_empty()).collect();
    if wanted.is_empty() {
        return None;
    }
    let shown = |s: &str| if s.is_empty() { "absent".to_string() } else { s.to_string() };
    let bad: Vec<String> = wanted
        .iter()
        .filter(|(_, e, a)| !e.trim().eq_ignore_ascii_case(a.trim()))
        .map(|(name, e, a)| format!("{name} : {e} attendu, {} constaté", shown(a)))
        .collect();
    let expected = wanted.iter().map(|(_, e, _)| e.as_str()).collect::<Vec<_>>().join(" / ");
    let actual = wanted.iter().map(|(_, _, a)| shown(a)).collect::<Vec<_>>().join(" / ");
    let (status, message) = if bad.is_empty() {
        (VerifyStatus::Ok, "Métadonnées HDR conservées (primaires, transfert, espace)".to_string())
    } else {
        (VerifyStatus::Failed, format!("Métadonnées HDR perdues ou modifiées — {}", bad.join(" ; ")))
    };
    Some(check("hdr", status, expected, actual, message))
}

/// Dolby Vision : si l'on a demandé de préserver le RPU d'une source DV, il doit exister dans la sortie.
/// Sans objet en encodage H.264 (`preserve_dv` ignoré à l'encodage) : aucun contrôle, aucune erreur.
fn dolby_vision_check(job: &EncodeJob, v: &VideoProbe) -> Option<VerifyCheck> {
    if encodes_h264(job) {
        return None;
    }
    let tag = job.hdr_tag.to_lowercase();
    if !job.preserve_dv || !(tag.contains("dv") || tag.contains("dolby")) {
        return None;
    }
    let (status, message) = if v.has_dovi {
        (VerifyStatus::Ok, "Dolby Vision (RPU) conservé".to_string())
    } else {
        (
            VerifyStatus::Warning,
            "Dolby Vision demandé mais aucun RPU dans la sortie : seule la couche HDR10 subsiste".into(),
        )
    };
    Some(check(
        "dolby_vision",
        status,
        "RPU présent".into(),
        if v.has_dovi { "RPU présent" } else { "absent" }.into(),
        message,
    ))
}

// Débit vidéo « plausible » : bits par pixel et par image attendus à CRF 19, divisés par deux tous
// les 6 points de CRF (règle usuelle des encodeurs HEVC). Heuristique volontairement LARGE : le
// débit réel dépend énormément du contenu (grain, animation…) ; on ne veut détecter que l'aberrant
// (vidéo quasi vide, ou débit sans rapport avec le CRF).
const BPP_AT_CRF19: f64 = 0.10;
const BITRATE_LOW_FACTOR: f64 = 1.0 / 8.0;
const BITRATE_HIGH_FACTOR: f64 = 6.0;

fn fmt_mbps(bps: f64) -> String {
    format!("{:.1} Mb/s", bps / 1e6)
}

fn video_bitrate_check(job: &EncodeJob, p: &ProbeData, v: &VideoProbe) -> Option<VerifyCheck> {
    if is_copy(job) || v.width == 0 || v.height == 0 {
        return None;
    }
    let fps = v.fps.or(Some(job.fps)).filter(|f| f.is_finite() && *f > 0.0)?;
    // Débit du flux ; à défaut, débit global moins celui des pistes audio connues (estimation).
    let (bps, estimated) = match v.bit_rate {
        Some(b) => (b as f64, false),
        None => {
            let audio: u64 = p.audio_streams.iter().filter_map(|a| a.bit_rate).sum();
            let total = p.format_bit_rate?;
            (total.saturating_sub(audio) as f64, true)
        }
    };
    let nominal = BPP_AT_CRF19
        * 2f64.powf((19.0 - job.crf as f64) / 6.0)
        * (v.width as f64 * v.height as f64 * fps);
    let (low, high) = (nominal * BITRATE_LOW_FACTOR, nominal * BITRATE_HIGH_FACTOR);
    let expected = format!("{} – {} (CRF {})", fmt_mbps(low), fmt_mbps(high), job.crf);
    let actual = format!("{}{}", fmt_mbps(bps), if estimated { " (estimé)" } else { "" });
    let (status, message) = if bps < low {
        (VerifyStatus::Warning, format!("Débit vidéo très bas pour le CRF {} : {actual}", job.crf))
    } else if bps > high {
        (VerifyStatus::Warning, format!("Débit vidéo très haut pour le CRF {} : {actual}", job.crf))
    } else {
        (VerifyStatus::Ok, format!("Débit vidéo {actual}, cohérent avec le CRF {}", job.crf))
    };
    Some(check("video_bitrate", status, expected, actual, message))
}

// ─── Critères pistes : langues, ordre, drapeaux, titres ─────────────────────

fn join_or_none(v: &[String]) -> String {
    if v.is_empty() { "aucune".into() } else { v.join(", ") }
}

/// Langues (multi-ensemble) puis ordre. Langue manquante → `Failed` ; langue en trop ou même
/// langues dans un autre ordre → `Warning`. Rien d'attendu ni de constaté → pas de critère.
fn languages_check(id: &str, label: &str, expected: &[String], actual: &[String]) -> Option<VerifyCheck> {
    if expected.is_empty() && actual.is_empty() {
        return None;
    }
    let mut rest: Vec<&String> = actual.iter().collect();
    let mut missing: Vec<String> = Vec::new();
    for e in expected {
        match rest.iter().position(|a| *a == e) {
            Some(p) => {
                rest.remove(p);
            }
            None => missing.push(e.clone()),
        }
    }
    let extra: Vec<String> = rest.into_iter().cloned().collect();
    let (status, message) = if !missing.is_empty() {
        (VerifyStatus::Failed, format!("{label} : langue(s) manquante(s) ({})", missing.join(", ")))
    } else if !extra.is_empty() {
        (VerifyStatus::Warning, format!("{label} : langue(s) en trop ({})", extra.join(", ")))
    } else if expected != actual {
        (
            VerifyStatus::Warning,
            format!("{label} : ordre différent (attendu {}, constaté {})", expected.join(", "), actual.join(", ")),
        )
    } else {
        (VerifyStatus::Ok, format!("{label} : langues et ordre conformes ({})", expected.join(", ")))
    };
    Some(check(id, status, join_or_none(expected), join_or_none(actual), message))
}

fn out_lang(t: &TrackProbe) -> String {
    normalize_lang(&t.language)
}

/// Drapeaux « par défaut » / « forcé » demandés par le job (règles auto + corrections manuelles).
/// `strict_default` : faux → un écart sur « par défaut » n'est qu'un avertissement (MP4).
/// Pas de critère si le job n'impose rien, ou si le nombre de pistes diffère (rangs non alignés :
/// le critère « nombre de pistes » le signale déjà).
fn flags_check(
    id: &str,
    label: &str,
    planned: &[PlannedTrack],
    actual: &[TrackProbe],
    strict_default: bool,
) -> Option<VerifyCheck> {
    if planned.len() != actual.len()
        || !planned.iter().any(|p| p.default.is_some() || p.forced.is_some() || !p.attrs.is_empty())
    {
        return None;
    }
    let name = |i: usize| format!("n°{} ({})", i + 1, planned[i].lang);
    let yn = |b: bool| if b { "oui" } else { "non" };
    let (mut default_bad, mut forced_bad) = (Vec::new(), Vec::new());
    for (i, (p, a)) in planned.iter().zip(actual).enumerate() {
        if let Some(d) = p.default.filter(|d| *d != a.default) {
            default_bad.push(format!("{} « par défaut » : {} attendu, {} constaté", name(i), yn(d), yn(a.default)));
        }
        if let Some(f) = p.forced.filter(|f| *f != a.forced) {
            forced_bad.push(format!("{} « forcé » : {} attendu, {} constaté", name(i), yn(f), yn(a.forced)));
        }
    }
    // Attributs (SDH, audiodescription…) : le MP4 ne les porte pas toujours → simple avertissement.
    let mut attr_bad = Vec::new();
    for (i, (p, a)) in planned.iter().zip(actual).enumerate() {
        for (n, on) in p.attrs.iter().filter(|(n, on)| attr_actual(a, n) != *on) {
            attr_bad.push(format!("{} « {} » : {} attendu, {} constaté", name(i), attr_label(n), yn(*on), yn(attr_actual(a, n))));
        }
    }
    let list = |flags: Vec<String>| if flags.is_empty() { "aucune".to_string() } else { flags.join(", ") };
    let which = |pred: &dyn Fn(usize) -> bool, langs: &dyn Fn(usize) -> String| {
        list((0..planned.len()).filter(|i| pred(*i)).map(|i| format!("n°{} ({})", i + 1, langs(i))).collect())
    };
    let mut expected = Vec::new();
    let mut observed = Vec::new();
    if planned.iter().any(|p| p.default.is_some()) {
        expected.push(format!("défaut : {}", which(&|i| planned[i].default == Some(true), &|i| planned[i].lang.clone())));
        observed.push(format!("défaut : {}", which(&|i| actual[i].default, &|i| out_lang(&actual[i]))));
    }
    if planned.iter().any(|p| p.forced.is_some()) {
        expected.push(format!("forcé : {}", which(&|i| planned[i].forced == Some(true), &|i| planned[i].lang.clone())));
        observed.push(format!("forcé : {}", which(&|i| actual[i].forced, &|i| out_lang(&actual[i]))));
    }
    for n in ATTR_DISPOSITIONS {
        if planned.iter().any(|p| p.attrs.iter().any(|(a, _)| *a == n)) {
            let on = |p: &PlannedTrack| p.attrs.iter().any(|(a, v)| *a == n && *v);
            expected.push(format!("{} : {}", attr_label(n), which(&|i| on(&planned[i]), &|i| planned[i].lang.clone())));
            observed.push(format!("{} : {}", attr_label(n), which(&|i| attr_actual(&actual[i], n), &|i| out_lang(&actual[i]))));
        }
    }
    let bad: Vec<String> = default_bad.iter().chain(&forced_bad).chain(&attr_bad).cloned().collect();
    let (status, message) = if bad.is_empty() {
        (VerifyStatus::Ok, format!("{label} : drapeaux conformes à la demande"))
    } else {
        let status = if !default_bad.is_empty() && strict_default { VerifyStatus::Failed } else { VerifyStatus::Warning };
        (status, format!("{label} : {}", bad.join(" ; ")))
    };
    Some(check(id, status, expected.join(" · "), observed.join(" · "), message))
}

/// Titres de pistes audio imposés (mode « effacer » / « normaliser » ou correction manuelle).
/// Un titre conservé tel quel n'est pas contrôlé (la source n'est pas connue du job).
///
/// MP4 : le titre d'une piste n'y est pas relu par ffprobe (le muxer l'écrit hors du tag `title`,
/// vérifié sur FFmpeg 6.1) ; seuls les titres EFFACÉS y sont donc contrôlables.
fn track_titles_check(job: &EncodeJob, planned: &[PlannedTrack], actual: &[TrackProbe]) -> Option<VerifyCheck> {
    let mp4 = job.container == "mp4";
    fn imposed_title(p: &PlannedTrack, mp4: bool) -> Option<&str> {
        p.title.as_deref().filter(|t| !mp4 || t.trim().is_empty())
    }
    let imposed = |p: &PlannedTrack| imposed_title(p, mp4).is_some();
    if planned.len() != actual.len() || !planned.iter().any(imposed) {
        return None;
    }
    let shown = |s: &str| if s.is_empty() { "(aucun)".to_string() } else { format!("« {s} »") };
    let bad: Vec<String> = planned
        .iter()
        .zip(actual)
        .enumerate()
        .filter_map(|(i, (p, a))| {
            let (exp, act) = (imposed_title(p, mp4)?.trim(), a.title.trim());
            (exp != act).then(|| format!("n°{} : {} attendu, {} constaté", i + 1, shown(exp), shown(act)))
        })
        .collect();
    let imposed_count = planned.iter().filter(|p| imposed(p)).count();
    let (status, message) = if bad.is_empty() {
        (VerifyStatus::Ok, format!("Titres audio conformes (mode « {} »)", job.track_title_mode))
    } else {
        (VerifyStatus::Warning, format!("Titres audio non appliqués (mode « {} ») — {}", job.track_title_mode, bad.join(" ; ")))
    };
    Some(check(
        "track_titles",
        status,
        format!("{imposed_count} titre(s) imposé(s)"),
        format!("{} écart(s)", bad.len()),
        message,
    ))
}

/// Titre global : effacé, remplacé par le nom nettoyé, ou limité au titre de la source.
fn title_check(job: &EncodeJob, plan: &OutputPlan, actual: &Option<String>) -> Option<VerifyCheck> {
    let exp = plan.title.as_deref()?.trim();
    let act = actual.as_deref().unwrap_or("").trim();
    let shown = |s: &str| if s.is_empty() { "aucun".to_string() } else { format!("« {s} »") };
    let (status, message) = if exp == act {
        (VerifyStatus::Ok, format!("Titre du fichier conforme : {}", shown(exp)))
    } else {
        (
            VerifyStatus::Warning,
            format!(
                "Titre du fichier : {} attendu, {} constaté (titre « {} », tags « {} »)",
                shown(exp), shown(act), job.title_mode, job.metadata_mode
            ),
        )
    };
    Some(check("title", status, shown(exp), shown(act), message))
}

/// Chapitres : « supprimer » doit donner 0 ; une liste éditée à la main doit donner exactement son
/// nombre de chapitres ; « garder » ne peut pas échouer (le nombre de chapitres de la source n'est
/// pas connu du job) mais le nombre conservé est affiché.
fn chapters_check(job: &EncodeJob, actual: u32) -> VerifyCheck {
    if let Some(custom) = crate::services::media::active_custom_chapters(&job.chapters_mode, &job.custom_chapters) {
        let expected = custom.len() as u32;
        let (status, message) = if actual == expected {
            (VerifyStatus::Ok, format!("{actual} chapitre(s), comme édité(s)"))
        } else {
            (VerifyStatus::Warning, format!("{actual} chapitre(s) présent(s) au lieu des {expected} édité(s)"))
        };
        return check("chapters", status, expected.to_string(), actual.to_string(), message);
    }
    if crate::services::media::chapters_map_arg(&job.chapters_mode, &job.custom_chapters, 0) == "-1" {
        let (status, message) = if actual == 0 {
            (VerifyStatus::Ok, "Aucun chapitre, comme demandé".to_string())
        } else {
            (VerifyStatus::Warning, format!("{actual} chapitre(s) présent(s) alors que leur suppression était demandée"))
        };
        check("chapters", status, "aucun".into(), actual.to_string(), message)
    } else {
        let message = if actual > 0 {
            format!("{actual} chapitre(s) conservé(s)")
        } else {
            "Aucun chapitre dans le fichier (la source n'en avait peut-être pas)".to_string()
        };
        check("chapters", VerifyStatus::Ok, "conservés".into(), actual.to_string(), message)
    }
}

// ─── Synchronisation audio / vidéo ──────────────────────────────────────────

/// Décalage de départ audio/vidéo (ms) au-delà duquel on avertit. Ordre de grandeur : la
/// désynchronisation devient perceptible vers +45 ms (son en avance) / −125 ms (son en retard)
/// (ITU-R BT.1359) ; 100 ms laisse la marge d'arrondi des paquets AAC / Opus.
const SYNC_OFFSET_WARN_MS: f64 = 100.0;
/// Au-delà, la lecture est franchement désynchronisée : `Failed`.
const SYNC_OFFSET_FAIL_MS: f64 = 500.0;
/// Écart de durée piste audio ↔ vidéo : avertissement au-delà de la plus LARGE de ces deux valeurs…
const SYNC_DURATION_WARN: (f64, f64) = (1.0, 0.5); // (secondes, % de la durée vidéo)
/// … et échec au-delà de celles-ci (piste tronquée, ou très en retard / en avance).
const SYNC_DURATION_FAIL: (f64, f64) = (5.0, 2.0);

fn sync_tol(limits: (f64, f64), reference: f64) -> f64 {
    limits.0.max(reference * limits.1 / 100.0)
}

/// Compare chaque piste audio à la vidéo : décalage de `start_time` et écart de durée.
///
/// - Seules les pistes audio sont comparées : les sous-titres sont épars, leur durée n'a pas de sens.
/// - Référence de durée : durée du flux vidéo, à défaut celle du conteneur.
/// - Une valeur absente (`N/A`) n'est pas comparée ; aucune valeur mesurable → pas de critère.
/// - Une piste audio légitimement plus courte (commentaire qui s'arrête avant le générique)
///   donne un avertissement, jamais un échec tant que l'écart reste sous `SYNC_DURATION_FAIL`.
#[cfg(test)]
fn av_sync_check(p: &ProbeData) -> Option<VerifyCheck> {
    av_sync_check_with_delays(p, &[])
}

/// Comme `av_sync_check`, mais tient compte des décalages voulus par l'utilisateur
/// (`delays_ms[i]` = décalage de la i-ème piste audio de sortie, 0 si absent) : un son calé à
/// +600 ms doit démarrer 600 ms après la vidéo, ce n'est pas une anomalie.
fn av_sync_check_with_delays(p: &ProbeData, delays_ms: &[i64]) -> Option<VerifyCheck> {
    let v = p.video_stream.as_ref()?;
    if p.audio_streams.is_empty() {
        return None;
    }
    let reference = v.duration_secs.or(p.duration_secs).filter(|d| *d > 0.0);
    let (dur_warn, dur_fail) = match reference {
        Some(r) => (sync_tol(SYNC_DURATION_WARN, r), sync_tol(SYNC_DURATION_FAIL, r)),
        None => (SYNC_DURATION_WARN.0, SYNC_DURATION_FAIL.0),
    };

    let mut worst = VerifyStatus::Ok;
    let mut problems: Vec<String> = Vec::new();
    let mut max_offset_ms: Option<f64> = None;
    let mut max_dur_gap: Option<f64> = None;
    let mut measured = false;

    for (i, a) in p.audio_streams.iter().enumerate() {
        let label = if a.language.is_empty() {
            format!("Audio n°{}", i + 1)
        } else {
            format!("Audio n°{} ({})", i + 1, a.language)
        };

        let wanted_ms = delays_ms.get(i).copied().unwrap_or(0) as f64;

        if let (Some(av), Some(vs)) = (a.start_secs, v.start_secs) {
            measured = true;
            // Écart restant une fois le décalage voulu retiré.
            let off_ms = (av - vs) * 1000.0 - wanted_ms;
            if max_offset_ms.map_or(true, |m| off_ms.abs() > m.abs()) {
                max_offset_ms = Some(off_ms);
            }
            let st = if off_ms.abs() > SYNC_OFFSET_FAIL_MS {
                VerifyStatus::Failed
            } else if off_ms.abs() > SYNC_OFFSET_WARN_MS {
                VerifyStatus::Warning
            } else {
                VerifyStatus::Ok
            };
            if st != VerifyStatus::Ok {
                problems.push(format!(
                    "{label} : départ {:+.0} ms par rapport à la vidéo ({})",
                    off_ms,
                    if off_ms > 0.0 { "son en retard" } else { "son en avance" }
                ));
            }
            worst = worst.max(st);
        }

        if let (Some(ad), Some(r)) = (a.duration_secs, reference) {
            measured = true;
            let mut gap = ad - r;
            // Selon le muxeur, la durée d'un flux décalé inclut ou non le décalage : on retient
            // l'interprétation la plus proche de la vidéo.
            if wanted_ms != 0.0 && (gap - wanted_ms / 1000.0).abs() < gap.abs() {
                gap -= wanted_ms / 1000.0;
            }
            if max_dur_gap.map_or(true, |m| gap.abs() > m.abs()) {
                max_dur_gap = Some(gap);
            }
            let st = if gap.abs() > dur_fail {
                VerifyStatus::Failed
            } else if gap.abs() > dur_warn {
                VerifyStatus::Warning
            } else {
                VerifyStatus::Ok
            };
            if st != VerifyStatus::Ok {
                problems.push(format!(
                    "{label} : {} de {:.1} s que la vidéo",
                    if gap < 0.0 { "plus courte" } else { "plus longue" },
                    gap.abs()
                ));
            }
            worst = worst.max(st);
        }
    }
    if !measured {
        return None;
    }

    let expected = format!("départ ≤ {:.0} ms, durée ± {}", SYNC_OFFSET_WARN_MS, fmt_secs(dur_warn));
    let actual = format!(
        "départ {}, durée {}",
        max_offset_ms.map_or("—".to_string(), |m| format!("{m:+.0} ms")),
        max_dur_gap.map_or("—".to_string(), |g| format!("{g:+.1} s")),
    );
    let message = if problems.is_empty() {
        format!(
            "Départ et durée de {} piste(s) audio alignés sur la vidéo",
            p.audio_streams.len()
        )
    } else {
        problems.join(" ; ")
    };
    Some(check("av_sync", worst, expected, actual, message))
}

/// Réglage d'un critère de vérification par l'utilisateur.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CheckOverride {
    /// Critère ignoré : retiré du rapport.
    Off,
    /// Une anomalie ne dépasse jamais l'avertissement.
    Warning,
    /// Une anomalie compte comme un échec.
    Failed,
}

impl CheckOverride {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "off" => Some(Self::Off),
            "warning" => Some(Self::Warning),
            "failed" => Some(Self::Failed),
            _ => None,
        }
    }
}

/// Applique les réglages par critère à un rapport et recalcule le statut global. Pur.
///
/// - `off` : le critère disparaît du rapport (même s'il était en échec).
/// - `warning` : une anomalie (avertissement ou échec) est ramenée à l'avertissement.
/// - `failed` : une anomalie (avertissement ou échec) est élevée à l'échec.
/// Un critère `Ok` reste `Ok` dans tous les cas. Valeurs inconnues et ids absents : ignorés.
/// Appelé après l'ajout des critères volume audio et qualité, donc avant l'action sur la source.
pub fn apply_overrides(report: &mut VerifyReport, overrides: &std::collections::HashMap<String, String>) {
    if overrides.is_empty() {
        return;
    }
    let mut kept = Vec::with_capacity(report.checks.len());
    for mut c in report.checks.drain(..) {
        match overrides.get(c.id.as_str()).and_then(|v| CheckOverride::parse(v)) {
            Some(CheckOverride::Off) => continue,
            Some(CheckOverride::Warning) if c.status != VerifyStatus::Ok => c.status = VerifyStatus::Warning,
            Some(CheckOverride::Failed) if c.status != VerifyStatus::Ok => c.status = VerifyStatus::Failed,
            _ => {}
        }
        kept.push(c);
    }
    report.checks = kept;
    report.status = report.checks.iter().map(|c| c.status).max().unwrap_or(VerifyStatus::Ok);
}

/// Ajoute des critères calculés HORS de ffprobe (volume, qualité…) à un rapport existant et
/// recalcule le statut global (le pire l'emporte). Pur.
pub fn append_checks(report: &mut VerifyReport, extra: impl IntoIterator<Item = VerifyCheck>) {
    report.checks.extend(extra);
    report.status = report.checks.iter().map(|c| c.status).max().unwrap_or(VerifyStatus::Ok);
}

/// Évalue le résultat d'un `probe_file` par rapport au job. Pur : pas d'E/S.
pub fn evaluate(job: &EncodeJob, probe: Result<ProbeData, String>) -> VerifyReport {
    let mut checks = Vec::new();
    match probe {
        Err(msg) => checks.push(check(
            "probe",
            VerifyStatus::Failed,
            "lecture sans erreur".into(),
            "erreur".into(),
            format!("ffprobe ne lit pas le fichier : {msg}"),
        )),
        Ok(p) => {
            if p.stderr.is_empty() {
                checks.push(check(
                    "probe",
                    VerifyStatus::Ok,
                    "lecture sans erreur".into(),
                    "aucune erreur".into(),
                    "ffprobe lit le fichier sans erreur".into(),
                ));
            } else {
                let first = p.stderr.lines().next().unwrap_or("").to_string();
                checks.push(check(
                    "probe",
                    VerifyStatus::Warning,
                    "lecture sans erreur".into(),
                    "avertissements".into(),
                    format!("ffprobe lit le fichier mais signale : {first}"),
                ));
            }
            let exp = expected_tracks(job);
            // Décalages audio voulus : lus dans la vraie commande FFmpeg (même ordre que les pistes).
            let plan = output_plan(job);
            let audio_delays: Vec<i64> = plan.audio.iter().map(|t| t.delay_ms).collect();
            let extra_secs = audio_delays.iter().copied().max().unwrap_or(0).max(0) as f64 / 1000.0;
            checks.push(duration_check_with_offset(job, p.duration_secs, extra_secs));
            checks.push(tracks_check("video_tracks", "Vidéo", exp.video, p.video));
            checks.push(tracks_check("audio_tracks", "Audio", exp.audio, p.audio));
            checks.push(tracks_check("subtitle_tracks", "Sous-titres", exp.subtitle, p.subtitle));

            // Vidéo : codec / profil, espace pixel, résolution, fps, HDR, débit.
            if let Some(v) = &p.video_stream {
                checks.extend(video_codec_check(job, v));
                checks.extend(video_pixfmt_check(job, v));
                checks.push(video_resolution_check(job, v));
                checks.push(video_fps_check(job, v));
                checks.extend(hdr_check(job, v));
                checks.extend(dolby_vision_check(job, v));
                checks.extend(video_bitrate_check(job, &p, v));
            }
            checks.extend(av_sync_check_with_delays(&p, &audio_delays));

            // Pistes et métadonnées : ce que le job a demandé, relu dans le fichier produit.
            let langs = |t: &[PlannedTrack]| t.iter().map(|x| x.lang.clone()).collect::<Vec<_>>();
            let out_langs = |t: &[TrackProbe]| t.iter().map(out_lang).collect::<Vec<_>>();
            let strict_default = job.container != "mp4";
            checks.extend(languages_check("audio_languages", "Audio", &langs(&plan.audio), &out_langs(&p.audio_streams)));
            checks.extend(languages_check("sub_languages", "Sous-titres", &langs(&plan.subs), &out_langs(&p.subtitle_streams)));
            checks.extend(flags_check("audio_default", "Audio", &plan.audio, &p.audio_streams, strict_default));
            checks.extend(flags_check("sub_default", "Sous-titres", &plan.subs, &p.subtitle_streams, strict_default));
            checks.extend(track_titles_check(job, &plan.audio, &p.audio_streams));
            checks.extend(title_check(job, &plan, &p.format_title));
            checks.push(chapters_check(job, p.chapters));
        }
    }
    let status = checks.iter().map(|c| c.status).max().unwrap_or(VerifyStatus::Ok);
    VerifyReport { status, checks }
}

/// Vérifie `job.output_path` avec l'exécutable ffprobe donné (`utils::ffprobe_path()`).
/// Bloquant : appeler via `spawn_blocking`.
pub fn verify_output(job: &EncodeJob, ffprobe: &Path) -> VerifyReport {
    evaluate(job, probe_file(ffprobe, Path::new(&job.output_path)))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// La fixture partagée du contrat : 1 vidéo, 2 audio (jpn, fre), 2 sous-titres internes
    /// (fre, eng) + 2 externes = 4 sous-titres. Durée source 7200.5 s, tolérance 5 s / 0.5 %.
    fn job() -> EncodeJob {
        serde_json::from_str(include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../shared/encode_job_contract.json"
        )))
        .expect("fixture EncodeJob")
    }

    fn track(lang: &str, title: &str, default: bool) -> TrackProbe {
        TrackProbe { language: lang.into(), title: title.into(), default, forced: false, bit_rate: None, ..Default::default() }
    }

    /// Le fichier PARFAIT que produit la fixture : HEVC Main 10 4K HDR10, audio jpn (2.0) puis
    /// fre (5.1, par défaut) aux titres normalisés, sous-titres fre (par défaut), eng, puis les
    /// externes eng et ger, aucun chapitre, titre « Film (2020) ».
    fn good() -> ProbeData {
        ProbeData {
            duration_secs: Some(7200.5),
            video: 1,
            audio: 2,
            subtitle: 4,
            stderr: String::new(),
            video_stream: Some(VideoProbe {
                codec_name: "hevc".into(),
                profile: "Main 10".into(),
                pix_fmt: "yuv420p10le".into(),
                width: 3840,
                height: 2160,
                fps: Some(24000.0 / 1001.0),
                color_primaries: "bt2020".into(),
                color_transfer: "smpte2084".into(),
                color_space: "bt2020nc".into(),
                bit_rate: Some(22_000_000),
                has_dovi: false,
                ..Default::default()
            }),
            audio_streams: vec![track("jpn", "Japonais 2.0", false), track("fre", "Français 5.1", true)],
            subtitle_streams: vec![
                track("fre", "Forced", true),
                track("eng", "", false),
                track("eng", "English", false),
                track("ger", "", false),
            ],
            chapters: 0,
            format_title: Some("Film (2020)".into()),
            format_bit_rate: Some(22_400_000),
        }
    }

    /// `good()` après modification d'un seul flux vidéo.
    fn with_video(f: impl FnOnce(&mut VideoProbe)) -> ProbeData {
        let mut p = good();
        f(p.video_stream.as_mut().unwrap());
        p
    }

    fn report_of(j: &EncodeJob, p: ProbeData, id: &str) -> VerifyCheck {
        evaluate(j, Ok(p)).checks.into_iter().find(|c| c.id == id).unwrap_or_else(|| panic!("critère {id} absent"))
    }

    fn status_of(r: &VerifyReport, id: &str) -> VerifyStatus {
        r.checks.iter().find(|c| c.id == id).unwrap_or_else(|| panic!("critère {id}")).status
    }

    #[test]
    fn overrides_off_removes_check_and_recomputes_status() {
        let mut r = VerifyReport {
            status: VerifyStatus::Failed,
            checks: vec![
                check("duration", VerifyStatus::Failed, "a".into(), "b".into(), "x".into()),
                check("probe", VerifyStatus::Ok, "".into(), "".into(), "ok".into()),
            ],
        };
        let o = std::collections::HashMap::from([("duration".to_string(), "off".to_string())]);
        apply_overrides(&mut r, &o);
        assert_eq!(r.checks.len(), 1);
        assert_eq!(r.status, VerifyStatus::Ok);
    }

    #[test]
    fn overrides_cap_and_raise_severity_but_never_touch_ok_checks() {
        let mk = || VerifyReport {
            status: VerifyStatus::Failed,
            checks: vec![
                check("duration", VerifyStatus::Failed, "".into(), "".into(), "".into()),
                check("video_bitrate", VerifyStatus::Warning, "".into(), "".into(), "".into()),
                check("chapters", VerifyStatus::Ok, "".into(), "".into(), "".into()),
            ],
        };
        let mut r = mk();
        let o = std::collections::HashMap::from([
            ("duration".to_string(), "warning".to_string()),
            ("video_bitrate".to_string(), "failed".to_string()),
            ("chapters".to_string(), "failed".to_string()),
        ]);
        apply_overrides(&mut r, &o);
        let st = |id: &str| r.checks.iter().find(|c| c.id == id).unwrap().status;
        assert_eq!(st("duration"), VerifyStatus::Warning);
        assert_eq!(st("video_bitrate"), VerifyStatus::Failed);
        assert_eq!(st("chapters"), VerifyStatus::Ok);
        assert_eq!(r.status, VerifyStatus::Failed);

        // Plus aucun échec une fois la durée ramenée et le débit ignoré : avertissement seulement.
        let mut r2 = mk();
        let o2 = std::collections::HashMap::from([
            ("duration".to_string(), "warning".to_string()),
            ("video_bitrate".to_string(), "off".to_string()),
        ]);
        apply_overrides(&mut r2, &o2);
        assert_eq!(r2.status, VerifyStatus::Warning);
    }

    #[test]
    fn overrides_ignore_unknown_values_and_ids() {
        let mut r = VerifyReport {
            status: VerifyStatus::Failed,
            checks: vec![check("duration", VerifyStatus::Failed, "".into(), "".into(), "".into())],
        };
        let o = std::collections::HashMap::from([
            ("duration".to_string(), "banana".to_string()),
            ("nope".to_string(), "off".to_string()),
        ]);
        apply_overrides(&mut r, &o);
        assert_eq!(r.status, VerifyStatus::Failed);
        assert_eq!(r.checks.len(), 1);
    }

    #[test]
    fn expected_tracks_from_fixture() {
        assert_eq!(expected_tracks(&job()), ExpectedTracks { video: 1, audio: 2, subtitle: 4 });
    }

    #[test]
    fn expected_tracks_filters_unselected_languages() {
        let mut j = job();
        j.audio_langs = vec!["fre".into()];
        j.sub_langs = vec![];
        j.external_subs.clear();
        assert_eq!(expected_tracks(&j), ExpectedTracks { video: 1, audio: 1, subtitle: 0 });
    }

    #[test]
    fn expected_tracks_audio_falls_back_to_all_when_none_match() {
        // Même repli que build_ffmpeg_args (`-map 0:a`) : aucune langue ne correspond → tout est gardé.
        let mut j = job();
        j.audio_langs = vec!["ita".into()];
        assert_eq!(expected_tracks(&j).audio, 2);
    }

    #[test]
    fn expected_tracks_respects_manual_audio_choice() {
        // Pistes décochées à la main : seules les pistes cochées sont attendues,
        // et décocher tout donne 0 audio (pas de repli « toutes les pistes »).
        let mut j = job();
        let audio_idx: Vec<u32> =
            j.streams.iter().filter(|s| s.codec_type == "audio").map(|s| s.index).collect();
        for (n, idx) in audio_idx.iter().enumerate() {
            let e = j.track_edits.entry(idx.to_string()).or_default();
            e.included = Some(n == 0);
        }
        assert_eq!(expected_tracks(&j).audio, 1);
        for idx in &audio_idx {
            j.track_edits.entry(idx.to_string()).or_default().included = Some(false);
        }
        assert_eq!(expected_tracks(&j).audio, 0);
    }

    #[test]
    fn expected_tracks_subtitles_have_no_fallback() {
        let mut j = job();
        j.sub_langs = vec!["ita".into()];
        assert_eq!(expected_tracks(&j).subtitle, 2); // seulement les 2 externes
    }

    #[test]
    fn expected_tracks_uses_overrides() {
        let mut j = job();
        j.audio_langs = vec!["eng".into()];
        j.audio_overrides.insert("1".into(), "eng".into());
        assert_eq!(expected_tracks(&j).audio, 1);
    }

    #[test]
    fn expected_tracks_video_is_single_stream() {
        let mut j = job();
        let mut extra = j.streams[0].clone();
        extra.index = 9;
        j.streams.push(extra);
        assert_eq!(expected_tracks(&j).video, 1);
        j.streams.retain(|s| s.codec_type != "video");
        assert_eq!(expected_tracks(&j).video, 0);
    }

    #[test]
    fn perfect_file_is_ok() {
        let r = evaluate(&job(), Ok(good()));
        let bad: Vec<_> = r.checks.iter().filter(|c| c.status != VerifyStatus::Ok).collect();
        assert!(bad.is_empty(), "critères non OK sur le fichier parfait : {bad:#?}");
        assert_eq!(r.status, VerifyStatus::Ok);
        let ids: Vec<&str> = r.checks.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(
            ids,
            [
                "probe", "duration", "video_tracks", "audio_tracks", "subtitle_tracks", "video_codec",
                "video_pixfmt", "video_resolution", "video_fps", "hdr", "video_bitrate", "audio_languages",
                "sub_languages", "audio_default", "sub_default", "track_titles", "title", "chapters",
            ]
        );
    }

    #[test]
    fn duration_within_tolerance_uses_the_widest_of_secs_and_pct() {
        let mut j = job(); // 5 s ou 0.5 % de 7200.5 = 36.0 s → tolérance effective 36.0 s
        let mut p = good();
        p.duration_secs = Some(7200.5 - 30.0);
        assert_eq!(status_of(&evaluate(&j, Ok(p.clone())), "duration"), VerifyStatus::Ok);
        p.duration_secs = Some(7200.5 - 40.0);
        assert_eq!(status_of(&evaluate(&j, Ok(p.clone())), "duration"), VerifyStatus::Failed);
        // pct à 0 → seule la tolérance en secondes compte
        j.verify_duration_tol_pct = 0.0;
        p.duration_secs = Some(7200.5 + 4.0);
        assert_eq!(status_of(&evaluate(&j, Ok(p.clone())), "duration"), VerifyStatus::Ok);
        p.duration_secs = Some(7200.5 + 6.0);
        assert_eq!(status_of(&evaluate(&j, Ok(p)), "duration"), VerifyStatus::Failed);
    }

    #[test]
    fn truncated_output_fails_overall() {
        let mut p = good();
        p.duration_secs = Some(3000.0);
        let r = evaluate(&job(), Ok(p));
        assert_eq!(r.status, VerifyStatus::Failed);
        assert!(r.checks.iter().find(|c| c.id == "duration").unwrap().message.contains("plus court"));
    }

    #[test]
    fn missing_duration_fails_and_unknown_source_duration_warns() {
        let mut p = good();
        p.duration_secs = None;
        assert_eq!(status_of(&evaluate(&job(), Ok(p)), "duration"), VerifyStatus::Failed);
        let mut j = job();
        j.duration_secs = 0.0;
        assert_eq!(status_of(&evaluate(&j, Ok(good())), "duration"), VerifyStatus::Warning);
    }

    #[test]
    fn missing_track_fails_extra_track_warns() {
        let mut p = good();
        p.audio = 1;
        let r = evaluate(&job(), Ok(p));
        assert_eq!(status_of(&r, "audio_tracks"), VerifyStatus::Failed);
        assert_eq!(r.status, VerifyStatus::Failed);

        let mut p = good();
        p.subtitle = 5;
        let r = evaluate(&job(), Ok(p));
        assert_eq!(status_of(&r, "subtitle_tracks"), VerifyStatus::Warning);
        assert_eq!(r.status, VerifyStatus::Warning);
    }

    #[test]
    fn probe_error_fails_with_single_check() {
        let r = evaluate(&job(), Err("moov atom not found".into()));
        assert_eq!(r.status, VerifyStatus::Failed);
        assert_eq!(r.checks.len(), 1);
        assert_eq!(r.checks[0].id, "probe");
        assert!(r.checks[0].message.contains("moov atom"));
    }

    #[test]
    fn probe_stderr_on_success_is_a_warning() {
        let mut p = good();
        p.stderr = "[matroska] Cues missing\nsecond line".into();
        let r = evaluate(&job(), Ok(p));
        assert_eq!(status_of(&r, "probe"), VerifyStatus::Warning);
        assert_eq!(r.status, VerifyStatus::Warning);
        assert!(!r.checks[0].message.contains("second line"));
    }

    #[test]
    fn insane_tolerances_fall_back_to_defaults() {
        let mut j = job();
        j.verify_duration_tol_secs = f64::NAN;
        j.verify_duration_tol_pct = -3.0;
        let mut p = good();
        p.duration_secs = Some(7200.5 + 1.0);
        assert_eq!(status_of(&evaluate(&j, Ok(p)), "duration"), VerifyStatus::Ok);
    }

    #[test]
    fn parse_probe_counts_streams_and_skips_attached_pics() {
        let json = br#"{
          "streams": [
            {"codec_type":"video","disposition":{"attached_pic":0}},
            {"codec_type":"video","disposition":{"attached_pic":1}},
            {"codec_type":"audio"},{"codec_type":"audio"},
            {"codec_type":"subtitle"},
            {"codec_type":"attachment"}
          ],
          "format": {"duration":"7200.480000"}
        }"#;
        let p = parse_probe(json, String::new()).unwrap();
        assert_eq!((p.video, p.audio, p.subtitle), (1, 2, 1));
        assert!((p.duration_secs.unwrap() - 7200.48).abs() < 1e-9);
    }

    #[test]
    fn parse_probe_rejects_garbage_and_empty_streams() {
        assert!(parse_probe(b"not json", String::new()).is_err());
        assert!(parse_probe(br#"{"streams":[],"format":{}}"#, String::new()).is_err());
        assert!(parse_probe(br#"{"format":{}}"#, String::new()).is_err());
    }

    #[test]
    fn missing_output_file_is_reported() {
        let e = probe_file(Path::new("ffprobe"), Path::new("/definitely/not/here.mkv")).unwrap_err();
        assert!(e.contains("introuvable"));
    }

    #[test]
    fn report_roundtrips_through_json_with_lowercase_status() {
        let r = evaluate(&job(), Ok(good()));
        let s = serde_json::to_string(&r).unwrap();
        assert!(s.contains(r#""status":"ok""#));
        assert_eq!(serde_json::from_str::<VerifyReport>(&s).unwrap(), r);
    }

    // ── Vidéo : codec, profil, espace pixel, résolution, fps ────────────────

    #[test]
    fn encode_mode_requires_hevc_main10() {
        let j = job();
        assert_eq!(report_of(&j, good(), "video_codec").status, VerifyStatus::Ok);

        // repli silencieux : le fichier est resté en H.264 (ou copié d'une source H.264)
        let c = report_of(&j, with_video(|v| { v.codec_name = "h264".into(); v.profile = "High".into(); }), "video_codec");
        assert_eq!(c.status, VerifyStatus::Failed);
        assert!(c.message.contains("repli") || c.message.contains("copie"));

        // HEVC mais 8 bits
        let c = report_of(&j, with_video(|v| v.profile = "Main".into()), "video_codec");
        assert_eq!(c.status, VerifyStatus::Failed);
        assert!(c.message.contains("Main 10"));

        // profil illisible : avertissement, pas un échec
        assert_eq!(report_of(&j, with_video(|v| v.profile.clear()), "video_codec").status, VerifyStatus::Warning);
        // « Main10 » sans espace (autres builds ffprobe)
        assert_eq!(report_of(&j, with_video(|v| v.profile = "Main10".into()), "video_codec").status, VerifyStatus::Ok);
    }

    // ── H.264 (`h264_nvenc`) ────────────────────────────────────────────────

    /// La fixture, mais en encodage H.264.
    fn h264_job() -> EncodeJob {
        let mut j = job();
        j.video_codec = "h264".into();
        j
    }

    /// `good()` tel que `h264_nvenc` le produit : H.264 High, 4:2:0 8 bits.
    fn with_h264(f: impl FnOnce(&mut VideoProbe)) -> ProbeData {
        with_video(|v| {
            v.codec_name = "h264".into();
            v.profile = "High".into();
            v.pix_fmt = "yuv420p".into();
            f(v);
        })
    }

    #[test]
    fn encode_mode_h264_requires_h264_high() {
        let j = h264_job();
        // cas nominal
        let c = report_of(&j, with_h264(|_| {}), "video_codec");
        assert_eq!(c.status, VerifyStatus::Ok);
        assert_eq!((c.expected.as_str(), c.actual.as_str()), ("h264 · High", "h264 · High"));
        // « high » en minuscules (autres builds ffprobe)
        assert_eq!(report_of(&j, with_h264(|v| v.profile = "high".into()), "video_codec").status, VerifyStatus::Ok);

        // le fichier est resté en HEVC : repli silencieux
        let c = report_of(&j, good(), "video_codec");
        assert_eq!(c.status, VerifyStatus::Failed);
        assert!(c.message.contains("H.264") && c.message.contains("repli"));

        // autres profils H.264 : échec (« High 10 » = 10 bits, impossible avec NVENC)
        for p in ["Main", "Baseline", "Constrained Baseline", "High 10"] {
            let c = report_of(&j, with_h264(|v| v.profile = p.into()), "video_codec");
            assert_eq!(c.status, VerifyStatus::Failed, "profil {p}");
            assert!(c.message.contains("High"), "{}", c.message);
        }
        // profil illisible : avertissement, pas un échec
        assert_eq!(report_of(&j, with_h264(|v| v.profile.clear()), "video_codec").status, VerifyStatus::Warning);
    }

    #[test]
    fn encode_mode_hevc_is_unchanged_by_the_h264_branch() {
        // `video_codec` vide ou inconnu : comportement historique (HEVC Main 10).
        for codec in ["hevc", "", "av1"] {
            let mut j = job();
            j.video_codec = codec.into();
            assert_eq!(report_of(&j, good(), "video_codec").status, VerifyStatus::Ok, "codec {codec:?}");
            assert_eq!(report_of(&j, with_h264(|_| {}), "video_codec").status, VerifyStatus::Failed, "codec {codec:?}");
        }
    }

    #[test]
    fn pixel_format_must_be_8_bit_420_when_encoding_h264() {
        let j = h264_job();
        let c = report_of(&j, with_h264(|_| {}), "video_pixfmt");
        assert_eq!(c.status, VerifyStatus::Ok);
        assert_eq!(c.expected, "yuv420p");
        // sortie 10 bits (p010le non appliqué) ou 4:4:4 : échec
        let c = report_of(&j, with_h264(|v| v.pix_fmt = "yuv420p10le".into()), "video_pixfmt");
        assert_eq!(c.status, VerifyStatus::Failed);
        assert!(c.message.contains("yuv420p"));
        assert_eq!(report_of(&j, with_h264(|v| v.pix_fmt = "yuv444p".into()), "video_pixfmt").status, VerifyStatus::Failed);
        assert_eq!(report_of(&j, with_h264(|v| v.pix_fmt.clear()), "video_pixfmt").status, VerifyStatus::Warning);
    }

    #[test]
    fn perfect_h264_file_has_the_same_checks_as_hevc_and_all_ok() {
        let r = evaluate(&h264_job(), Ok(with_h264(|_| {})));
        let bad: Vec<_> = r.checks.iter().filter(|c| c.status != VerifyStatus::Ok).collect();
        assert!(bad.is_empty(), "critères non OK sur le fichier H.264 parfait : {bad:#?}");
        let ids = |r: &VerifyReport| r.checks.iter().map(|c| c.id.clone()).collect::<Vec<_>>();
        assert_eq!(ids(&r), ids(&evaluate(&job(), Ok(good()))));
    }

    #[test]
    fn dolby_vision_is_not_applicable_when_encoding_h264() {
        // Source DV + preserve_dv, mais sortie H.264 : ni critère, ni échec, même sans RPU.
        let mut dv = h264_job();
        dv.hdr_tag = "DV HDR10".into();
        assert!(dv.preserve_dv);
        let r = evaluate(&dv, Ok(with_h264(|v| v.has_dovi = false)));
        assert!(!r.checks.iter().any(|c| c.id == "dolby_vision"));
        assert_eq!(r.status, VerifyStatus::Ok);
        // en HEVC, le même fichier sans RPU reste un avertissement (inchangé)
        dv.video_codec = "hevc".into();
        assert_eq!(report_of(&dv, good(), "dolby_vision").status, VerifyStatus::Warning);
        // en copie, `video_codec` est ignoré : le RPU de la source reste contrôlé
        dv.video_mode = "copy".into();
        dv.video_codec = "h264".into();
        assert_eq!(report_of(&dv, good(), "dolby_vision").status, VerifyStatus::Warning);
    }

    #[test]
    fn copy_mode_requires_the_source_codec() {
        let mut j = job();
        j.video_mode = "copy".into(); // source hevc
        assert_eq!(report_of(&j, good(), "video_codec").status, VerifyStatus::Ok);
        let c = report_of(&j, with_video(|v| v.codec_name = "h264".into()), "video_codec");
        assert_eq!(c.status, VerifyStatus::Failed);
        // pas de contrôle d'espace pixel ni de débit en copie
        let r = evaluate(&j, Ok(good()));
        assert!(!r.checks.iter().any(|c| c.id == "video_pixfmt" || c.id == "video_bitrate"));
    }

    #[test]
    fn pixel_format_must_be_10_bit_420_when_encoding() {
        let j = job();
        assert_eq!(report_of(&j, good(), "video_pixfmt").status, VerifyStatus::Ok);
        assert_eq!(report_of(&j, with_video(|v| v.pix_fmt = "yuv420p".into()), "video_pixfmt").status, VerifyStatus::Failed);
        assert_eq!(report_of(&j, with_video(|v| v.pix_fmt = "yuv444p10le".into()), "video_pixfmt").status, VerifyStatus::Failed);
        assert_eq!(report_of(&j, with_video(|v| v.pix_fmt.clear()), "video_pixfmt").status, VerifyStatus::Warning);
    }

    #[test]
    fn resolution_must_match_the_source() {
        let j = job();
        assert_eq!(report_of(&j, good(), "video_resolution").status, VerifyStatus::Ok);
        let c = report_of(&j, with_video(|v| { v.width = 1920; v.height = 1080; }), "video_resolution");
        assert_eq!(c.status, VerifyStatus::Failed);
        assert_eq!((c.expected.as_str(), c.actual.as_str()), ("3840×2160", "1920×1080"));

        let mut unknown = job();
        unknown.streams[0].width = None;
        assert_eq!(report_of(&unknown, good(), "video_resolution").status, VerifyStatus::Warning);
    }

    #[test]
    fn frame_rate_must_match_the_source_within_one_percent() {
        let j = job(); // 23.976
        assert_eq!(report_of(&j, good(), "video_fps").status, VerifyStatus::Ok);
        assert_eq!(report_of(&j, with_video(|v| v.fps = Some(24.0)), "video_fps").status, VerifyStatus::Ok);
        assert_eq!(report_of(&j, with_video(|v| v.fps = Some(25.0)), "video_fps").status, VerifyStatus::Failed);
        assert_eq!(report_of(&j, with_video(|v| v.fps = Some(47.952)), "video_fps").status, VerifyStatus::Failed);
        assert_eq!(report_of(&j, with_video(|v| v.fps = None), "video_fps").status, VerifyStatus::Warning);
        let mut unknown = job();
        unknown.fps = 0.0;
        assert_eq!(report_of(&unknown, good(), "video_fps").status, VerifyStatus::Warning);
    }

    // ── HDR / Dolby Vision ──────────────────────────────────────────────────

    #[test]
    fn hdr_metadata_must_be_preserved_when_the_source_is_hdr() {
        let j = job();
        assert_eq!(report_of(&j, good(), "hdr").status, VerifyStatus::Ok);
        // transfert PQ perdu (cas classique de régression)
        let c = report_of(&j, with_video(|v| v.color_transfer.clear()), "hdr");
        assert_eq!(c.status, VerifyStatus::Failed);
        assert!(c.message.contains("color_transfer"));
        assert!(c.message.contains("absent"));
        // primaires ou espace modifiés
        assert_eq!(report_of(&j, with_video(|v| v.color_primaries = "bt709".into()), "hdr").status, VerifyStatus::Failed);
        assert_eq!(report_of(&j, with_video(|v| v.color_space = "bt709".into()), "hdr").status, VerifyStatus::Failed);
        // la casse ne compte pas
        assert_eq!(report_of(&j, with_video(|v| v.color_transfer = "SMPTE2084".into()), "hdr").status, VerifyStatus::Ok);
    }

    #[test]
    fn hdr_check_is_skipped_for_an_sdr_source() {
        let mut j = job();
        j.hdr_tag.clear();
        j.color_primaries = "bt709".into();
        j.color_transfer = "bt709".into();
        j.color_space = "bt709".into();
        assert!(!evaluate(&j, Ok(good())).checks.iter().any(|c| c.id == "hdr"));
        // source sans aucune métadonnée de couleur : rien à comparer non plus
        j.color_primaries.clear();
        j.color_transfer.clear();
        j.color_space.clear();
        assert!(!evaluate(&j, Ok(good())).checks.iter().any(|c| c.id == "hdr"));
    }

    #[test]
    fn hlg_source_is_hdr_even_without_a_tag() {
        let mut j = job();
        j.hdr_tag.clear();
        j.color_primaries = "bt2020".into();
        j.color_transfer = "arib-std-b67".into();
        let mut p = good();
        p.video_stream.as_mut().unwrap().color_transfer = "arib-std-b67".into();
        assert_eq!(report_of(&j, p, "hdr").status, VerifyStatus::Ok);
        assert_eq!(report_of(&j, good(), "hdr").status, VerifyStatus::Failed);
    }

    #[test]
    fn dolby_vision_rpu_is_checked_only_when_preserve_dv_and_a_dv_source() {
        let j = job(); // HDR10 + preserve_dv : pas une source DV
        assert!(!evaluate(&j, Ok(good())).checks.iter().any(|c| c.id == "dolby_vision"));

        let mut dv = job();
        dv.hdr_tag = "DV HDR10".into();
        assert_eq!(report_of(&dv, with_video(|v| v.has_dovi = true), "dolby_vision").status, VerifyStatus::Ok);
        assert_eq!(report_of(&dv, good(), "dolby_vision").status, VerifyStatus::Warning);
        dv.preserve_dv = false;
        assert!(!evaluate(&dv, Ok(good())).checks.iter().any(|c| c.id == "dolby_vision"));
    }

    // ── Débit vidéo ─────────────────────────────────────────────────────────

    #[test]
    fn bitrate_is_flagged_when_far_from_what_the_crf_implies() {
        let j = job(); // CRF 19, 3840×2160 @ 23.976 → ≈ 19.9 Mb/s attendus, plage ≈ 2.5 – 120 Mb/s
        assert_eq!(report_of(&j, good(), "video_bitrate").status, VerifyStatus::Ok);
        let low = report_of(&j, with_video(|v| v.bit_rate = Some(800_000)), "video_bitrate");
        assert_eq!(low.status, VerifyStatus::Warning);
        assert!(low.message.contains("très bas"));
        let high = report_of(&j, with_video(|v| v.bit_rate = Some(200_000_000)), "video_bitrate");
        assert_eq!(high.status, VerifyStatus::Warning);
        assert!(high.message.contains("très haut"));
    }

    #[test]
    fn bitrate_expectation_scales_with_crf_and_resolution() {
        let mut j = job();
        let p = with_video(|v| v.bit_rate = Some(3_000_000));
        assert_eq!(report_of(&j, p.clone(), "video_bitrate").status, VerifyStatus::Ok);
        j.crf = 35; // plage attendue décalée vers le bas (≈ 0.3 – 15 Mb/s) : 3 Mb/s reste cohérent
        assert_eq!(report_of(&j, p, "video_bitrate").status, VerifyStatus::Ok);
        j.crf = 19;
        let p = with_video(|v| { v.width = 1280; v.height = 720; v.bit_rate = Some(8_000_000); });
        let mut hd = job();
        hd.streams[0].width = Some(1280);
        hd.streams[0].height = Some(720);
        assert_eq!(report_of(&hd, p, "video_bitrate").status, VerifyStatus::Ok); // plage ≈ 0.28 – 13 Mb/s
    }

    #[test]
    fn bitrate_falls_back_to_the_overall_rate_minus_known_audio() {
        let j = job();
        let mut p = with_video(|v| v.bit_rate = None);
        p.format_bit_rate = Some(2_100_000);
        p.audio_streams[0].bit_rate = Some(160_000);
        p.audio_streams[1].bit_rate = Some(160_000);
        let c = report_of(&j, p, "video_bitrate"); // ≈ 1.78 Mb/s → bas pour de la 4K CRF 19
        assert_eq!(c.status, VerifyStatus::Warning);
        assert!(c.actual.contains("estimé"));
        // aucun débit connu → pas de critère (on ne devine pas)
        let mut none = with_video(|v| v.bit_rate = None);
        none.format_bit_rate = None;
        assert!(!evaluate(&j, Ok(none)).checks.iter().any(|c| c.id == "video_bitrate"));
    }

    // ── Plan de sortie lu dans la commande FFmpeg ───────────────────────────

    fn names(t: &[PlannedTrack]) -> Vec<&str> {
        t.iter().map(|x| x.lang.as_str()).collect()
    }

    #[test]
    fn output_plan_follows_the_real_command() {
        let plan = output_plan(&job());
        assert_eq!(names(&plan.audio), ["jpn", "fre"]);
        assert_eq!(names(&plan.subs), ["fre", "eng", "eng", "ger"]);
        // règles « audio par défaut » : la piste française (région FR) l'emporte
        assert_eq!(plan.audio.iter().map(|t| t.default).collect::<Vec<_>>(), [Some(false), Some(true)]);
        // titres normalisés « <Langue> <canaux> »
        assert_eq!(plan.audio[0].title.as_deref(), Some("Japonais 2.0"));
        assert_eq!(plan.audio[1].title.as_deref(), Some("Français 5.1"));
        // `default_sub_lang = fre` : une seule piste par défaut parmi les sous-titres
        assert_eq!(
            plan.subs.iter().map(|t| t.default).collect::<Vec<_>>(),
            [Some(true), Some(false), Some(false), Some(false)]
        );
        assert_eq!(plan.title.as_deref(), Some("Film (2020)"));
    }

    #[test]
    fn output_plan_follows_order_overrides_and_manual_edits() {
        let mut j = job();
        j.audio_order = vec![2, 1];
        j.audio_overrides.insert("1".into(), "eng".into());
        j.audio_langs = vec!["fre".into(), "eng".into()];
        j.track_edits.insert(
            "2".into(),
            crate::models::TrackEdit { title: Some("VFF".into()), default: Some(true), forced: Some(true), ..Default::default() },
        );
        let plan = output_plan(&j);
        assert_eq!(names(&plan.audio), ["fre", "eng"]); // ordre demandé, langue surchargée
        assert_eq!(plan.audio[0].title.as_deref(), Some("VFF")); // correction manuelle > mode « normaliser »
        assert_eq!((plan.audio[0].default, plan.audio[0].forced), (Some(true), Some(true)));
        assert_eq!(plan.audio[1].default, Some(false)); // la piste choisie à la main est la seule
    }

    #[test]
    fn output_plan_reads_attribute_dispositions() {
        let mut j = job();
        j.track_edits.insert(
            "3".into(),
            crate::models::TrackEdit { hearing_impaired: Some(true), commentary: Some(false), ..Default::default() },
        );
        let plan = output_plan(&j);
        assert_eq!(plan.subs[0].attrs, vec![("hearing_impaired", true), ("comment", false)]);
        assert!(plan.subs[1].attrs.is_empty()); // pas de correction : la source fait foi
    }

    #[test]
    fn attribute_mismatch_is_only_a_warning() {
        let planned = vec![PlannedTrack {
            lang: "fre".into(),
            attrs: vec![("hearing_impaired", true)],
            ..Default::default()
        }];
        let ok = TrackProbe { hearing_impaired: true, ..Default::default() };
        let c = flags_check("sub_default", "Sous-titres", &planned, &[ok], true).unwrap();
        assert_eq!(c.status, VerifyStatus::Ok);
        let missing = TrackProbe::default();
        let c = flags_check("sub_default", "Sous-titres", &planned, &[missing], true).unwrap();
        // Le MP4 ne porte pas toujours ces drapeaux : jamais bloquant, même en mode strict.
        assert_eq!(c.status, VerifyStatus::Warning);
        assert!(c.message.contains("sourds et malentendants"), "{}", c.message);
    }

    #[test]
    fn output_plan_audio_fallback_keeps_every_source_track() {
        let mut j = job();
        j.audio_langs = vec!["ita".into()];
        let plan = output_plan(&j);
        assert_eq!(names(&plan.audio), ["jpn", "fre"]);
        assert!(plan.audio.iter().all(|t| t.default.is_none())); // pas de piste par défaut posée dans le repli
        assert_eq!(plan.audio[0].title.as_deref(), Some("Japonais 2.0")); // les titres sont tout de même normalisés
    }

    #[test]
    fn output_plan_title_follows_title_and_metadata_modes() {
        let mut j = job();
        j.title_mode = "keep".into();
        j.metadata_mode = "keep".into();
        assert_eq!(output_plan(&j).title, None); // titre de la source conservé : inconnu du job
        j.metadata_mode = "clear".into();
        assert_eq!(output_plan(&j).title.as_deref(), Some("")); // tags globaux effacés
        j.metadata_mode = "title_only".into();
        j.source_title = "Film (source)".into();
        assert_eq!(output_plan(&j).title.as_deref(), Some("Film (source)"));
        j.title_mode = "clear".into();
        assert_eq!(output_plan(&j).title.as_deref(), Some(""));
    }

    #[test]
    fn plan_counts_match_expected_tracks() {
        // Le plan (lu dans les `-map`) et `expected_tracks` doivent toujours compter pareil.
        let mut variants = vec![job()];
        let mut a = job();
        a.audio_langs = vec!["fre".into()];
        a.sub_langs = vec![];
        a.external_subs.clear();
        variants.push(a);
        let mut b = job();
        b.audio_langs = vec!["ita".into()];
        variants.push(b);
        let mut c = job();
        c.audio_langs = vec!["eng".into()];
        c.audio_overrides.insert("1".into(), "eng".into());
        variants.push(c);
        for j in variants {
            let (plan, exp) = (output_plan(&j), expected_tracks(&j));
            assert_eq!((plan.audio.len() as u32, plan.subs.len() as u32), (exp.audio, exp.subtitle));
        }
    }

    // ── Langues, ordre et drapeaux ──────────────────────────────────────────

    #[test]
    fn languages_missing_extra_and_order() {
        let j = job();
        // langue manquante : échec
        let mut p = good();
        p.audio_streams[1].language = "ita".into();
        let c = report_of(&j, p, "audio_languages");
        assert_eq!(c.status, VerifyStatus::Failed);
        assert!(c.message.contains("fre"));
        // ordre inversé : avertissement
        let mut p = good();
        p.audio_streams.reverse();
        let c = report_of(&j, p, "audio_languages");
        assert_eq!(c.status, VerifyStatus::Warning);
        assert!(c.message.contains("ordre"));
        // sous-titre en trop
        let mut p = good();
        p.subtitle_streams.push(track("spa", "", false));
        assert_eq!(report_of(&j, p, "sub_languages").status, VerifyStatus::Warning);
        // piste sans langue : « und » ≠ « fre »
        let mut p = good();
        p.audio_streams[1].language.clear();
        assert_eq!(report_of(&j, p, "audio_languages").status, VerifyStatus::Failed);
    }

    #[test]
    fn language_codes_are_compared_after_normalisation() {
        // Le MP4 stocke « fra » / « jpn » (ISO 639-2/T) là où le job écrit « fre ».
        let j = job();
        let mut p = good();
        p.audio_streams[1].language = "fra".into();
        p.subtitle_streams[3].language = "deu".into();
        assert_eq!(report_of(&j, p.clone(), "audio_languages").status, VerifyStatus::Ok);
        assert_eq!(report_of(&j, p, "sub_languages").status, VerifyStatus::Ok);
    }

    #[test]
    fn default_audio_flag_must_match_the_job() {
        let j = job();
        let mut p = good();
        p.audio_streams[0].default = true;
        p.audio_streams[1].default = false; // la mauvaise piste est « par défaut »
        let c = report_of(&j, p, "audio_default");
        assert_eq!(c.status, VerifyStatus::Failed);
        assert!(c.message.contains("n°2") && c.message.contains("n°1"));
        assert!(c.expected.contains("n°2 (fre)") && c.actual.contains("n°1 (jpn)"));
        // deux pistes par défaut
        let mut p = good();
        p.audio_streams[0].default = true;
        assert_eq!(report_of(&j, p, "audio_default").status, VerifyStatus::Failed);
    }

    #[test]
    fn default_flag_mismatch_is_only_a_warning_in_mp4() {
        let mut j = job();
        j.container = "mp4".into();
        let mut p = good();
        p.audio_streams[1].default = false;
        assert_eq!(report_of(&j, p, "audio_default").status, VerifyStatus::Warning);
    }

    #[test]
    fn default_subtitle_flag_and_manual_forced_flag() {
        let j = job();
        let mut p = good();
        p.subtitle_streams[0].default = false; // sous-titre « fre » demandé par défaut mais pas posé
        assert_eq!(report_of(&j, p, "sub_default").status, VerifyStatus::Failed);

        // `__none__` : aucune piste par défaut
        let mut none = job();
        none.default_sub_lang = "__none__".into();
        assert_eq!(report_of(&none, good(), "sub_default").status, VerifyStatus::Failed);
        let mut p = good();
        p.subtitle_streams[0].default = false;
        assert_eq!(report_of(&none, p, "sub_default").status, VerifyStatus::Ok);

        // « forcé » imposé à la main, non appliqué : avertissement
        let mut forced = job();
        forced.track_edits.insert(
            "4".into(),
            crate::models::TrackEdit { forced: Some(true), ..Default::default() },
        );
        let c = report_of(&forced, good(), "sub_default");
        assert_eq!(c.status, VerifyStatus::Warning);
        assert!(c.message.contains("forcé"));
        let mut p = good();
        p.subtitle_streams[1].forced = true;
        assert_eq!(report_of(&forced, p, "sub_default").status, VerifyStatus::Ok);
    }

    #[test]
    fn flags_are_not_checked_when_the_job_does_not_set_them() {
        let mut j = job();
        j.default_audio.enabled = false;
        j.default_sub_lang.clear();
        let r = evaluate(&j, Ok(good()));
        assert!(!r.checks.iter().any(|c| c.id == "audio_default" || c.id == "sub_default"));
    }

    #[test]
    fn per_track_checks_are_skipped_when_counts_differ() {
        // Pistes en moins : « nombre de pistes » le signale ; les rangs ne sont plus comparables.
        let j = job();
        let mut p = good();
        p.audio = 1;
        p.audio_streams.remove(0);
        let r = evaluate(&j, Ok(p));
        assert_eq!(status_of(&r, "audio_tracks"), VerifyStatus::Failed);
        assert!(!r.checks.iter().any(|c| c.id == "audio_default" || c.id == "track_titles"));
        assert_eq!(status_of(&r, "audio_languages"), VerifyStatus::Failed); // la langue manquante est nommée
    }

    // ── Titres et chapitres ─────────────────────────────────────────────────

    #[test]
    fn audio_titles_follow_the_track_title_mode() {
        let mut j = job(); // normalize
        let mut p = good();
        p.audio_streams[1].title = "Français (VFF)".into(); // titre de la source resté
        let c = report_of(&j, p, "track_titles");
        assert_eq!(c.status, VerifyStatus::Warning);
        assert!(c.message.contains("Français 5.1"));

        j.track_title_mode = "clear".into();
        assert_eq!(report_of(&j, good(), "track_titles").status, VerifyStatus::Warning); // titres encore là
        let mut cleared = good();
        cleared.audio_streams.iter_mut().for_each(|t| t.title.clear());
        assert_eq!(report_of(&j, cleared, "track_titles").status, VerifyStatus::Ok);

        // « garder » : rien d'imposé, rien de contrôlé
        j.track_title_mode = "keep".into();
        assert!(!evaluate(&j, Ok(good())).checks.iter().any(|c| c.id == "track_titles"));
    }

    #[test]
    fn mp4_only_checks_cleared_audio_titles() {
        // MP4 : ffprobe ne relit pas le titre de piste (écrit hors du tag `title`) → un titre
        // « normalisé » n'y est pas contrôlable ; un titre « effacé » l'est.
        let mut j = job(); // normalize
        j.container = "mp4".into();
        let mut p = good();
        p.audio_streams.iter_mut().for_each(|t| t.title.clear());
        assert!(!evaluate(&j, Ok(p.clone())).checks.iter().any(|c| c.id == "track_titles"));
        j.track_title_mode = "clear".into();
        assert_eq!(report_of(&j, p, "track_titles").status, VerifyStatus::Ok);
        assert_eq!(report_of(&j, good(), "track_titles").status, VerifyStatus::Warning);
    }

    #[test]
    fn global_title_follows_the_title_mode() {
        let mut j = job(); // cleaned → « Film (2020) »
        let mut p = good();
        p.format_title = Some("Film (source)".into());
        assert_eq!(report_of(&j, p, "title").status, VerifyStatus::Warning);

        j.title_mode = "clear".into();
        let mut p = good();
        p.format_title = None;
        assert_eq!(report_of(&j, p, "title").status, VerifyStatus::Ok);
        assert_eq!(report_of(&j, good(), "title").status, VerifyStatus::Warning);

        j.title_mode = "keep".into();
        j.metadata_mode = "keep".into();
        assert!(!evaluate(&j, Ok(good())).checks.iter().any(|c| c.id == "title"));
    }

    #[test]
    fn chapters_follow_the_chapters_mode() {
        let mut j = job(); // remove
        assert_eq!(report_of(&j, good(), "chapters").status, VerifyStatus::Ok);
        let mut p = good();
        p.chapters = 12;
        let c = report_of(&j, p.clone(), "chapters");
        assert_eq!(c.status, VerifyStatus::Warning);
        assert!(c.message.contains("12"));

        j.chapters_mode = "keep".into();
        let c = report_of(&j, p, "chapters");
        assert_eq!(c.status, VerifyStatus::Ok);
        assert!(c.message.contains("12 chapitre"));
        assert_eq!(report_of(&j, good(), "chapters").status, VerifyStatus::Ok); // source sans chapitre : ne peut pas échouer
    }

    #[test]
    fn edited_chapters_must_match_the_edited_count() {
        use crate::models::ChapterInfo;
        let ch = |t: &str| ChapterInfo { start_secs: 0.0, end_secs: 1.0, title: t.into() };
        let mut j = job();
        j.chapters_mode = "keep".into();
        j.custom_chapters = Some(vec![ch("A"), ch("B"), ch("C")]);

        let mut p = good();
        p.chapters = 3;
        assert_eq!(report_of(&j, p, "chapters").status, VerifyStatus::Ok);

        let mut p = good();
        p.chapters = 5;
        let c = report_of(&j, p, "chapters");
        assert_eq!(c.status, VerifyStatus::Warning);
        assert!(c.message.contains('5') && c.message.contains('3'));

        // Tout supprimé à la main : aucun chapitre attendu.
        j.custom_chapters = Some(vec![]);
        assert_eq!(report_of(&j, good(), "chapters").status, VerifyStatus::Ok);
        let mut p = good();
        p.chapters = 2;
        assert_eq!(report_of(&j, p, "chapters").status, VerifyStatus::Warning);
    }

    #[test]
    fn new_anomalies_downgrade_the_overall_status() {
        let r = evaluate(&job(), Ok(with_video(|v| v.codec_name = "h264".into())));
        assert_eq!(r.status, VerifyStatus::Failed);
        let mut p = good();
        p.chapters = 3;
        assert_eq!(evaluate(&job(), Ok(p)).status, VerifyStatus::Warning);
    }

    // ── Lecture de la sortie ffprobe ────────────────────────────────────────

    #[test]
    fn parse_probe_reads_video_tracks_chapters_and_format_tags() {
        let json = r#"{
          "streams": [
            {"codec_type":"video","codec_name":"hevc","profile":"Main 10","pix_fmt":"yuv420p10le",
             "width":3840,"height":2160,"avg_frame_rate":"24000/1001","r_frame_rate":"24000/1001",
             "color_primaries":"bt2020","color_transfer":"smpte2084","color_space":"bt2020nc",
             "bit_rate":"21000000","disposition":{"attached_pic":0},
             "side_data_list":[{"side_data_type":"DOVI configuration record"}]},
            {"codec_type":"video","codec_name":"mjpeg","disposition":{"attached_pic":1}},
            {"codec_type":"audio","bit_rate":"160000","tags":{"language":"fre","title":"Français 5.1"},
             "disposition":{"default":1,"forced":0}},
            {"codec_type":"subtitle","tags":{"language":"eng","BPS":"123"},"disposition":{"default":0,"forced":1}}
          ],
          "chapters":[{"id":1},{"id":2}],
          "format":{"duration":"7200.480000","bit_rate":"21400000","tags":{"TITLE":"Film (2020)"}}
        }"#;
        let p = parse_probe(json.as_bytes(), String::new()).unwrap();
        let v = p.video_stream.as_ref().unwrap();
        assert_eq!((v.codec_name.as_str(), v.profile.as_str(), v.pix_fmt.as_str()), ("hevc", "Main 10", "yuv420p10le"));
        assert_eq!((v.width, v.height), (3840, 2160));
        assert!((v.fps.unwrap() - 23.976).abs() < 1e-3);
        assert_eq!((v.color_primaries.as_str(), v.color_transfer.as_str(), v.color_space.as_str()), ("bt2020", "smpte2084", "bt2020nc"));
        assert_eq!(v.bit_rate, Some(21_000_000));
        assert!(v.has_dovi);
        assert_eq!(p.audio_streams, vec![TrackProbe {
            language: "fre".into(), title: "Français 5.1".into(), default: true, forced: false, bit_rate: Some(160_000),
            ..Default::default()
        }]);
        assert!(p.subtitle_streams[0].forced && !p.subtitle_streams[0].default);
        assert_eq!(p.subtitle_streams[0].bit_rate, Some(123)); // tag BPS en repli
        assert_eq!(p.chapters, 2);
        assert_eq!(p.format_title.as_deref(), Some("Film (2020)")); // clé « TITLE » insensible à la casse
        assert_eq!(p.format_bit_rate, Some(21_400_000));
    }

    #[test]
    fn parse_probe_handles_missing_optional_fields() {
        let p = parse_probe(br#"{"streams":[{"codec_type":"video","avg_frame_rate":"0/0","r_frame_rate":"25/1"}],"format":{}}"#, String::new()).unwrap();
        let v = p.video_stream.unwrap();
        assert_eq!(v.fps, Some(25.0)); // 0/0 ignoré, repli sur r_frame_rate
        assert!(v.profile.is_empty() && v.bit_rate.is_none() && !v.has_dovi);
        assert_eq!((p.chapters, p.format_title, p.format_bit_rate), (0, None, None));
        // une jaquette seule n'est pas un flux vidéo
        let p = parse_probe(br#"{"streams":[{"codec_type":"video","disposition":{"attached_pic":1}},{"codec_type":"audio"}],"format":{}}"#, String::new()).unwrap();
        assert!(p.video_stream.is_none());
        assert_eq!(p.audio_streams[0], TrackProbe::default());
    }
}

#[cfg(test)]
mod av_sync_tests {
    use super::*;

    fn job() -> EncodeJob {
        serde_json::from_str(include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../shared/encode_job_contract.json"
        )))
        .expect("fixture EncodeJob")
    }

    fn probe(v_start: Option<f64>, audios: &[(Option<f64>, Option<f64>)]) -> ProbeData {
        ProbeData {
            duration_secs: Some(7200.0),
            video: 1,
            audio: audios.len() as u32,
            video_stream: Some(VideoProbe {
                start_secs: v_start,
                duration_secs: Some(7200.0),
                ..Default::default()
            }),
            audio_streams: audios
                .iter()
                .map(|(s, d)| TrackProbe { language: "fre".into(), start_secs: *s, duration_secs: *d, ..Default::default() })
                .collect(),
            ..Default::default()
        }
    }

    #[test]
    fn aligned_tracks_are_ok() {
        let c = av_sync_check(&probe(Some(0.0), &[(Some(0.012), Some(7199.9)), (Some(0.0), Some(7200.4))])).unwrap();
        assert_eq!(c.id, "av_sync");
        assert_eq!(c.status, VerifyStatus::Ok, "{}", c.message);
    }

    #[test]
    fn start_offset_warns_then_fails() {
        let w = av_sync_check(&probe(Some(0.0), &[(Some(0.2), Some(7200.0))])).unwrap();
        assert_eq!(w.status, VerifyStatus::Warning);
        assert!(w.message.contains("+200 ms") && w.message.contains("son en retard"), "{}", w.message);
        let f = av_sync_check(&probe(Some(0.0), &[(Some(-0.8), Some(7200.0))])).unwrap();
        assert_eq!(f.status, VerifyStatus::Failed);
        assert!(f.message.contains("son en avance"), "{}", f.message);
    }

    #[test]
    fn offset_is_relative_to_the_video_start() {
        // Les deux flux démarrent à 1,4 s (MKV issu d'un remux) : aucun décalage entre eux.
        let c = av_sync_check(&probe(Some(1.4), &[(Some(1.4), Some(7200.0))])).unwrap();
        assert_eq!(c.status, VerifyStatus::Ok, "{}", c.message);
    }

    #[test]
    fn wanted_audio_delay_is_not_reported() {
        // Son calé à +600 ms : il démarre 600 ms après la vidéo, c'est voulu.
        let p = probe(Some(0.0), &[(Some(0.6), Some(7200.0))]);
        assert_eq!(av_sync_check(&p).unwrap().status, VerifyStatus::Failed, "sans décalage voulu : échec");
        let c = av_sync_check_with_delays(&p, &[600]).unwrap();
        assert_eq!(c.status, VerifyStatus::Ok, "{}", c.message);
        // Une autre piste non décalée reste contrôlée.
        let p2 = probe(Some(0.0), &[(Some(0.6), Some(7200.0)), (Some(0.9), Some(7200.0))]);
        let c2 = av_sync_check_with_delays(&p2, &[600, 0]).unwrap();
        assert_eq!(c2.status, VerifyStatus::Failed, "{}", c2.message);
    }

    #[test]
    fn residual_error_after_wanted_delay_is_still_reported() {
        // +600 ms voulus mais +900 ms mesurés : 300 ms d'écart restant → avertissement.
        let p = probe(Some(0.0), &[(Some(0.9), Some(7200.0))]);
        let c = av_sync_check_with_delays(&p, &[600]).unwrap();
        assert_eq!(c.status, VerifyStatus::Warning, "{}", c.message);
    }

    #[test]
    fn negative_wanted_delay_is_not_reported() {
        let p = probe(Some(0.0), &[(Some(-0.8), Some(7200.0))]);
        let c = av_sync_check_with_delays(&p, &[-800]).unwrap();
        assert_eq!(c.status, VerifyStatus::Ok, "{}", c.message);
    }

    #[test]
    fn wanted_delay_may_lengthen_the_audio_duration() {
        // Audio retardé de 100 s, durée de flux mesurée +100 s (au-delà de la tolérance de 36 s) :
        // sans le décalage voulu c'est un avertissement, avec il est attendu.
        let p = probe(Some(0.0), &[(Some(100.0), Some(7300.0))]);
        assert_ne!(av_sync_check(&p).unwrap().status, VerifyStatus::Ok);
        let c = av_sync_check_with_delays(&p, &[100_000]).unwrap();
        assert_eq!(c.status, VerifyStatus::Ok, "{}", c.message);
    }

    #[test]
    fn plan_carries_the_wanted_audio_delay() {
        let mut j = job();
        let first_audio = j.streams.iter().find(|s| s.codec_type == "audio").unwrap().index;
        j.audio_langs = j.streams.iter().filter(|s| s.codec_type == "audio").map(|s| normalize_lang(&s.language)).collect();
        let e = j.track_edits.entry(first_audio.to_string()).or_default();
        e.audio_delay_ms = Some(750);
        e.included = Some(true);
        let plan = output_plan(&j);
        assert!(plan.audio.iter().any(|t| t.delay_ms == 750), "{:?}", plan.audio);
    }

    #[test]
    fn container_duration_accounts_for_a_delayed_audio_track() {
        let mut j = job();
        j.duration_secs = 7200.0;
        j.verify_duration_tol_secs = 2.0;
        j.verify_duration_tol_pct = 0.0;
        assert_eq!(duration_check(&j, Some(7205.0)).status, VerifyStatus::Failed);
        assert_eq!(duration_check_with_offset(&j, Some(7205.0), 5.0).status, VerifyStatus::Ok);
    }

    #[test]
    fn short_audio_track_warns_then_fails() {
        // Tolérance : max(1 s, 0,5 % de 7200 s) = 36 s en avertissement ; max(5 s, 2 %) = 144 s en échec.
        let ok = av_sync_check(&probe(Some(0.0), &[(Some(0.0), Some(7180.0))])).unwrap();
        assert_eq!(ok.status, VerifyStatus::Ok, "{}", ok.message);
        let w = av_sync_check(&probe(Some(0.0), &[(Some(0.0), Some(7100.0))])).unwrap();
        assert_eq!(w.status, VerifyStatus::Warning);
        assert!(w.message.contains("plus courte"), "{}", w.message);
        let f = av_sync_check(&probe(Some(0.0), &[(Some(0.0), Some(6000.0))])).unwrap();
        assert_eq!(f.status, VerifyStatus::Failed);
    }

    #[test]
    fn worst_track_wins() {
        let c = av_sync_check(&probe(Some(0.0), &[(Some(0.0), Some(7200.0)), (Some(0.9), Some(7200.0))])).unwrap();
        assert_eq!(c.status, VerifyStatus::Failed);
        assert!(c.message.contains("Audio n°2"), "{}", c.message);
    }

    #[test]
    fn nothing_measurable_means_no_check() {
        assert!(av_sync_check(&probe(Some(0.0), &[(None, None)])).is_none());
        assert!(av_sync_check(&probe(Some(0.0), &[])).is_none());
        let mut no_video = probe(Some(0.0), &[(Some(0.0), Some(1.0))]);
        no_video.video_stream = None;
        assert!(av_sync_check(&no_video).is_none());
    }

    #[test]
    fn container_duration_is_the_fallback_reference() {
        let mut p = probe(Some(0.0), &[(None, Some(6000.0))]);
        p.video_stream.as_mut().unwrap().duration_secs = None;
        assert_eq!(av_sync_check(&p).unwrap().status, VerifyStatus::Failed);
    }

    #[test]
    fn evaluate_includes_the_check_and_aggregates_it() {
        let p = probe(Some(0.0), &[(Some(0.9), Some(7200.0))]);
        let r = evaluate(&job(), Ok(p));
        let c = r.checks.iter().find(|c| c.id == "av_sync").expect("critère av_sync");
        assert_eq!(c.status, VerifyStatus::Failed);
        assert_eq!(r.status, VerifyStatus::Failed);
    }

    #[test]
    fn parse_probe_reads_start_time_and_duration() {
        let json = r#"{
          "streams":[
            {"codec_type":"video","codec_name":"hevc","start_time":"0.000000","duration":"7200.000000"},
            {"codec_type":"audio","start_time":"0.007000","tags":{"language":"fre","DURATION":"01:59:59.950000000"}},
            {"codec_type":"audio","start_time":"N/A"}
          ],
          "format":{"duration":"7200.000000"}
        }"#;
        let p = parse_probe(json.as_bytes(), String::new()).unwrap();
        let v = p.video_stream.as_ref().unwrap();
        assert_eq!((v.start_secs, v.duration_secs), (Some(0.0), Some(7200.0)));
        assert_eq!(p.audio_streams[0].start_secs, Some(0.007));
        // Durée absente du flux : repli sur le tag MKV DURATION (1 h 59 min 59,95 s).
        assert!((p.audio_streams[0].duration_secs.unwrap() - 7199.95).abs() < 1e-6);
        // « N/A » n'est pas un nombre.
        assert_eq!(p.audio_streams[1].start_secs, None);
        assert_eq!(p.audio_streams[1].duration_secs, None);
    }

    #[test]
    fn append_checks_recomputes_the_global_status() {
        let mut r = VerifyReport { status: VerifyStatus::Ok, checks: vec![] };
        append_checks(&mut r, [check("x", VerifyStatus::Warning, "".into(), "".into(), "".into())]);
        assert_eq!(r.status, VerifyStatus::Warning);
        append_checks(&mut r, [check("y", VerifyStatus::Ok, "".into(), "".into(), "".into())]);
        assert_eq!(r.status, VerifyStatus::Warning);
        append_checks(&mut r, [check("z", VerifyStatus::Failed, "".into(), "".into(), "".into())]);
        assert_eq!((r.status, r.checks.len()), (VerifyStatus::Failed, 3));
    }
}

/// Garde-fou : `expected_tracks` doit rester identique à ce que `build_ffmpeg_args` mappe vraiment.
#[cfg(test)]
mod drift {
    use super::*;

    fn fixture() -> EncodeJob {
        serde_json::from_str(include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../shared/encode_job_contract.json"
        )))
        .expect("fixture EncodeJob")
    }

    /// Pistes réellement mappées par la commande FFmpeg.
    fn mapped(job: &EncodeJob) -> ExpectedTracks {
        let (args, _) = crate::services::media::build_ffmpeg_args(job);
        let maps: Vec<String> = args
            .windows(2)
            .filter(|w| w[0] == "-map")
            .map(|w| w[1].clone())
            .collect();
        let internal = |ty: &str| {
            job.streams
                .iter()
                .filter(|s| s.codec_type == ty && maps.contains(&format!("0:{}", s.index)))
                .count() as u32
        };
        let audio = if maps.iter().any(|m| m == "0:a") {
            job.streams.iter().filter(|s| s.codec_type == "audio").count() as u32
        } else {
            internal("audio")
        };
        let external = maps.iter().filter(|m| !m.starts_with("0:") && m.ends_with(":s:0")).count() as u32;
        ExpectedTracks {
            video: maps.iter().filter(|m| m.as_str() == "0:v:0").count() as u32,
            audio,
            subtitle: internal("subtitle") + external,
        }
    }

    #[test]
    fn expected_matches_real_mapping() {
        let base = fixture();
        assert_eq!(expected_tracks(&base), mapped(&base), "fixture");

        let mut fallback = fixture();
        fallback.audio_langs = vec!["ita".into()];
        assert_eq!(expected_tracks(&fallback), mapped(&fallback), "fallback audio");

        let mut fewer = fixture();
        fewer.audio_langs = vec!["fre".into()];
        fewer.sub_langs = vec!["eng".into()];
        fewer.external_subs.clear();
        assert_eq!(expected_tracks(&fewer), mapped(&fewer), "langues filtrées");

        let mut overridden = fixture();
        overridden.audio_langs = vec!["eng".into()];
        overridden.audio_overrides.insert("1".into(), "eng".into());
        assert_eq!(expected_tracks(&overridden), mapped(&overridden), "override audio");
    }
}