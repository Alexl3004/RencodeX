//! État global d'une session d'encodage : ouverture, fermeture et résumé final, plus l'événement de fin de
//! fichier envoyé à l'interface.

use std::sync::atomic::Ordering;
use std::time::Instant;

use tauri::{AppHandle, Emitter};

use crate::models::{EncodeJob, EncodeSummary, FileResult, FileStatus, MachineSummary};
use crate::state::{
    CANCEL, CHILD_PID, ENCODING, FILE_INDEX, FILE_TOTAL, PAUSE, PERCENT, REMAINING, SKIP, SPEED, lock_meta,
    store_f64,
};
use crate::utils::filename_of;

/// Ouvre la session. Ordre délibéré : ENCODING=true en dernier pour qu'un snapshot concurrent voie un état
/// déjà cohérent.
pub(super) fn begin(jobs: &[EncodeJob]) {
    CANCEL.store(false, Ordering::Relaxed);
    SKIP.store(false, Ordering::Relaxed);
    // PAUSE n'a pas besoin d'être réinitialisé ici : kill_ffmpeg_process
    // et resume_ffmpeg_process le gèrent, mais on le remet par sécurité.
    PAUSE.store(false, Ordering::Relaxed);
    crate::state::drop_pause_request(); // une pause demandée à la fin du lot précédent ne vise pas celui-ci
    CHILD_PID.store(u32::MAX, Ordering::Relaxed);
    FILE_TOTAL.store(jobs.len(), Ordering::Relaxed);
    FILE_INDEX.store(0, Ordering::Relaxed);
    store_f64(&PERCENT, 0.0);
    store_f64(&SPEED, 0.0);
    store_f64(&REMAINING, 0.0);
    store_f64(&crate::state::DONE_ORIGINAL_MB, 0.0);
    store_f64(&crate::state::DONE_ENCODED_MB, 0.0);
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

/// Ferme la session — même ordre que l'ouverture : ENCODING=false en dernier.
pub(super) fn end() {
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

/// Totaux du lot. Seuls les fichiers réussis comptent : une erreur, une annulation ou un saut n'a pas de
/// sortie, et une sortie supprimée par le garde-fou taille ne doit pas gonfler le gain.
pub(super) fn summarize(results: Vec<FileResult>, start_all: crate::state::WorkClock, machine: MachineSummary) -> EncodeSummary {
    let counted = |r: &&FileResult| r.usable() && !r.size_guard.as_ref().is_some_and(|h| h.discarded);
    // `fold` depuis 0.0 et non `sum()` : la somme vide d'un f64 vaut -0.0 (affiché « -0,0 Mo »).
    let total_original: f64 = results.iter().filter(counted).fold(0.0, |a, r| a + r.original_mb);
    let total_encoded: f64 = results.iter().filter(counted).fold(0.0, |a, r| a + r.encoded_mb);
    let scores: Vec<f32> = results.iter().filter_map(|r| r.quality_score).collect();
    let quality_score = crate::services::quality::mean_score(&scores);
    let quality_metric = results.iter().find_map(|r| r.quality_score.and(r.quality_metric.clone()));
    EncodeSummary {
        files: results,
        total_original_mb: total_original,
        total_encoded_mb: total_encoded,
        total_secs: start_all.elapsed().as_secs_f64(),
        quality_metric,
        quality_score,
        machine: Some(machine),
    }
}

/// Événement `encode-file-done` d'un fichier passé par FFmpeg : statut « ok », « skipped », « cancelled » ou « error »
/// (message d'erreur seulement pour « error »).
pub(super) fn emit_file_done(app: &AppHandle, idx: usize, result: &FileResult, output_path: &str) {
    let status = match result.status {
        FileStatus::Ok => "ok",
        FileStatus::Skipped => "skipped",
        FileStatus::Cancelled => "cancelled",
        FileStatus::Error => "error",
    };
    let error_msg = match result.status {
        FileStatus::Error => serde_json::Value::String(result.error_msg.clone().unwrap_or_default()),
        FileStatus::Ok | FileStatus::Cancelled | FileStatus::Skipped => serde_json::Value::Null,
    };
    let _ = app.emit("encode-file-done", serde_json::json!({
        "job_id":      result.job_id,
        "index":       idx,
        "path":        result.path,
        // Sortie réelle (déjà renumérotée si la sortie existait) : « Ouvrir la destination » de l'inspecteur.
        "output_path": output_path,
        "name":        result.name,
        "status":      status,
        "original_mb": result.original_mb,
        "encoded_mb":  result.encoded_mb,
        "encode_secs": result.encode_secs,
        "verify":      result.verify,
        "size_guard":  result.size_guard,
        "source_action": result.source_action,
        "library_sort":  result.library_sort,
        "quality_metric": result.quality_metric,
        "quality_score":  result.quality_score,
        "error_msg":   error_msg,
    }));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{VerifyReport, VerifyStatus};

    fn result(name: &str, encoded_mb: f64, verify: Option<VerifyStatus>) -> FileResult {
        FileResult {
            job_id: name.into(), path: name.into(), name: name.into(), status: FileStatus::Ok,
            original_mb: 100.0, encoded_mb, duration_secs: 60.0, encode_secs: 6.0, error_msg: None,
            verify: verify.map(|status| VerifyReport { status, checks: vec![] }),
            size_guard: None, source_action: None, library_sort: None, quality_metric: None, quality_score: None,
        }
    }

    /// ALE-145 : une sortie coupée n'est ni une réussite ni une économie.
    #[test]
    fn suspect_output_is_out_of_the_totals() {
        let files = vec![
            result("bon", 50.0, None),
            result("averti", 40.0, Some(VerifyStatus::Warning)),
            result("coupe", 1.0, Some(VerifyStatus::Failed)),
        ];
        assert_eq!(files.iter().map(FileResult::usable).collect::<Vec<_>>(), [true, true, false]);
        let s = summarize(files, crate::state::WorkClock::start(), MachineSummary::default());
        assert_eq!((s.total_original_mb, s.total_encoded_mb), (200.0, 90.0));
        assert_eq!(s.files.len(), 3);
    }
}
