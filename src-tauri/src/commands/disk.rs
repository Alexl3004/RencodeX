//! Commande de vérification de l'espace disque avant un lot d'encodage.

use serde::{Deserialize, Serialize};
use sea_orm::{ColumnTrait, EntityTrait, QueryFilter, QueryOrder, QuerySelect};

use crate::db::conn;
use crate::entities::{encode_sessions, encoded_files, stats};
use crate::services::media::find_path_collisions;
use crate::services::disk_space::{
    build_report, combine_ratios, combine_times, default_ratio, estimate_ratio, estimate_ratio_at_crf, estimate_ratio_same_settings, low_gain_ratio, estimate_time,
    fill_capacities, free_space_for_output, remaining_source_bytes, size_totals, BatchEstimate, DiskCheckJob, DiskCheckReport,
    EstimateJob, FileSample, JobSize, RatioEstimate, SessionSample, TimeEstimate, TimeSample,
    history_codec, HISTORY_FILES, HISTORY_SESSIONS,
};

/// Lignes récentes de `encoded_files` (les plus récentes d'abord).
///
/// Toujours limitées au `codec` demandé : un fichier H.264 est nettement plus gros que son
/// équivalent HEVC, mélanger les deux fausserait taille et durée.
///
/// `settings = Some((crf, preset, mode))` : exactement ces réglages (dans ce codec).
/// `None` : tous les encodages (mode « encode ») de ce codec, réglages mélangés.
/// `compact = Some(true)` : sources déjà compactes seulement ; `Some(false)` : toutes les autres, y compris
/// les fichiers encodés avant que cette information soit enregistrée.
/// Alimentée par `db::record_encoded_file` à chaque fichier terminé.
async fn load_encoded_rows(codec: &str, settings: Option<(u32, &str, &str)>, compact: Option<bool>) -> Vec<encoded_files::Model> {
    let mut q = encoded_files::Entity::find().filter(encoded_files::Column::VideoCodec.eq(codec));
    q = match settings {
        Some((crf, preset, mode)) => q
            .filter(encoded_files::Column::Crf.eq(crf as i32))
            .filter(encoded_files::Column::Preset.eq(preset))
            .filter(encoded_files::Column::VideoMode.eq(mode)),
        None => q.filter(encoded_files::Column::VideoMode.eq("encode")),
    };
    q = match compact {
        Some(true) => q.filter(encoded_files::Column::SourceCompact.eq(1)),
        Some(false) => q.filter(encoded_files::Column::SourceCompact.is_null().or(encoded_files::Column::SourceCompact.eq(0))),
        None => q,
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

/// Estimations d'un lot : un ratio par job (même ordre que le lot), un ratio de repli et la durée totale.
struct BatchHistory {
    /// `None` : job en copie, ou réglages sans aucune estimation possible.
    per_job: Vec<Option<RatioEstimate>>,
    /// Lot sans aucun job encodé : ce que dit l'historique, pour l'affichage.
    fallback: Option<RatioEstimate>,
    time: Option<TimeEstimate>,
}

/// Ce qui détermine l'estimation : codec, CRF, preset, mode vidéo, source déjà compacte.
type SettingsKey<'a> = (&'static str, u32, &'a str, &'a str, bool);

/// Ratio de taille à ce CRF, `same_rows` étant les fichiers déjà encodés avec les mêmes réglages.
///
/// 1. Fichiers récents du codec, ramenés à ce CRF  2. sessions récentes du codec  3. ratio global (HEVC seul).
async fn measured_ratio(codec: &str, crf: u32, same_rows: &[encoded_files::Model]) -> Option<RatioEstimate> {
    let rows = load_encoded_rows(codec, None, Some(false)).await;
    let samples: Vec<(FileSample, u32)> = to_file_samples(&rows).into_iter().zip(rows.iter().map(|r| r.crf.max(0) as u32)).collect();
    let same = rows.iter().filter(|r| same_rows.iter().any(|s| s.id == r.id)).count();
    if let Some(r) = estimate_ratio_at_crf(&samples, crf, same) {
        return Some(r);
    }
    let mut samples = load_session_samples(codec).await;
    if samples.is_empty() && codec == "hevc" {
        samples.extend(load_global_sample().await);
    }
    estimate_ratio(&samples)
}

/// Ratios de taille et durée estimés pour un lot, d'après l'historique SQLite.
///
/// Les fichiers d'un lot peuvent avoir des réglages différents (préréglage ou réglages propres) :
/// chaque groupe de réglages identiques est estimé à part, sur l'historique de son codec. Le mode
/// copie vaut 1.0 en taille et n'a pas de temps estimable. Partagé par `check_disk_space` (au
/// lancement) et `estimate_batch` (aperçu dans l'interface).
async fn compute_estimates(jobs: &[EstimateJob]) -> BatchHistory {
    let mut groups: Vec<(SettingsKey, Vec<usize>)> = Vec::new();
    for (i, j) in jobs.iter().enumerate().filter(|(_, j)| j.video_mode != "copy") {
        let key = (history_codec(&j.video_codec), j.crf, j.preset.as_str(), j.video_mode.as_str(), j.source_compact);
        match groups.iter_mut().find(|(k, _)| *k == key) {
            Some((_, members)) => members.push(i),
            None => groups.push((key, vec![i])),
        }
    }

    let mut per_job = vec![None; jobs.len()];
    let mut times: Vec<(Option<TimeEstimate>, f64)> = Vec::new();
    let mut counted = 0usize;
    for ((codec, crf, preset, mode, compact), members) in &groups {
        let settings = Some((*crf, *preset, *mode));
        let same_source = load_encoded_rows(codec, settings, Some(*compact)).await;

        // Source déjà compacte : seuls des fichiers du même genre renseignent, sinon « gain faible ».
        // Autres sources, rien d'exploitable dans l'historique : valeur indicative d'après le codec et le CRF.
        let ratio = if *compact {
            estimate_ratio_same_settings(&to_file_samples(&same_source)).or_else(|| Some(low_gain_ratio(codec)))
        } else {
            measured_ratio(codec, *crf, &same_source).await
                .or_else(|| (!preset.is_empty()).then(|| default_ratio(codec, *crf)))
        };
        for &i in members {
            per_job[i] = ratio.clone();
        }

        let durations: Vec<f64> = members
            .iter()
            .map(|&i| jobs[i].duration_secs)
            .filter(|d| d.is_finite() && *d > 0.0)
            .collect();
        if durations.is_empty() {
            continue;
        }
        counted += durations.len();
        let total: f64 = durations.iter().sum();
        // Repli du temps : tout l'historique du codec, seulement si trop peu de fichiers identiques.
        // La vitesse ne dépend pas du poids de la source : toutes les sources comptent.
        let same_rows = load_encoded_rows(codec, settings, None).await;
        let time = match estimate_time(&to_time_samples(&same_rows), total, true, durations.len(), 0) {
            Some(t) => Some(t),
            None => estimate_time(&to_time_samples(&load_encoded_rows(codec, None, None).await), total, false, durations.len(), 0),
        };
        times.push((time, total));
    }

    let fallback = if groups.is_empty() { measured_ratio("hevc", 0, &[]).await } else { None };
    BatchHistory { per_job, fallback, time: combine_times(&times, counted, jobs.len() - counted) }
}

/// Aperçu du lot avant lancement : taille de sortie et durée estimées.
/// Pas d'accès disque : l'interface envoie tailles et durées qu'elle connaît déjà.
#[tauri::command]
pub async fn estimate_batch(jobs: Vec<EstimateJob>) -> Result<BatchEstimate, String> {
    let BatchHistory { mut per_job, fallback, time } = compute_estimates(&jobs).await;
    for (ratio, job) in per_job.iter_mut().zip(&jobs) {
        if let Some(measured) = job.measured_ratio() {
            *ratio = Some(measured);
        }
    }
    let low_gain_jobs = per_job.iter().flatten().filter(|r| r.low_gain).count();
    let parts: Vec<(RatioEstimate, f64)> = per_job
        .into_iter()
        .zip(&jobs)
        .filter_map(|(r, j)| r.map(|r| (r, if j.size_mb.is_finite() { j.size_mb.max(0.0) } else { 0.0 })))
        .collect();
    let ratio = combine_ratios(&parts).or(fallback);
    let (source_bytes, expected_bytes, worst_bytes) = size_totals(&jobs, ratio.as_ref());
    Ok(BatchEstimate { source_bytes, expected_bytes, worst_bytes, ratio, time, low_gain_jobs })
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
            source_compact: j.source_compact,
            measured_mb: None,
        })
        .collect();
    let BatchHistory { per_job, fallback, time } = compute_estimates(&est_jobs).await;

    // Métadonnées fichier + espace libre = I/O bloquantes (lecteur réseau…).
    let mut report = tokio::task::spawn_blocking(move || {
        let mut unreadable = 0usize;
        let mut unreadable_names: Vec<String> = Vec::new();
        let mut sizes: Vec<JobSize> = Vec::with_capacity(jobs.len());
        for (j, ratio) in jobs.iter().zip(per_job) {
            match std::fs::metadata(&j.input_path) {
                // Volume réellement écrit : la bibliothèque si l'encodage y écrit directement. En validation « après »,
                // la bibliothèque d'un autre volume est écrite AUSSI, à la validation de fin de lot : comptée en plus,
                // et en entier (le déplacement copie tout le fichier, même déjà encodé).
                // Pendant le lot, seule la part pas encore écrite compte : un fichier terminé n'ajoute plus rien ici.
                Ok(m) => {
                    let video_copy = j.video_mode == "copy";
                    let left = remaining_source_bytes(m.len(), j.written_fraction);
                    if left > 0 || m.len() == 0 {
                        sizes.push(JobSize { output_path: j.write_path(), source_bytes: left, video_copy, ratio: ratio.clone() });
                    }
                    if let Some(later) = j.later_write_path() {
                        sizes.push(JobSize { output_path: later, source_bytes: m.len(), video_copy, ratio });
                    }
                }
                Err(_) => {
                    unreadable += 1;
                    unreadable_names.push(file_name_of(&j.input_path));
                }
            }
        }
        let mut report = build_report(&sizes, fallback, free_space_for_output, unreadable);
        fill_capacities(&mut report);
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
