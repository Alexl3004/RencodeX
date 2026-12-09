//! Commande de vérification de l'espace disque avant un lot d'encodage.

use serde::{Deserialize, Serialize};
use sea_orm::{ColumnTrait, EntityTrait, QueryFilter, QueryOrder, QuerySelect};

use crate::db::conn;
use crate::entities::{encode_sessions, encoded_files, stats};
use crate::services::media::find_path_collisions;
use crate::services::disk_space::{
    build_report, default_ratio, estimate_ratio, estimate_ratio_same_settings, estimate_time,
    free_space_for_output, remaining_source_bytes, size_totals, BatchEstimate, DiskCheckJob, DiskCheckReport,
    EstimateJob, FileSample, JobSize, RatioEstimate, SessionSample, TimeEstimate, TimeSample,
    history_codec, HISTORY_FILES, HISTORY_SESSIONS, MIN_SAME_SETTINGS_FILES,
};

/// Lignes récentes de `encoded_files` (les plus récentes d'abord).
///
/// Toujours limitées au `codec` demandé : un fichier H.264 est nettement plus gros que son
/// équivalent HEVC, mélanger les deux fausserait taille et durée.
///
/// `settings = Some((crf, preset, mode))` : exactement ces réglages (dans ce codec).
/// `None` : tous les encodages (mode « encode ») de ce codec, réglages mélangés.
/// Alimentée par `db::record_encoded_file` à chaque fichier terminé.
async fn load_encoded_rows(codec: &str, settings: Option<(u32, &str, &str)>) -> Vec<encoded_files::Model> {
    let mut q = encoded_files::Entity::find().filter(encoded_files::Column::VideoCodec.eq(codec));
    q = match settings {
        Some((crf, preset, mode)) => q
            .filter(encoded_files::Column::Crf.eq(crf as i32))
            .filter(encoded_files::Column::Preset.eq(preset))
            .filter(encoded_files::Column::VideoMode.eq(mode)),
        None => q.filter(encoded_files::Column::VideoMode.eq("encode")),
    };
    match q
        .order_by_desc(encoded_files::Column::Id)
        .limit(HISTORY_FILES)
        .all(conn())
        .await
    {
        Ok(rows) => rows,
        Err(e) => {
            eprintln!("[disk] Lecture des fichiers encodés impossible : {e}");
            Vec::new()
        }
    }
}

fn to_file_samples(rows: &[encoded_files::Model]) -> Vec<FileSample> {
    rows.iter()
        .map(|f| FileSample { original_mb: f.original_mb, encoded_mb: f.encoded_mb })
        .collect()
}

fn to_time_samples(rows: &[encoded_files::Model]) -> Vec<TimeSample> {
    rows.iter()
        .map(|f| TimeSample { duration_s: f.duration_s, encode_secs: f.encode_secs })
        .collect()
}

/// Sessions d'encodage récentes (les plus récentes d'abord) dans ce `codec`, réglages mélangés :
/// repli quand `encoded_files` n'a pas assez de fichiers aux mêmes réglages.
/// Les sessions « mixed » (préréglages par fichier de codecs différents) n'en font partie d'aucun.
async fn load_session_samples(codec: &str) -> Vec<SessionSample> {
    let rows = encode_sessions::Entity::find()
        .filter(encode_sessions::Column::VideoCodec.eq(codec))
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
/// Ces compteurs mélangent tous les codecs : ils ne servent donc qu'au HEVC (le seul codec avant
/// l'ajout du H.264) ; pour H.264, mieux vaut ne pas estimer que d'annoncer une taille HEVC.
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

/// Ratio de taille et durée estimés pour un lot, d'après l'historique SQLite.
///
/// Un lot partage ses réglages (lus une fois dans les préférences) : le premier
/// job en mode encodage fait référence, y compris pour le codec : l'historique (fichiers,
/// sessions, temps) est limité à ce codec. Le mode copie vaut 1.0 en taille et
/// n'a pas de temps estimable. Partagé par `check_disk_space` (au lancement)
/// et `estimate_batch` (aperçu dans l'interface).
async fn compute_estimates(jobs: &[EstimateJob]) -> (Option<RatioEstimate>, Option<TimeEstimate>) {
    let reference = jobs
        .iter()
        .find(|j| j.video_mode != "copy" && !j.preset.is_empty());

    let codec = history_codec(reference.map_or("", |j| j.video_codec.as_str()));

    let (same_rows, all_rows) = match reference {
        Some(j) => {
            let same = load_encoded_rows(codec, Some((j.crf, j.preset.as_str(), j.video_mode.as_str()))).await;
            // Repli du temps : tout l'historique, seulement si trop peu de fichiers identiques.
            let all = if to_time_samples(&same)
                .iter()
                .filter(|t| t.duration_s > 0.0 && t.encode_secs > 0.0)
                .count()
                < MIN_SAME_SETTINGS_FILES
            {
                load_encoded_rows(codec, None).await
            } else {
                Vec::new()
            };
            (same, all)
        }
        None => (Vec::new(), Vec::new()),
    };

    // ── Taille ──────────────────────────────────────────────────────────────
    // 1. Fichiers aux mêmes réglages (même codec)  2. sessions récentes du codec  3. ratio global (HEVC seul)
    // 4. rien d'exploitable : valeur indicative d'après le codec et le CRF (jamais pour un lot en copie).
    let measured = match estimate_ratio_same_settings(&to_file_samples(&same_rows)) {
        Some(r) => Some(r),
        None => {
            let mut samples = load_session_samples(codec).await;
            if samples.is_empty() && codec == "hevc" {
                if let Some(s) = load_global_sample().await {
                    samples.push(s);
                }
            }
            estimate_ratio(&samples)
        }
    };
    let ratio = measured.or_else(|| reference.map(|j| default_ratio(codec, j.crf)));

    // ── Durée ───────────────────────────────────────────────────────────────
    let counted: Vec<&EstimateJob> = jobs
        .iter()
        .filter(|j| j.video_mode != "copy" && j.duration_secs.is_finite() && j.duration_secs > 0.0)
        .collect();
    let total_duration: f64 = counted.iter().map(|j| j.duration_secs).sum();
    let skipped = jobs.len() - counted.len();

    let time = estimate_time(&to_time_samples(&same_rows), total_duration, true, counted.len(), skipped)
        .or_else(|| {
            estimate_time(&to_time_samples(&all_rows), total_duration, false, counted.len(), skipped)
        });

    (ratio, time)
}

/// Aperçu du lot avant lancement : taille de sortie et durée estimées.
/// Pas d'accès disque : l'interface envoie tailles et durées qu'elle connaît déjà.
#[tauri::command]
pub async fn estimate_batch(jobs: Vec<EstimateJob>) -> Result<BatchEstimate, String> {
    let (ratio, time) = compute_estimates(&jobs).await;
    let (source_bytes, expected_bytes, worst_bytes) = size_totals(&jobs, ratio.as_ref());
    Ok(BatchEstimate { source_bytes, expected_bytes, worst_bytes, ratio, time })
}

/// Nom de fichier sans dossier, quel que soit le séparateur (`\\` ou `/`).
fn file_name_of(path: &str) -> String {
    path.rsplit(['\\', '/'])
        .next()
        .filter(|n| !n.is_empty())
        .unwrap_or(path)
        .to_string()
}

/// Estime l'espace nécessaire au lot et le compare à l'espace libre des
/// volumes écrits (bibliothèque en cas d'écriture directe, sinon sortie). Ne bloque jamais : c'est l'UI qui décide quoi faire
/// du verdict.
#[tauri::command]
pub async fn check_disk_space(jobs: Vec<DiskCheckJob>) -> Result<DiskCheckReport, String> {
    let est_jobs: Vec<EstimateJob> = jobs
        .iter()
        .map(|j| EstimateJob {
            size_mb: 0.0,
            video_mode: j.video_mode.clone(),
            crf: j.crf,
            preset: j.preset.clone(),
            video_codec: j.video_codec.clone(),
            duration_secs: j.duration_secs,
        })
        .collect();
    let (ratio, time) = compute_estimates(&est_jobs).await;

    // Métadonnées fichier + espace libre = I/O bloquantes (lecteur réseau…).
    let mut report = tokio::task::spawn_blocking(move || {
        let mut unreadable = 0usize;
        let mut unreadable_names: Vec<String> = Vec::new();
        let mut sizes: Vec<JobSize> = Vec::with_capacity(jobs.len());
        for j in &jobs {
            match std::fs::metadata(&j.input_path) {
                // Volume réellement écrit : la bibliothèque si l'encodage y écrit directement. En validation « après »,
                // la bibliothèque d'un autre volume est écrite AUSSI, à la validation de fin de lot : comptée en plus,
                // et en entier (le déplacement copie tout le fichier, même déjà encodé).
                // Pendant le lot, seule la part pas encore écrite compte : un fichier terminé n'ajoute plus rien ici.
                Ok(m) => {
                    let video_copy = j.video_mode == "copy";
                    let left = remaining_source_bytes(m.len(), j.written_fraction);
                    if left > 0 || m.len() == 0 {
                        sizes.push(JobSize { output_path: j.write_path(), source_bytes: left, video_copy });
                    }
                    if let Some(later) = j.later_write_path() {
                        sizes.push(JobSize { output_path: later, source_bytes: m.len(), video_copy });
                    }
                }
                Err(_) => {
                    unreadable += 1;
                    unreadable_names.push(file_name_of(&j.input_path));
                }
            }
        }
        let mut report = build_report(&sizes, ratio, free_space_for_output, unreadable);
        report.unreadable_names = unreadable_names;
        report
    })
    .await
    .map_err(|e| e.to_string())?;

    report.time = time;
    Ok(report)
}

/// Sortie d'un job, telle que l'interface la prévoit (aperçu avant lancement).
#[derive(Debug, Deserialize)]
pub struct CollisionCheckJob {
    pub job_id: String,
    pub output_path: String,
}

/// Job dont la sortie en écraserait une autre (miroir de `OutputCollision`).
#[derive(Debug, Serialize)]
pub struct CollisionReport {
    pub job_id: String,
    /// Un job précédent de la file vise déjà ce fichier de sortie.
    pub duplicate: bool,
    /// Le fichier de sortie existe déjà (run précédent, ou c'est la source elle-même).
    pub already_exists: bool,
}

/// Collisions de noms de sortie, pour prévenir AVANT le lancement. Lecture seule : les mêmes
/// règles que `start_encoding` (qui reste seul juge au lancement, selon la politique choisie).
/// État des dossiers de sortie du lot (revue avant encodage). Un dossier par entrée, sans doublon.
#[tauri::command]
pub async fn check_output_dirs(dirs: Vec<String>) -> Result<Vec<OutputDirReport>, String> {
    // Essai d'écriture réel sur chaque dossier : I/O bloquante (lecteur réseau…).
    tokio::task::spawn_blocking(move || {
        let mut seen = std::collections::HashSet::new();
        dirs.into_iter()
            .filter(|d| seen.insert(d.to_lowercase()))
            .map(|dir| {
                let status = crate::services::output_dir::check_dir(&dir);
                OutputDirReport { message: status.message().to_string(), blocks: status.blocks(), status, dir }
            })
            .collect::<Vec<_>>()
    })
    .await
    .map_err(|e| e.to_string())
}

/// État d'un dossier de sortie pour la revue avant encodage (`check_output_dirs`).
#[derive(serde::Serialize)]
pub struct OutputDirReport {
    pub dir: String,
    pub status: crate::services::output_dir::DirStatus,
    pub message: String,
    /// `true` = la sortie ne pourra pas être écrite (dossier invalide, introuvable ou protégé).
    pub blocks: bool,
}

#[tauri::command]
pub async fn check_output_collisions(jobs: Vec<CollisionCheckJob>) -> Result<Vec<CollisionReport>, String> {
    // `exists` = I/O bloquante (lecteur réseau…).
    tokio::task::spawn_blocking(move || {
        find_path_collisions(
            jobs.iter().map(|j| (j.job_id.as_str(), j.output_path.as_str())),
            |p| std::path::Path::new(p).exists(),
        )
        .into_iter()
        .map(|c| CollisionReport {
            job_id: c.job_id,
            duplicate: c.duplicate,
            already_exists: c.already_exists,
        })
        .collect::<Vec<_>>()
    })
    .await
    .map_err(|e| e.to_string())
}
