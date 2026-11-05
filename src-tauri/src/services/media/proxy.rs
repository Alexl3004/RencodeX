//! Proxy de lecture : 3 extraits H.264 + AAC (début / milieu / fin) pour caler un sous-titre sur un fichier que la
//! WebView ne sait pas lire. Cache disque `config_dir()/RenCodeX/proxy_cache/<clé>/` réutilisé entre deux ouvertures.
//!
//! - Écriture en `.part` puis renommage (comme `extraction.rs`). Annulation : `CancellationToken` → `child.kill()`.
//! - `t_start_ms` est la position de l'extrait DANS le fichier d'origine, sans `start_time` : l'ajout de
//!   `start_time` se fait côté front (`playbackModel.ts`), où la sonde est connue.
//! - Nettoyage au démarrage : tous les `.part` + les dossiers de plus de 24 h.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio_util::sync::CancellationToken;

/// Durée d'un extrait (2 min 30).
pub const EXTRACT_MS: u64 = 150_000;
/// Au-delà de cette durée de cache, un dossier est supprimé au démarrage.
pub const CACHE_MAX_AGE: Duration = Duration::from_secs(24 * 3600);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ProxyExtract {
    pub index: u32,
    pub path: String,
    pub t_start_ms: u64,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProxyProgress {
    /// "extract" | "finalize"
    pub phase: &'static str,
    pub extract_index: u32,
    pub percent: f32,
}

#[derive(Debug)]
pub enum ProxyError {
    Cancelled,
    Spawn(String),
    Ffmpeg(String),
    Io(String),
}

impl std::fmt::Display for ProxyError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Cancelled => write!(f, "Génération annulée."),
            Self::Spawn(e) => write!(f, "ffmpeg introuvable : {e}"),
            Self::Ffmpeg(e) => write!(f, "ffmpeg a échoué : {e}"),
            Self::Io(e) => write!(f, "Cache proxy : {e}"),
        }
    }
}

pub fn proxy_cache_root() -> PathBuf {
    dirs::config_dir().unwrap_or_else(|| PathBuf::from(".")).join("RenCodeX").join("proxy_cache")
}

/// Clé de cache : chemin + taille + date de modification + piste audio (pas de hash du fichier entier : trop lent).
pub fn cache_key(path: &Path, audio_index: u32) -> String {
    use std::hash::{Hash, Hasher};
    let meta = std::fs::metadata(path).ok();
    let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
    let mtime = meta
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let mut h = std::collections::hash_map::DefaultHasher::new();
    (path.to_string_lossy().to_lowercase(), size, mtime, audio_index).hash(&mut h);
    format!("{:016x}", h.finish())
}

/// Fenêtres `(début_ms, durée_ms)` des extraits. Fichier court (≤ 2 fenêtres) : un seul extrait = tout le fichier.
pub fn plan_extracts(duration_ms: u64) -> Vec<(u64, u64)> {
    if duration_ms <= EXTRACT_MS * 2 {
        return vec![(0, duration_ms)];
    }
    let mid = (duration_ms / 2).saturating_sub(EXTRACT_MS / 2);
    let end = duration_ms - EXTRACT_MS;
    vec![(0, EXTRACT_MS), (mid, EXTRACT_MS), (end, EXTRACT_MS)]
}

/// Arguments ffmpeg d'un extrait (seek AVANT `-i`). `out_part` se termine par `.part` : `-f mp4` est donc explicite.
pub fn build_extract_args(src: &str, audio_index: u32, start_ms: u64, duration_ms: u64, out_part: &str) -> Vec<String> {
    let s = |ms: u64| format!("{}.{:03}", ms / 1000, ms % 1000);
    [
        "-hide_banner", "-nostdin", "-y", "-ss", &s(start_ms), "-i", src, "-t", &s(duration_ms),
        "-map", "0:v:0", "-map", &format!("0:a:{audio_index}?"), "-sn", "-dn",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k", "-ac", "2",
        "-movflags", "+faststart", "-f", "mp4",
        "-progress", "pipe:1", "-nostats", out_part,
    ]
    .iter()
    .map(|x| x.to_string())
    .collect()
}

fn manifest_path(dir: &Path) -> PathBuf {
    dir.join("manifest.json")
}

/// Extraits déjà présents et complets pour ce dossier (cache hit) ; touche le manifeste (âge du cache).
pub fn read_cached(dir: &Path) -> Option<Vec<ProxyExtract>> {
    let txt = std::fs::read_to_string(manifest_path(dir)).ok()?;
    let list: Vec<ProxyExtract> = serde_json::from_str(&txt).ok()?;
    if list.is_empty() || !list.iter().all(|e| Path::new(&e.path).is_file()) {
        return None;
    }
    let _ = std::fs::write(manifest_path(dir), txt);
    Some(list)
}

/// Génère les extraits (ou renvoie ceux du cache). `force` : repart de zéro.
pub async fn generate_proxy_extracts(
    ffmpeg: &str,
    path: PathBuf,
    audio_index: u32,
    duration_ms: u64,
    cache_dir: PathBuf,
    force: bool,
    cancel: CancellationToken,
    on_progress: impl Fn(ProxyProgress),
) -> Result<Vec<ProxyExtract>, ProxyError> {
    if force {
        let _ = std::fs::remove_dir_all(&cache_dir);
    } else if let Some(hit) = read_cached(&cache_dir) {
        return Ok(hit);
    }
    std::fs::create_dir_all(&cache_dir).map_err(|e| ProxyError::Io(e.to_string()))?;
    let src = path.to_str().ok_or_else(|| ProxyError::Io("chemin non UTF-8".into()))?.to_string();

    let plan = plan_extracts(duration_ms);
    let mut out = Vec::new();
    for (i, (start, dur)) in plan.iter().enumerate() {
        let final_path = cache_dir.join(format!("extract_{i}.mp4"));
        let part = cache_dir.join(format!("extract_{i}.mp4.part"));
        let args = build_extract_args(&src, audio_index, *start, *dur, &part.to_string_lossy());
        let r = run_one(ffmpeg, &args, *dur, i as u32, &cancel, &on_progress).await;
        if let Err(e) = r {
            let _ = std::fs::remove_file(&part);
            return Err(e);
        }
        std::fs::rename(&part, &final_path).map_err(|e| {
            let _ = std::fs::remove_file(&part);
            ProxyError::Io(e.to_string())
        })?;
        out.push(ProxyExtract { index: i as u32, path: final_path.to_string_lossy().into_owned(), t_start_ms: *start, duration_ms: *dur });
    }
    on_progress(ProxyProgress { phase: "finalize", extract_index: 0, percent: 100.0 });
    let json = serde_json::to_string(&out).map_err(|e| ProxyError::Io(e.to_string()))?;
    std::fs::write(manifest_path(&cache_dir), json).map_err(|e| ProxyError::Io(e.to_string()))?;
    Ok(out)
}

async fn run_one(
    ffmpeg: &str,
    args: &[String],
    dur_ms: u64,
    index: u32,
    cancel: &CancellationToken,
    on_progress: &impl Fn(ProxyProgress),
) -> Result<(), ProxyError> {
    let mut cmd = tokio::process::Command::new(ffmpeg);
    cmd.args(args).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);
    let mut child = cmd.spawn().map_err(|e| ProxyError::Spawn(e.to_string()))?;

    // stderr drainé en tâche pour ne jamais bloquer ffmpeg ; on garde la fin pour le message d'erreur.
    let stderr = child.stderr.take();
    let err_task = tokio::spawn(async move {
        let mut tail = String::new();
        if let Some(se) = stderr {
            let mut lines = BufReader::new(se).lines();
            while let Ok(Some(l)) = lines.next_line().await {
                tail = l;
            }
        }
        tail
    });

    let mut lines = BufReader::new(child.stdout.take().ok_or_else(|| ProxyError::Spawn("stdout".into()))?).lines();
    loop {
        tokio::select! {
            _ = cancel.cancelled() => {
                let _ = child.kill().await;
                let _ = child.wait().await;
                return Err(ProxyError::Cancelled);
            }
            line = lines.next_line() => match line {
                Ok(Some(l)) => {
                    // `out_time_ms` est en réalité exprimé en microsecondes dans la sortie de -progress.
                    if let Some(us) = l.strip_prefix("out_time_ms=").and_then(|v| v.trim().parse::<i64>().ok()) {
                        let pct = (us.max(0) as f64 / 1000.0 / dur_ms.max(1) as f64 * 100.0).clamp(0.0, 100.0) as f32;
                        on_progress(ProxyProgress { phase: "extract", extract_index: index, percent: pct });
                    }
                }
                _ => break,
            }
        }
    }
    let status = child.wait().await.map_err(|e| ProxyError::Spawn(e.to_string()))?;
    if cancel.is_cancelled() {
        return Err(ProxyError::Cancelled);
    }
    if !status.success() {
        let tail = err_task.await.unwrap_or_default();
        return Err(ProxyError::Ffmpeg(format!("code {} {}", status.code().unwrap_or(-1), tail.chars().take(200).collect::<String>())));
    }
    Ok(())
}

/// Supprime les `.part` (tous) et les dossiers non touchés depuis `max_age`. Jamais bloquant, jamais d'erreur fatale.
pub fn purge_dir(root: &Path, max_age: Duration) {
    let Ok(entries) = std::fs::read_dir(root) else { return };
    for e in entries.flatten() {
        let p = e.path();
        if !p.is_dir() {
            continue;
        }
        if let Ok(files) = std::fs::read_dir(&p) {
            for f in files.flatten() {
                if f.path().extension().map_or(false, |x| x == "part") {
                    let _ = std::fs::remove_file(f.path());
                }
            }
        }
        let age = std::fs::metadata(manifest_path(&p))
            .or_else(|_| std::fs::metadata(&p))
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok());
        if age.map_or(false, |a| a > max_age) {
            let _ = std::fs::remove_dir_all(&p);
        }
    }
}

pub fn purge_proxy_cache_on_startup() {
    purge_dir(&proxy_cache_root(), CACHE_MAX_AGE);
}
