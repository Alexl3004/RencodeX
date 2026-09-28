//! Commande de vérification de l'espace disque avant un lot d'encodage.

use sea_orm::{EntityTrait, QueryOrder, QuerySelect};

use crate::db::conn;
use crate::entities::{encode_sessions, stats};
use crate::services::disk_space::{
    build_report, estimate_ratio, free_space_for_output, DiskCheckJob, DiskCheckReport, JobSize,
    SessionSample, HISTORY_SESSIONS,
};

/// Sessions d'encodage récentes (les plus récentes d'abord).
///
/// NB : la table `encoded_files` (détail par fichier) n'est jamais alimentée
/// par l'application ; `encode_sessions` est l'historique réellement exploitable.
async fn load_session_samples() -> Vec<SessionSample> {
    let rows = encode_sessions::Entity::find()
        .order_by_desc(encode_sessions::Column::Id)
        .limit(HISTORY_SESSIONS)
        .all(conn())
        .await;

    match rows {
        Ok(rows) => rows
            .into_iter()
            .map(|s| SessionSample {
                files: s.files.max(0) as u32,
                gain_pct: s.ratio_pct,
            })
            .collect(),
        Err(e) => {
            eprintln!("[disk] Lecture des sessions impossible : {e}");
            Vec::new()
        }
    }
}

/// Repli : ratio global déduit des compteurs cumulés (`stats`), utile si la
/// table des sessions est vide alors que des fichiers ont déjà été encodés.
async fn load_global_sample() -> Option<SessionSample> {
    let row = stats::Entity::find_by_id(1).one(conn()).await.ok()??;
    if row.total_original_mb <= 0.0 || row.total_encoded_mb <= 0.0 {
        return None;
    }
    Some(SessionSample {
        files: row.total_files.max(1) as u32,
        gain_pct: (1.0 - row.total_encoded_mb / row.total_original_mb) * 100.0,
    })
}

/// Estime l'espace nécessaire au lot et le compare à l'espace libre des
/// volumes de sortie. Ne bloque jamais : c'est l'UI qui décide quoi faire
/// du verdict.
#[tauri::command]
pub async fn check_disk_space(jobs: Vec<DiskCheckJob>) -> Result<DiskCheckReport, String> {
    let mut samples = load_session_samples().await;
    if samples.is_empty() {
        if let Some(s) = load_global_sample().await {
            samples.push(s);
        }
    }
    let ratio = estimate_ratio(&samples);

    // Métadonnées fichier + espace libre = I/O bloquantes (lecteur réseau…).
    tokio::task::spawn_blocking(move || {
        let mut unreadable = 0usize;
        let mut sizes: Vec<JobSize> = Vec::with_capacity(jobs.len());
        for j in &jobs {
            match std::fs::metadata(&j.input_path) {
                Ok(m) => sizes.push(JobSize {
                    output_path: j.output_path.clone(),
                    source_bytes: m.len(),
                    video_copy: j.video_mode == "copy",
                }),
                Err(_) => unreadable += 1,
            }
        }
        build_report(&sizes, ratio, free_space_for_output, unreadable)
    })
    .await
    .map_err(|e| e.to_string())
}
