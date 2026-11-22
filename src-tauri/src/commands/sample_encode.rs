//! « Tester 30 s » : encode un extrait d'un fichier avec ses VRAIS arguments (`build_ffmpeg_args`,
//! même codec, CQ, vitesse, AQ, audio et sous-titres), pour juger l'image, la taille finale et la
//! vitesse avant de lancer le lot.
//!
//! L'extrait (30 s, au milieu du fichier par défaut : on évite génériques et écrans noirs) est écrit
//! dans `%TEMP%\rencodex-samples`, jamais à côté de la vraie sortie. Il est supprimé au test suivant,
//! à la fermeture de l'app et au démarrage (reste d'un plantage).
//!
//! Différences avec l'encodage réel, toutes neutres pour la vidéo :
//! - `-ss` avant CHAQUE entrée (le fichier principal est relu par piste décalée, les externes suivent
//!   le même point de départ) et `-t` sur la sortie ;
//! - chapitres retirés, coupes (Studio) ignorées, style des sous-titres non appliqué : ces trois-là
//!   exigent des fichiers préparés pour le fichier entier ;
//! - pièces jointes (polices, jaquette) retirées : leur taille fixe fausserait l'estimation.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};

use crate::models::EncodeJob;
use crate::services::media::build_ffmpeg_args;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// Durée de l'extrait (s).
pub const CLIP_SECS: f64 = 30.0;
/// Au-delà, le test est abandonné (pilote bloqué, source illisible…).
const TIMEOUT: Duration = Duration::from_secs(600);

static RUNNING: AtomicBool = AtomicBool::new(false);
static CANCEL: AtomicBool = AtomicBool::new(false);

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SampleEncodeResult {
    /// Chemin de l'extrait encodé.
    pub path: String,
    /// Début et durée réelle de l'extrait (s).
    pub start_secs: f64,
    pub clip_secs: f64,
    /// Taille de l'extrait encodé (octets).
    pub sample_bytes: u64,
    /// Taille estimée des mêmes secondes dans la source (taille × part de la durée).
    pub source_clip_bytes: u64,
    /// Taille du fichier source entier, et estimation du fichier complet encodé.
    pub source_bytes: u64,
    pub estimated_bytes: u64,
    /// Durée de l'encodage (ms) et vitesse en multiple du temps réel (30 s en 10 s → 3.0).
    pub encode_ms: u64,
    pub speed: f64,
}

/// Début de l'extrait : `requested` si fourni (borné au fichier), sinon centré au milieu.
/// Un fichier plus court que l'extrait est pris en entier, depuis 0.
pub fn clip_window(duration: f64, requested: Option<f64>) -> (f64, f64) {
    if !(duration.is_finite() && duration > 0.0) || duration <= CLIP_SECS {
        return (0.0, if duration.is_finite() && duration > 0.0 { duration } else { CLIP_SECS });
    }
    let latest = duration - CLIP_SECS;
    let start = match requested {
        Some(s) if s.is_finite() => s.clamp(0.0, latest),
        _ => (duration / 2.0 - CLIP_SECS / 2.0).clamp(0.0, latest),
    };
    (start, CLIP_SECS)
}

/// Job adapté à l'extrait : sortie temporaire, sans chapitres, coupes, style de sous-titres ni pièces jointes.
pub fn sample_job(job: &EncodeJob, out: &Path) -> EncodeJob {
    let mut j = job.clone();
    j.output_path = out.to_string_lossy().to_string();
    j.chapters_mode = "remove".into();
    j.custom_chapters = None;
    j.cuts.clear();
    j.cut_subs.clear();
    j.styled_subs.clear();
    j.subtitle_style = None;
    // Pièces jointes (polices, jaquette) : taille fixe, qui fausserait l'estimation une fois multipliée par la durée.
    j.attachments_mode = "remove".into();
    j
}

/// Arguments de l'extrait : ceux du job, avec `-ss <début>` devant chaque `-i` et `-t <durée>`
/// juste avant le chemin de sortie (dernier argument).
pub fn sample_args(args: &[String], start: f64, clip: f64) -> Vec<String> {
    let ss = format!("{start:.3}");
    let mut out = Vec::with_capacity(args.len() + 16);
    let last = args.len().saturating_sub(1);
    for (i, a) in args.iter().enumerate() {
        if a == "-i" && start > 0.0 {
            out.push("-ss".into());
            out.push(ss.clone());
        }
        if i == last {
            out.push("-t".into());
            out.push(format!("{clip:.3}"));
        }
        out.push(a.clone());
    }
    out
}

fn samples_dir() -> PathBuf {
    std::env::temp_dir().join("rencodex-samples")
}

/// Supprime les extraits précédents (fichiers seulement ; le dossier reste).
fn clear_samples() {
    if let Ok(entries) = std::fs::read_dir(samples_dir()) {
        for e in entries.flatten() {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

/// Fermeture de l'app / démarrage : arrête un test en cours et supprime les extraits.
pub fn cleanup() {
    if RUNNING.load(Ordering::Acquire) {
        CANCEL.store(true, Ordering::Release);
    }
    clear_samples();
}

/// Extrait de 30 s du job. `start_secs` absent = milieu du fichier. Événement
/// `sample-encode-progress` `{ jobId, pct }` (0 à 100) pendant l'encodage.
#[tauri::command]
pub async fn sample_encode(app: AppHandle, job: EncodeJob, start_secs: Option<f64>) -> Result<SampleEncodeResult, String> {
    if crate::state::ENCODING.load(Ordering::Acquire) {
        return Err("Un encodage est en cours : lancez l'essai une fois le lot terminé.".into());
    }
    if RUNNING.swap(true, Ordering::AcqRel) {
        return Err("Un essai est déjà en cours.".into());
    }
    CANCEL.store(false, Ordering::Release);
    let result = run(&app, &job, start_secs).await;
    RUNNING.store(false, Ordering::Release);
    result
}

/// Arrête le test en cours (l'extrait partiel est supprimé).
#[tauri::command]
pub fn cancel_sample_encode() {
    if RUNNING.load(Ordering::Acquire) {
        CANCEL.store(true, Ordering::Release);
    }
}

/// Ouvre l'extrait dans le lecteur par défaut de Windows. Seuls les fichiers du dossier des extraits sont acceptés.
#[tauri::command]
pub fn open_sample_encode(path: String) -> Result<(), String> {
    let file = PathBuf::from(&path);
    let inside = file.parent().is_some_and(|p| p == samples_dir()) && file.is_file();
    if !inside {
        return Err("Extrait introuvable : relancez l'essai.".into());
    }
    std::process::Command::new("explorer.exe")
        .arg(&file)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Impossible d'ouvrir l'extrait : {e}"))
}

async fn run(app: &AppHandle, job: &EncodeJob, start_secs: Option<f64>) -> Result<SampleEncodeResult, String> {
    let ffmpeg = crate::utils::ffmpeg_path();
    if !Path::new(&job.input_path).is_file() {
        return Err("Fichier source introuvable.".into());
    }

    clear_samples();
    let dir = samples_dir();
    std::fs::create_dir_all(&dir).map_err(|e| format!("Dossier temporaire inaccessible : {e}"))?;
    let ext = if job.container == "mp4" { "mp4" } else { "mkv" };
    let stem = Path::new(&job.input_path).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "extrait".into());
    let out = dir.join(format!("{stem} — extrait 30 s.{ext}"));

    let (start, clip) = clip_window(job.duration_secs, start_secs);
    let sjob = sample_job(job, &out);
    let (args, _) = build_ffmpeg_args(&sjob);
    let args = sample_args(&args, start, clip);

    let mut cmd = tokio::process::Command::new(&ffmpeg);
    cmd.args(&args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW)
        .kill_on_drop(true);
    let started = Instant::now();
    let mut child = cmd.spawn().map_err(|e| format!("Impossible de lancer FFmpeg : {e}"))?;

    // Progression (`-progress pipe:1` est déjà dans les arguments) : `out_time_us=…` en microsecondes.
    let stdout = child.stdout.take();
    let app2 = app.clone();
    let job_id = job.job_id.clone();
    let progress = tokio::spawn(async move {
        let Some(stdout) = stdout else { return };
        let mut lines = BufReader::new(stdout).lines();
        let mut last = -1i64;
        while let Ok(Some(line)) = lines.next_line().await {
            if let Some(v) = line.strip_prefix("out_time_us=").or_else(|| line.strip_prefix("out_time_ms=")) {
                if let Ok(us) = v.trim().parse::<i64>() {
                    let pct = ((us as f64 / 1_000_000.0) / clip * 100.0).clamp(0.0, 100.0).round() as i64;
                    if pct != last {
                        last = pct;
                        let _ = app2.emit("sample-encode-progress", serde_json::json!({ "jobId": job_id, "pct": pct }));
                    }
                }
            }
        }
    });
    let stderr = child.stderr.take();
    let errors = tokio::spawn(async move {
        let mut buf = Vec::new();
        if let Some(mut s) = stderr { let _ = s.read_to_end(&mut buf).await; }
        String::from_utf8_lossy(&buf).to_string()
    });

    let status = loop {
        tokio::select! {
            st = child.wait() => break Some(st),
            _ = tokio::time::sleep(Duration::from_millis(200)) => {
                if CANCEL.load(Ordering::Acquire) || started.elapsed() > TIMEOUT {
                    let _ = child.kill().await;
                    break None;
                }
            }
        }
    };
    let _ = progress.await;
    let stderr = errors.await.unwrap_or_default();

    let Some(status) = status else {
        tokio::time::sleep(Duration::from_millis(300)).await;
        let _ = std::fs::remove_file(&out);
        return Err(if CANCEL.load(Ordering::Acquire) { "Essai annulé.".into() } else { "L'essai a dépassé 10 minutes et a été arrêté.".into() });
    };
    let status = status.map_err(|e| format!("FFmpeg s'est arrêté anormalement : {e}"))?;
    if !status.success() {
        let _ = std::fs::remove_file(&out);
        let tail: Vec<&str> = stderr.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
        let tail = tail[tail.len().saturating_sub(4)..].join("\n");
        return Err(if tail.is_empty() { "L'encodage de l'extrait a échoué.".into() } else { format!("L'encodage de l'extrait a échoué :\n{tail}") });
    }

    let encode_ms = started.elapsed().as_millis() as u64;
    let sample_bytes = std::fs::metadata(&out).map(|m| m.len()).unwrap_or(0);
    let source_bytes = std::fs::metadata(&job.input_path).map(|m| m.len()).unwrap_or(0);
    let duration = if job.duration_secs > 0.0 { job.duration_secs } else { clip };
    let share = (clip / duration).min(1.0);
    Ok(SampleEncodeResult {
        path: out.to_string_lossy().to_string(),
        start_secs: start,
        clip_secs: clip,
        sample_bytes,
        source_clip_bytes: (source_bytes as f64 * share).round() as u64,
        source_bytes,
        estimated_bytes: (sample_bytes as f64 / share).round() as u64,
        encode_ms,
        speed: if encode_ms > 0 { clip / (encode_ms as f64 / 1000.0) } else { 0.0 },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(v: &[&str]) -> Vec<String> { v.iter().map(|x| x.to_string()).collect() }

    #[test]
    fn window_centres_the_clip() {
        assert_eq!(clip_window(3600.0, None), (1785.0, 30.0));
    }

    #[test]
    fn window_clamps_requested_start() {
        assert_eq!(clip_window(100.0, Some(90.0)), (70.0, 30.0));
        assert_eq!(clip_window(100.0, Some(-5.0)), (0.0, 30.0));
    }

    #[test]
    fn short_file_is_taken_whole() {
        assert_eq!(clip_window(12.0, None), (0.0, 12.0));
        assert_eq!(clip_window(0.0, None), (0.0, 30.0));
    }

    #[test]
    fn seek_before_every_input_and_duration_before_output() {
        let args = s(&["-i", "a.mkv", "-itsoffset", "0.5", "-i", "a.mkv", "-map", "0:v:0", "-y", "out.mkv"]);
        assert_eq!(
            sample_args(&args, 60.0, 30.0),
            s(&["-ss", "60.000", "-i", "a.mkv", "-itsoffset", "0.5", "-ss", "60.000", "-i", "a.mkv",
                "-map", "0:v:0", "-y", "-t", "30.000", "out.mkv"])
        );
    }

    #[test]
    fn no_seek_from_the_start() {
        let args = s(&["-i", "a.mkv", "out.mkv"]);
        assert_eq!(sample_args(&args, 0.0, 12.0), s(&["-i", "a.mkv", "-t", "12.000", "out.mkv"]));
    }
}
