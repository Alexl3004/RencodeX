//! « Tester 30 s » : encode un extrait d'un fichier avec ses VRAIS arguments (`build_ffmpeg_args`,
//! même codec, CQ, vitesse, AQ, audio et sous-titres), pour juger l'image, la taille finale et la
//! vitesse avant de lancer le lot.
//!
//! L'extrait (30 s au milieu du fichier par défaut : on évite génériques et écrans noirs ; ou jusqu'à 3
//! passages de 10 s choisis, encodés un par un puis assemblés sans réencodage) est écrit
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
    /// Début du premier passage et durée totale de l'extrait (s).
    pub start_secs: f64,
    pub clip_secs: f64,
    /// Passages encodés, dans l'ordre de l'extrait (un seul par défaut).
    pub passes: Vec<SamplePass>,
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

/// Durée d'un passage quand plusieurs sont demandés (s) : 3 × 10 s = la durée d'un extrait unique.
pub const MULTI_PASS_SECS: f64 = 10.0;
/// Nombre maximal de passages.
pub const MAX_PASSES: usize = 3;

/// Un passage de l'extrait : début dans la source et durée (s).
#[derive(Serialize, Debug, Clone, Copy, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SamplePass {
    pub start_secs: f64,
    pub clip_secs: f64,
}

/// Passages à encoder. Aucun début demandé : un passage de 30 s au milieu (comportement par défaut).
/// Un seul : 30 s à partir de ce début. Plusieurs (3 au plus) : 10 s chacun, triés, bornés au fichier ;
/// un passage qui chevauche le précédent est décalé juste après lui. Un fichier trop court pour tous les
/// passages est pris en entier (un passage).
pub fn plan_passes(duration: f64, starts: Option<&[f64]>) -> Vec<SamplePass> {
    let single = |requested: Option<f64>| {
        let (start_secs, clip_secs) = clip_window(duration, requested);
        vec![SamplePass { start_secs, clip_secs }]
    };
    let mut wanted: Vec<f64> = starts.unwrap_or(&[]).iter().copied().filter(|s| s.is_finite()).collect();
    wanted.truncate(MAX_PASSES);
    match wanted.len() {
        0 => single(None),
        1 => single(Some(wanted[0])),
        n => {
            if !(duration.is_finite() && duration >= MULTI_PASS_SECS * n as f64) {
                return single(None);
            }
            wanted.sort_by(|a, b| a.total_cmp(b));
            let latest = duration - MULTI_PASS_SECS;
            let mut out: Vec<SamplePass> = Vec::with_capacity(n);
            for s in wanted {
                let mut start = s.clamp(0.0, latest);
                if let Some(prev) = out.last() {
                    start = start.max(prev.start_secs + prev.clip_secs);
                }
                if start > latest {
                    break;
                }
                out.push(SamplePass { start_secs: start, clip_secs: MULTI_PASS_SECS });
            }
            if out.is_empty() { single(None) } else { out }
        }
    }
}

/// Liste du démultiplexeur `concat` de FFmpeg (chemins entre apostrophes, apostrophes échappées).
pub fn concat_list(parts: &[PathBuf]) -> String {
    parts
        .iter()
        .map(|p| format!("file '{}'\n", p.to_string_lossy().replace('\'', "'\\''")))
        .collect()
}

/// Extrait du job. `starts` absent ou vide = 30 s au milieu du fichier ; sinon les débuts des passages voulus
/// (voir `plan_passes`). Événement `sample-encode-progress` `{ jobId, pct }` (0 à 100, tous passages confondus).
#[tauri::command]
pub async fn sample_encode(app: AppHandle, job: EncodeJob, starts: Option<Vec<f64>>) -> Result<SampleEncodeResult, String> {
    if crate::state::ENCODING.load(Ordering::Acquire) {
        return Err("Un encodage est en cours : lancez l'essai une fois le lot terminé.".into());
    }
    if RUNNING.swap(true, Ordering::AcqRel) {
        return Err("Un essai est déjà en cours.".into());
    }
    CANCEL.store(false, Ordering::Release);
    let result = run(&app, &job, starts.as_deref()).await;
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

/// Lance FFmpeg avec `args` jusqu'au bout (annulation et délai surveillés). `on_secs` reçoit la position encodée
/// (s) lue sur `-progress pipe:1` quand `progress` est vrai. Erreur = message prêt à afficher.
async fn run_ffmpeg(
    ffmpeg: &Path,
    args: &[String],
    started: Instant,
    progress: bool,
    on_secs: impl Fn(f64) + Send + 'static,
) -> Result<(), String> {
    let mut cmd = tokio::process::Command::new(ffmpeg);
    cmd.args(args)
        .stdin(std::process::Stdio::null())
        .stdout(if progress { std::process::Stdio::piped() } else { std::process::Stdio::null() })
        .stderr(std::process::Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW)
        .kill_on_drop(true);
    let mut child = cmd.spawn().map_err(|e| format!("Impossible de lancer FFmpeg : {e}"))?;

    let stdout = child.stdout.take();
    let reader = tokio::spawn(async move {
        let Some(stdout) = stdout else { return };
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if let Some(v) = line.strip_prefix("out_time_us=").or_else(|| line.strip_prefix("out_time_ms=")) {
                if let Ok(us) = v.trim().parse::<i64>() {
                    on_secs(us.max(0) as f64 / 1_000_000.0);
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
    let _ = reader.await;
    let stderr = errors.await.unwrap_or_default();

    let Some(status) = status else {
        return Err(if CANCEL.load(Ordering::Acquire) { "Essai annulé.".into() } else { "L'essai a dépassé 10 minutes et a été arrêté.".into() });
    };
    let status = status.map_err(|e| format!("FFmpeg s'est arrêté anormalement : {e}"))?;
    if status.success() {
        return Ok(());
    }
    let tail: Vec<&str> = stderr.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let tail = tail[tail.len().saturating_sub(4)..].join("\n");
    Err(if tail.is_empty() { "L'encodage de l'extrait a échoué.".into() } else { format!("L'encodage de l'extrait a échoué :\n{tail}") })
}

async fn run(app: &AppHandle, job: &EncodeJob, starts: Option<&[f64]>) -> Result<SampleEncodeResult, String> {
    let ffmpeg = crate::utils::ffmpeg_path();
    if !Path::new(&job.input_path).is_file() {
        return Err("Fichier source introuvable.".into());
    }

    clear_samples();
    let dir = samples_dir();
    std::fs::create_dir_all(&dir).map_err(|e| format!("Dossier temporaire inaccessible : {e}"))?;
    let ext = if job.container == "mp4" { "mp4" } else { "mkv" };
    let stem = Path::new(&job.input_path).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "extrait".into());
    let out = dir.join(format!("{stem} — extrait.{ext}"));

    let passes = plan_passes(job.duration_secs, starts);
    let total: f64 = passes.iter().map(|p| p.clip_secs).sum();
    let multi = passes.len() > 1;
    let parts: Vec<PathBuf> = if multi {
        (0..passes.len()).map(|i| dir.join(format!("{stem} — passage {}.{ext}", i + 1))).collect()
    } else {
        vec![out.clone()]
    };
    let cleanup = |files: &[PathBuf]| {
        for f in files {
            let _ = std::fs::remove_file(f);
        }
    };

    // Même conversion que l'encodage complet : sans elle, un vieux `.srt` ferait échouer l'essai.
    let (_utf8_files, utf8_job, _) = crate::services::subtitles::charset::prepare(job);
    let job = utf8_job.as_ref().unwrap_or(job);
    let caps_job = crate::services::media::nvenc_caps::prepare(&ffmpeg, job).await;
    let job = caps_job.as_ref().map_or(job, |(j, _)| j);

    let started = Instant::now();
    let last_pct = std::sync::Arc::new(std::sync::atomic::AtomicI64::new(-1));
    let mut done = 0.0;
    for (pass, part) in passes.iter().zip(&parts) {
        let sjob = sample_job(job, part);
        let (args, _) = build_ffmpeg_args(&sjob);
        let args = sample_args(&args, pass.start_secs, pass.clip_secs);
        let (app2, job_id, last, base, clip) = (app.clone(), job.job_id.clone(), last_pct.clone(), done, pass.clip_secs);
        // Progression globale : passages terminés + position dans le passage en cours ; 99 % au plus avant la fin.
        let res = run_ffmpeg(&ffmpeg, &args, started, true, move |secs| {
            let pct = ((base + secs.min(clip)) / total * 100.0).clamp(0.0, 99.0).round() as i64;
            if last.swap(pct, Ordering::AcqRel) != pct {
                let _ = app2.emit("sample-encode-progress", serde_json::json!({ "jobId": job_id, "pct": pct }));
            }
        })
        .await;
        if let Err(e) = res {
            tokio::time::sleep(Duration::from_millis(300)).await;
            cleanup(&parts);
            return Err(e);
        }
        done += pass.clip_secs;
    }

    // Plusieurs passages : assemblés sans réencodage (mêmes réglages partout → flux compatibles).
    if multi {
        let list = dir.join("passages.txt");
        let res = match std::fs::write(&list, concat_list(&parts)) {
            Err(e) => Err(format!("Dossier temporaire inaccessible : {e}")),
            Ok(()) => {
                let list_s = list.to_string_lossy().to_string();
                let out_s = out.to_string_lossy().to_string();
                let args: Vec<String> = [
                    "-hide_banner", "-nostdin", "-loglevel", "error", "-f", "concat", "-safe", "0",
                    "-i", list_s.as_str(), "-map", "0", "-c", "copy", "-y", out_s.as_str(),
                ]
                .iter()
                .map(|s| s.to_string())
                .collect();
                run_ffmpeg(&ffmpeg, &args, started, false, |_| {}).await
            }
        };
        cleanup(&parts);
        let _ = std::fs::remove_file(&list);
        if let Err(e) = res {
            let _ = std::fs::remove_file(&out);
            return Err(e);
        }
    }

    let encode_ms = started.elapsed().as_millis() as u64;
    let sample_bytes = std::fs::metadata(&out).map(|m| m.len()).unwrap_or(0);
    let source_bytes = std::fs::metadata(&job.input_path).map(|m| m.len()).unwrap_or(0);
    let duration = if job.duration_secs > 0.0 { job.duration_secs } else { total };
    let share = (total / duration).min(1.0);
    Ok(SampleEncodeResult {
        path: out.to_string_lossy().to_string(),
        start_secs: passes[0].start_secs,
        clip_secs: total,
        passes,
        sample_bytes,
        source_clip_bytes: (source_bytes as f64 * share).round() as u64,
        source_bytes,
        estimated_bytes: (sample_bytes as f64 / share).round() as u64,
        encode_ms,
        speed: if encode_ms > 0 { total / (encode_ms as f64 / 1000.0) } else { 0.0 },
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

    #[test]
    fn default_is_one_middle_pass() {
        assert_eq!(plan_passes(3600.0, None), vec![SamplePass { start_secs: 1785.0, clip_secs: 30.0 }]);
        assert_eq!(plan_passes(3600.0, Some(&[])), plan_passes(3600.0, None));
    }

    #[test]
    fn one_requested_start_gives_thirty_seconds() {
        assert_eq!(plan_passes(3600.0, Some(&[600.0])), vec![SamplePass { start_secs: 600.0, clip_secs: 30.0 }]);
    }

    #[test]
    fn several_starts_are_sorted_ten_seconds_each() {
        let p = plan_passes(1422.0, Some(&[1000.0, 300.0, 700.0]));
        assert_eq!(p.iter().map(|x| x.start_secs).collect::<Vec<_>>(), vec![300.0, 700.0, 1000.0]);
        assert!(p.iter().all(|x| x.clip_secs == 10.0));
    }

    #[test]
    fn overlapping_starts_are_pushed_after_the_previous_one() {
        let p = plan_passes(1422.0, Some(&[100.0, 104.0]));
        assert_eq!(p.iter().map(|x| x.start_secs).collect::<Vec<_>>(), vec![100.0, 110.0]);
    }

    #[test]
    fn starts_are_clamped_and_limited_to_three() {
        let p = plan_passes(600.0, Some(&[-5.0, 2000.0, 300.0, 400.0]));
        assert_eq!(p.iter().map(|x| x.start_secs).collect::<Vec<_>>(), vec![0.0, 300.0, 590.0]);
    }

    #[test]
    fn short_file_falls_back_to_one_pass() {
        assert_eq!(plan_passes(20.0, Some(&[1.0, 5.0, 9.0])), vec![SamplePass { start_secs: 0.0, clip_secs: 20.0 }]);
    }

    #[test]
    fn concat_list_quotes_paths() {
        let l = concat_list(&[PathBuf::from(r"C:\T\a.mkv"), PathBuf::from(r"C:\T\l'b.mkv")]);
        assert_eq!(l, "file 'C:\\T\\a.mkv'\nfile 'C:\\T\\l'\\''b.mkv'\n");
    }
}
