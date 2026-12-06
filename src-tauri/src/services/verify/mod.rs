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
//!
//! Fichiers : `probe` (lecture ffprobe), `plan` (ce que le job demande), `video`, `tracks` et `sync` (critères) ;
//! ici, l'assemblage du rapport (`evaluate`), les réglages par critère et les contrôles de durée et de nombre de pistes.

use crate::models::{EncodeJob, VerifyCheck, VerifyReport, VerifyStatus};
use crate::utils::normalize_lang;
use serde_json::Value;
use std::path::Path;
use std::process::Command;

mod plan;
mod probe;
mod sync;
mod tracks;
mod video;

pub use plan::*;
pub use probe::*;
use sync::*;
use tracks::*;
use video::*;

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

/// Contrôle minimal fait après CHAQUE encodage réussi, même vérification désactivée : la sortie
/// est-elle nettement plus courte que la durée annoncée par la source ? Cas typique : source
/// tronquée (téléchargement interrompu) dont le conteneur annonce 23 min pour 4 s lisibles ;
/// FFmpeg s'arrête sans erreur et le fichier finissait « Terminé ».
///
/// Renvoie un rapport « échec » réduit au critère de durée, ou `None` s'il n'y a rien à signaler :
/// durée conforme, plus longue (décalages), source sans durée connue, ou sortie illisible par
/// ffprobe (on n'affirme rien sans mesure). Même tolérance que la vérification complète.
pub fn truncation_report(job: &EncodeJob, probe: Result<ProbeData, String>) -> Option<VerifyReport> {
    let p = probe.ok()?;
    let extra_secs = output_plan(job).audio.iter().map(|t| t.delay_ms).max().unwrap_or(0).max(0) as f64 / 1000.0;
    let c = duration_check_with_offset(job, p.duration_secs, extra_secs);
    let shorter = p.duration_secs.map_or(true, |out| out < job.duration_secs + extra_secs);
    (c.status == VerifyStatus::Failed && shorter).then(|| VerifyReport { status: VerifyStatus::Failed, checks: vec![c] })
}

/// `truncation_report` sur `job.output_path`. Bloquant : appeler via `spawn_blocking`.
pub fn check_truncation(job: &EncodeJob, ffprobe: &Path) -> Option<VerifyReport> {
    truncation_report(job, probe_file(ffprobe, Path::new(&job.output_path)))
}

/// Vérifie `job.output_path` avec l'exécutable ffprobe donné (`utils::ffprobe_path()`).
/// Bloquant : appeler via `spawn_blocking`.
pub fn verify_output(job: &EncodeJob, ffprobe: &Path) -> VerifyReport {
    evaluate(job, probe_file(ffprobe, Path::new(&job.output_path)))
}


#[cfg(test)]
mod tests;
#[cfg(test)]
mod av_sync_tests;
#[cfg(test)]
mod drift;
