//! Garde-fou « garder la vidéo d'origine » (`size_guard_mode == "keep"`).
//!
//! Un réencodage qui n'allège pas le fichier est remplacé par une copie sans perte de la vidéo d'origine. Le reste de
//! la sortie (pistes, audio, sous-titres, métadonnées) suit les réglages demandés. Tout se passe sur des fichiers
//! temporaires : la source n'est que lue, et l'encodage reste en place tant que la copie n'est pas complète.

use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::Ordering;

use tokio::process::Command;

use crate::models::{EncodeJob, SizeGuardHit};
use crate::services::size_guard::{evaluate, SizeGuardMode};
use crate::state::{CANCEL, CHILD_PID, SKIP};
use crate::utils::part_path;

use super::{build_ffmpeg_args, numbered_output_path, progress::StderrTail};

pub(super) enum Outcome {
    /// Rien à faire : autre mode, sortie plus légère, ou fichier annulé / ignoré entre-temps.
    NotNeeded,
    /// Le temporaire contient maintenant la vidéo d'origine ; le job est celui de la copie.
    Kept(Box<EncodeJob>, SizeGuardHit),
    /// Sortie trop lourde, mais copie impossible : l'encodage est gardé, avec cette raison.
    Refused(&'static str),
}

/// Job de copie équivalent, ou la raison qui oblige à garder l'encodage.
fn copy_job(job: &EncodeJob) -> Result<EncodeJob, &'static str> {
    if !job.cuts.is_empty() {
        return Err("Des passages ont été coupés, la vidéo devait être réencodée.");
    }
    let codec = job.streams.iter().find(|s| s.codec_type == "video").map_or("", |s| s.codec_name.as_str());
    // H.264 choisi pour être lu partout : rendre un original HEVC ou AV1 irait contre ce choix.
    if job.video_codec.trim().eq_ignore_ascii_case("h264") && codec != "h264" {
        return Err("L'original n'est pas en H.264, le format que vous avez choisi.");
    }
    if job.container == "mp4" && !matches!(codec, "h264" | "hevc") {
        return Err("Le format vidéo de l'original n'est pas adapté au MP4.");
    }
    Ok(EncodeJob { video_mode: "copy".into(), ..job.clone() })
}

fn interrupted() -> bool {
    CANCEL.load(Ordering::Acquire) || SKIP.load(Ordering::Acquire)
}

fn size_mb(path: &str) -> f64 {
    std::fs::metadata(path).map(|m| m.len() as f64 / 1_048_576.0).unwrap_or(0.0)
}

/// Copie sans perte vers `out`. Annuler, ignorer et mettre en pause agissent dessus comme sur l'encodage (même PID).
async fn remux(ffmpeg: &Path, job: &EncodeJob, out: &str) -> bool {
    let (args, _) = build_ffmpeg_args(&EncodeJob { output_path: out.to_string(), ..job.clone() });
    let mut cmd = Command::new(ffmpeg);
    cmd.args(&args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            eprintln!("[WARN][keep-video] {e}");
            return false;
        }
    };
    if let Some(pid) = child.id() {
        CHILD_PID.store(pid, Ordering::Release);
    }
    #[cfg(target_os = "windows")]
    if let Some(h) = child.raw_handle() {
        super::job_object::attach(h);
    }
    // Demande arrivée juste avant l'enregistrement du PID : elle n'a pas pu arrêter ce processus.
    if interrupted() {
        let _ = child.kill().await;
    }
    let tail = child.stderr.take().map(StderrTail::spawn);
    let ok = child.wait().await.is_ok_and(|s| s.success());
    let stderr = match tail {
        Some(t) => t.finish().await,
        None => None,
    };
    if !ok && !interrupted() {
        eprintln!("[WARN][keep-video] {} : {}", job.input_path, stderr.unwrap_or_default());
    }
    ok
}

/// À appeler après un encodage réussi, avant de renommer `part_out` en sortie finale.
pub(super) async fn run(ffmpeg: &Path, job: &EncodeJob, part_out: &str, original_mb: f64) -> Outcome {
    if SizeGuardMode::parse(&job.size_guard_mode) != SizeGuardMode::Keep || interrupted() {
        return Outcome::NotNeeded;
    }
    let encoded_mb = size_mb(part_out);
    let Some(hit) = evaluate(&job.size_guard_mode, &job.video_mode, original_mb, encoded_mb) else {
        return Outcome::NotNeeded;
    };
    let copy = match copy_job(job) {
        Ok(c) => c,
        Err(reason) => return Outcome::Refused(reason),
    };

    let part_copy = part_path(&format!("{}.original", job.output_path));
    let _ = std::fs::remove_file(&part_copy);
    crate::utils::write_encode_marker_with(part_out, &part_copy);
    let done = remux(ffmpeg, &copy, &part_copy).await && !interrupted();
    let copy_mb = size_mb(&part_copy);
    let outcome = if interrupted() {
        Outcome::NotNeeded
    } else if !done || copy_mb <= 0.0 {
        Outcome::Refused("La copie de la vidéo d'origine a échoué.")
    } else if copy_mb > encoded_mb {
        Outcome::Refused("Avec les pistes choisies, la garder donnerait un fichier encore plus lourd.")
    } else if std::fs::rename(&part_copy, part_out).is_err() {
        Outcome::Refused("La copie de la vidéo d'origine n'a pas pu remplacer l'encodage.")
    } else {
        Outcome::Kept(Box::new(copy), SizeGuardHit { video_kept: true, ..hit })
    };
    let _ = std::fs::remove_file(&part_copy);
    crate::utils::write_encode_marker(part_out);
    outcome
}

/// Chemin de sortie sous le nom prévu pour une copie (« H264 » au lieu de « H265 »). `None` = garder le nom actuel :
/// aucun autre nom prévu, ou sortie existante à remplacer sous ce nom-là.
pub(super) fn renamed_output(path: &str, name: &str, exists: impl Fn(&str) -> bool) -> Option<String> {
    if name.trim().is_empty() || name.contains(['\\', '/']) || exists(path) {
        return None;
    }
    let cut = path.rfind(['\\', '/']).map_or(0, |i| i + 1);
    let ext = path[cut..].rfind('.').map_or("", |i| &path[cut + i..]);
    let wanted = format!("{}{name}{ext}", &path[..cut]);
    if wanted == path {
        return None;
    }
    if exists(&wanted) { numbered_output_path(&wanted, exists) } else { Some(wanted) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn job(source: &str, target: &str, container: &str) -> EncodeJob {
        let mut j: EncodeJob = serde_json::from_str(include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../shared/encode_job_contract.json"
        )))
        .expect("fixture EncodeJob");
        j.cuts.clear();
        j.video_mode = "encode".into();
        j.video_codec = target.into();
        j.container = container.into();
        for s in j.streams.iter_mut().filter(|s| s.codec_type == "video") {
            s.codec_name = source.into();
        }
        j
    }

    #[test]
    fn copies_when_the_original_fits_the_request() {
        for (source, target, container) in
            [("h264", "hevc", "mkv"), ("av1", "hevc", "mkv"), ("h264", "hevc", "mp4"), ("h264", "h264", "mp4")]
        {
            let c = copy_job(&job(source, target, container)).expect(source);
            assert!(c.video_copied(), "{source} → {target} {container}");
        }
    }

    #[test]
    fn keeps_the_encode_when_a_copy_would_break_the_request() {
        assert!(copy_job(&job("hevc", "h264", "mkv")).is_err());
        assert!(copy_job(&job("vp9", "hevc", "mp4")).is_err());
        let mut cut = job("h264", "hevc", "mkv");
        cut.cuts = serde_json::from_str(r#"[{"start_ms":0,"end_ms":1000}]"#).unwrap();
        assert!(copy_job(&cut).is_err());
    }

    #[test]
    fn output_takes_the_name_of_a_copy() {
        let none = |_: &str| false;
        assert_eq!(renamed_output(r"D:\S.1\Film H265.mkv", "Film H264", none).as_deref(), Some(r"D:\S.1\Film H264.mkv"));
        assert_eq!(renamed_output(r"D:\Film.mkv", "Film", none), None);
        assert_eq!(renamed_output(r"D:\Film.mkv", "", none), None);
        // Nom pris : numéroté, jamais écrasé.
        let taken = |p: &str| p == r"D:\Film H264.mkv";
        assert_eq!(renamed_output(r"D:\Film H265.mkv", "Film H264", taken).as_deref(), Some(r"D:\Film H264 (1).mkv"));
        // Remplacement d'une sortie existante : elle garde son nom.
        let replacing = |p: &str| p == r"D:\Film H265.mkv";
        assert_eq!(renamed_output(r"D:\Film H265.mkv", "Film H264", replacing), None);
    }
}
