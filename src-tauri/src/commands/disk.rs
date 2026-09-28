//! Commande de vérification de l'espace disque avant un lot d'encodage.

use sea_orm::{ColumnTrait, EntityTrait, QueryFilter, QueryOrder, QuerySelect};

use crate::db::conn;
use crate::entities::{encode_sessions, encoded_files, stats};
use crate::services::disk_space::{
    build_report, estimate_ratio, estimate_ratio_same_settings, free_space_for_output,
    DiskCheckJob, DiskCheckReport, FileSample, JobSize, SessionSample, HISTORY_FILES,
    HISTORY_SESSIONS,
};

/// Fichiers récents encodés avec exactement ces réglages (CRF, preset, mode vidéo).
///
/// Alimentée par `db::record_encoded_file` à chaque fichier terminé.
async fn load_file_samples(crf: u32, preset: &str, video_mode: &str) -> Vec<FileSample> {
    let rows = encoded_files::Entity::find()
        .filter(encoded_files::Column::Crf.eq(crf as i32))
        .filter(encoded_files::Column::Preset.eq(preset))
        .filter(encoded_files::Column::VideoMode.eq(video_mode))
        .order_by_desc(encoded_files::Column::Id)
        .limit(HISTORY_FILES)
        .all(conn())
        .await;

    match rows {
        Ok(rows) => rows
            .into_iter()
            .map(|f| FileSample { original_mb: f.original_mb, encoded_mb: f.encoded_mb })
            .collect(),
        Err(e) => {
            eprintln!("[disk] Lecture des fichiers encodés impossible : {e}");
            Vec::new()
        }
    }
}

/// Sessions d'encodage récentes (les plus récentes d'abord), réglages mélangés :
/// repli quand `encoded_files` n'a pas assez de fichiers aux mêmes réglages.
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
    // 1. Fichiers déjà encodés avec les mêmes réglages que le lot. Un lot partage
    //    les réglages (lus une fois dans les préférences) : le premier job en
    //    mode encodage fait référence. Le mode copie vaut 1.0, sans historique.
    let same_settings = match jobs
        .iter()
        .find(|j| j.video_mode != "copy" && !j.preset.is_empty())
    {
        Some(j) => {
            let files = load_file_samples(j.crf, &j.preset, &j.video_mode).await;
            estimate_ratio_same_settings(&files)
        }
        None => None,
    };

    // 2. Repli : sessions récentes (réglages mélangés), puis ratio global.
    let ratio = match same_settings {
        Some(r) => Some(r),
        None => {
            let mut samples = load_session_samples().await;
            if samples.is_empty() {
                if let Some(s) = load_global_sample().await {
                    samples.push(s);
                }
            }
            estimate_ratio(&samples)
        }
    };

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