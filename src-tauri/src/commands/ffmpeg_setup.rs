//! Premier lancement : détection, localisation et téléchargement de FFmpeg.
//!
//! - `detect_ffmpeg`       : FFmpeg configuré OK ? sinon, candidats trouvés sur le PC.
//! - `apply_ffmpeg_path`   : valide un chemin (ffmpeg + ffprobe) et l'enregistre dans la config.
//! - `download_ffmpeg`     : télécharge une build officielle BtbN (GitHub), vérifie son SHA-256,
//!                           l'extrait dans `<config>/RenCodeX/ffmpeg/bin`.
//! - `cancel_ffmpeg_download`
//! - `fetch_ffmpeg_changelog` : nouveautés entre la version installée et la dernière stable
//!                           (fichier `Changelog` du dépôt FFmpeg, au tag de la stable).
//! - `check_ffmpeg_update` : compare la version installée dans `<config>/RenCodeX/ffmpeg` avec la
//!                           dernière build stable listée par BtbN (aucun téléchargement).
//!
//! Aucune dépendance supplémentaire : le SHA-256 est calculé par `certutil` et l'archive
//! extraite par `tar.exe` (repli : PowerShell `Expand-Archive`), tous deux fournis par Windows.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;

use super::encoding::check_ffmpeg;
use super::settings::{load_config, save_config};
use crate::utils::{config_path, resolve_config};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const DOWNLOAD_BASE: &str = "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/";
const CHECKSUMS_URL: &str =
    "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/checksums.sha256";
/// Nom stable de la build « master », utilisée si aucune build stable n'est listée.
const MASTER_ASSET: &str = "ffmpeg-master-latest-win64-gpl.zip";

static DOWNLOADING: AtomicBool = AtomicBool::new(false);
static CANCEL: AtomicBool = AtomicBool::new(false);

// ── Types exposés au frontend ─────────────────────────────────────────────────

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegCandidate {
    pub path: String,
    pub version: Option<String>,
    /// `path` (trouvé dans le PATH système) ou `rencodex` (installé par RenCodeX).
    pub source: String,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegDetection {
    /// FFmpeg configuré et utilisable (ffmpeg exécutable + ffprobe à côté).
    pub ready: bool,
    pub configured_path: String,
    pub configured_exists: bool,
    pub configured_executable: bool,
    pub ffprobe_present: bool,
    pub version: Option<String>,
    pub candidates: Vec<FfmpegCandidate>,
    /// Dossier où le téléchargement automatique installe FFmpeg.
    pub install_dir: String,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegUpdateInfo {
    /// `not_installed` | `up_to_date` | `update_available` | `unknown`
    pub status: String,
    pub installed_path: String,
    pub installed_version: Option<String>,
    /// Dernière build stable disponible (`8.1`), `None` si seule la build master est listée.
    pub latest_version: Option<String>,
    pub latest_asset: Option<String>,
    /// `true` : FFmpeg installé par RenCodeX ; `false` : FFmpeg externe (chemin configuré).
    pub is_managed: bool,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct ChangelogSection {
    pub version: String,
    pub items: Vec<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Progress {
    /// `prepare` | `download` | `verify` | `extract`
    phase: &'static str,
    downloaded: u64,
    total: Option<u64>,
}

// ── Helpers purs (testés) ─────────────────────────────────────────────────────

fn managed_dir() -> PathBuf {
    config_path()
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("ffmpeg")
}

fn managed_ffmpeg() -> PathBuf {
    managed_dir().join("bin").join("ffmpeg.exe")
}

/// `ffprobe.exe` voisin de `ffmpeg.exe` (même convention que `utils::ffprobe_path`).
fn ffprobe_sibling(ffmpeg: &str) -> PathBuf {
    Path::new(ffmpeg).with_file_name("ffprobe.exe")
}

fn is_hex64(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Choisit la build à télécharger dans `checksums.sha256` (format `<sha256>  <fichier>`) :
/// la build stable `ffmpeg-nX.Y-latest-win64-gpl-X.Y.zip` la plus récente, sinon la master.
fn pick_asset(checksums: &str) -> Option<(String, String)> {
    let re = regex::Regex::new(r"^ffmpeg-n(\d+)\.(\d+)-latest-win64-gpl-\d+\.\d+\.zip$").ok()?;
    let mut best: Option<((u32, u32), String, String)> = None;
    let mut master: Option<(String, String)> = None;

    for line in checksums.lines() {
        let mut it = line.split_whitespace();
        let (Some(hash), Some(name)) = (it.next(), it.next()) else { continue };
        let name = name.trim_start_matches('*');
        if !is_hex64(hash) {
            continue;
        }
        if name == MASTER_ASSET {
            master = Some((name.to_string(), hash.to_lowercase()));
        } else if let Some(c) = re.captures(name) {
            let ver = (
                c[1].parse::<u32>().unwrap_or(0),
                c[2].parse::<u32>().unwrap_or(0),
            );
            if best.as_ref().map_or(true, |(v, _, _)| ver > *v) {
                best = Some((ver, name.to_string(), hash.to_lowercase()));
            }
        }
    }
    best.map(|(_, n, h)| (n, h)).or(master)
}

/// `(8, 1)` à partir de `ffmpeg-n8.1-latest-win64-gpl-8.1.zip` ; `None` pour la build master.
fn stable_version_of_asset(name: &str) -> Option<(u32, u32)> {
    let re = regex::Regex::new(r"^ffmpeg-n(\d+)\.(\d+)-latest-win64-gpl-\d+\.\d+\.zip$").ok()?;
    let c = re.captures(name)?;
    Some((c[1].parse().ok()?, c[2].parse().ok()?))
}

/// `(major, minor)` à partir de la version affichée par `ffmpeg -version`
/// (`8.1`, `n7.1-3-g1a2b3c`, `7.1.1-essentials_build-www.gyan.dev`…).
/// `None` pour une build de développement (`N-12345-g…`) ou un numéro non reconnu :
/// on ne prétend alors pas savoir si elle est à jour.
fn parse_version(v: &str) -> Option<(u32, u32)> {
    let t = v.trim().trim_start_matches(['n', 'v']);
    let end = t.find(|c: char| !(c.is_ascii_digit() || c == '.')).unwrap_or(t.len());
    let mut parts = t[..end].trim_end_matches('.').split('.');
    let major: u32 = parts.next()?.parse().ok()?;
    let minor: u32 = match parts.next() {
        Some(m) => m.parse().ok()?,
        None => 0,
    };
    // Numéros de type date (2024-05-…) : pas une version stable comparable.
    if major > 99 { return None; }
    Some((major, minor))
}

/// Sections du `Changelog` FFmpeg (`version X.Y:` puis lignes `- …`) strictement postérieures à
/// `from` et au plus égales à `to`, de la plus récente à la plus ancienne. Les lignes en retrait
/// prolongent l'entrée précédente. Limité à 6 versions et 40 entrées par version.
fn parse_changelog(text: &str, from: Option<(u32, u32)>, to: (u32, u32)) -> Vec<ChangelogSection> {
    let head = regex::Regex::new(r"^version (\d+)\.(\d+)(?:\.\d+)?:\s*$").unwrap();
    let mut out: Vec<ChangelogSection> = Vec::new();
    let mut current: Option<ChangelogSection> = None;

    let flush = |cur: &mut Option<ChangelogSection>, out: &mut Vec<ChangelogSection>| {
        if let Some(mut sec) = cur.take() {
            sec.items.truncate(40);
            if !sec.items.is_empty() && !out.iter().any(|o| o.version == sec.version) {
                out.push(sec);
            }
        }
    };

    for line in text.lines() {
        let line = line.trim_end();
        if let Some(c) = head.captures(line) {
            flush(&mut current, &mut out);
            let ver = (c[1].parse::<u32>().unwrap_or(0), c[2].parse::<u32>().unwrap_or(0));
            if ver <= to && from.map_or(true, |f| ver > f) {
                current = Some(ChangelogSection { version: format!("{}.{}", ver.0, ver.1), items: Vec::new() });
            }
        } else if let Some(sec) = current.as_mut() {
            if let Some(item) = line.strip_prefix("- ") {
                sec.items.push(item.trim().to_string());
            } else if line.starts_with(char::is_whitespace) && !line.trim().is_empty() {
                if let Some(last) = sec.items.last_mut() {
                    last.push(' ');
                    last.push_str(line.trim());
                }
            }
        }
    }
    flush(&mut current, &mut out);
    out.truncate(6);
    out
}

/// `not_installed` | `up_to_date` | `update_available` | `unknown`.
fn update_status(
    installed: bool,
    installed_version: Option<&str>,
    latest: Option<(u32, u32)>,
) -> &'static str {
    if !installed {
        return "not_installed";
    }
    match (installed_version.and_then(parse_version), latest) {
        (Some(cur), Some(new)) => if new > cur { "update_available" } else { "up_to_date" },
        _ => "unknown",
    }
}

/// Extrait le hash de la sortie de `certutil -hashfile <f> SHA256`.
fn parse_certutil(out: &str) -> Option<String> {
    out.lines()
        .map(|l| l.replace(' ', "").trim().to_lowercase())
        .find(|l| is_hex64(l))
}

/// Chemins listés par `where ffmpeg` (un par ligne), sans doublons.
fn parse_where(out: &str) -> Vec<String> {
    let mut seen: Vec<String> = Vec::new();
    for l in out.lines().map(str::trim).filter(|l| !l.is_empty()) {
        if !seen.iter().any(|s| s.eq_ignore_ascii_case(l)) {
            seen.push(l.to_string());
        }
    }
    seen
}

/// Dossier `bin` contenant ffmpeg.exe + ffprobe.exe dans une archive extraite
/// (`root/bin` ou `root/<dossier racine de l'archive>/bin`).
fn find_bin_dir(root: &Path) -> Option<PathBuf> {
    let ok = |b: &Path| b.join("ffmpeg.exe").is_file() && b.join("ffprobe.exe").is_file();
    let direct = root.join("bin");
    if ok(&direct) {
        return Some(direct);
    }
    std::fs::read_dir(root)
        .ok()?
        .flatten()
        .map(|e| e.path().join("bin"))
        .find(|b| ok(b))
}

fn ps_quote(p: &Path) -> String {
    p.display().to_string().replace('\'', "''")
}

// ── Détection ─────────────────────────────────────────────────────────────────

async fn where_ffmpeg() -> Vec<String> {
    let out = tokio::process::Command::new("where")
        .arg("ffmpeg")
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .await;
    match out {
        Ok(o) if o.status.success() => parse_where(&String::from_utf8_lossy(&o.stdout)),
        _ => Vec::new(),
    }
}

/// Vérifie la config actuelle et cherche d'autres FFmpeg utilisables sur le PC.
#[tauri::command]
pub async fn detect_ffmpeg() -> FfmpegDetection {
    let configured = resolve_config(load_config()).ffmpeg_path;
    let chk = check_ffmpeg(configured.clone()).await;
    let ffprobe_present = ffprobe_sibling(&configured).is_file();
    let usable = chk.exists && chk.executable;
    let ready = usable && ffprobe_present;

    let mut candidates: Vec<FfmpegCandidate> = Vec::new();
    if !ready {
        let mut paths: Vec<(String, &str)> =
            where_ffmpeg().await.into_iter().map(|p| (p, "path")).collect();
        let managed = managed_ffmpeg();
        if managed.is_file() {
            paths.push((managed.display().to_string(), "rencodex"));
        }
        for (p, source) in paths {
            if p.eq_ignore_ascii_case(&configured)
                || candidates.iter().any(|c| c.path.eq_ignore_ascii_case(&p))
                || !ffprobe_sibling(&p).is_file()
            {
                continue;
            }
            let r = check_ffmpeg(p.clone()).await;
            if r.exists && r.executable {
                candidates.push(FfmpegCandidate { path: p, version: r.version, source: source.into() });
            }
        }
    }

    FfmpegDetection {
        ready,
        configured_path: configured,
        configured_exists: chk.exists,
        configured_executable: chk.executable,
        ffprobe_present,
        version: chk.version,
        candidates,
        install_dir: managed_dir().display().to_string(),
    }
}

/// Valide `path` (ffmpeg exécutable + ffprobe voisin) puis l'enregistre dans la config.
/// Retourne la version de FFmpeg.
#[tauri::command]
pub async fn apply_ffmpeg_path(path: String, app: AppHandle) -> Result<String, String> {
    let chk = check_ffmpeg(path.clone()).await;
    if !chk.exists {
        return Err("Fichier introuvable.".into());
    }
    if !chk.executable {
        return Err("Ce fichier n'est pas un FFmpeg exécutable.".into());
    }
    if !ffprobe_sibling(&path).is_file() {
        return Err(
            "ffprobe.exe est introuvable à côté de ffmpeg.exe : il est nécessaire pour analyser les fichiers."
                .into(),
        );
    }
    let mut cfg = load_config();
    cfg.ffmpeg_path = path;
    save_config(cfg, app)?;
    Ok(chk.version.unwrap_or_default())
}

/// Compare le FFmpeg utilisé par l'app (chemin configuré, où qu'il soit) avec la dernière build
/// stable, sans rien télécharger. À défaut de FFmpeg configuré utilisable, regarde l'installation
/// gérée `<config>/RenCodeX/ffmpeg`. L'installation est faite par `download_ffmpeg`, qui place la
/// build stable dans `ffmpeg/bin` (un FFmpeg externe n'est jamais modifié).
#[tauri::command]
pub async fn check_ffmpeg_update() -> Result<FfmpegUpdateInfo, String> {
    let managed = managed_ffmpeg();
    let managed_str = managed.display().to_string();
    let configured = resolve_config(load_config()).ffmpeg_path;

    // Candidat : le FFmpeg configuré s'il fonctionne, sinon celui géré par RenCodeX.
    let mut path = String::new();
    let mut version: Option<String> = None;
    for cand in [configured.clone(), managed_str.clone()] {
        if cand.is_empty() || (!path.is_empty() && cand.eq_ignore_ascii_case(&path)) {
            continue;
        }
        let chk = check_ffmpeg(cand.clone()).await;
        if chk.exists && chk.executable {
            path = cand;
            version = chk.version;
            break;
        }
    }
    let installed = !path.is_empty();

    let client = http_client()?;
    let sums = tokio::time::timeout(Duration::from_secs(20), fetch_checksums(&client))
        .await
        .map_err(|_| "Impossible de joindre GitHub : délai dépassé.".to_string())??;
    let asset = pick_asset(&sums).map(|(name, _)| name);
    let latest = asset.as_deref().and_then(stable_version_of_asset);

    Ok(FfmpegUpdateInfo {
        status: update_status(installed, version.as_deref(), latest).to_string(),
        is_managed: installed && path.eq_ignore_ascii_case(&managed_str),
        installed_path: path,
        installed_version: version,
        latest_version: latest.map(|(a, b)| format!("{a}.{b}")),
        latest_asset: asset,
    })
}

/// Nouveautés de FFmpeg entre `installed` (version affichée par `ffmpeg -version`, peut être
/// absente ou non comparable) et la stable `latest` (`9.0`), lues dans le `Changelog` du dépôt.
#[tauri::command]
pub async fn fetch_ffmpeg_changelog(
    installed: Option<String>,
    latest: String,
) -> Result<Vec<ChangelogSection>, String> {
    let to = parse_version(&latest).ok_or("Version cible invalide.")?;
    let from = installed.as_deref().and_then(parse_version);
    let url = format!("https://raw.githubusercontent.com/FFmpeg/FFmpeg/n{}.{}/Changelog", to.0, to.1);

    let client = http_client()?;
    let text = tokio::time::timeout(Duration::from_secs(20), async {
        client
            .get(&url)
            .send()
            .await
            .and_then(|r| r.error_for_status())
            .map_err(|e| format!("Impossible de joindre GitHub : {e}"))?
            .text()
            .await
            .map_err(|e| format!("Réponse GitHub illisible : {e}"))
    })
    .await
    .map_err(|_| "Impossible de joindre GitHub : délai dépassé.".to_string())??;

    Ok(parse_changelog(&text, from, to))
}

// ── Téléchargement ────────────────────────────────────────────────────────────

fn emit_progress(app: &AppHandle, phase: &'static str, downloaded: u64, total: Option<u64>) {
    let _ = app.emit("ffmpeg-download-progress", Progress { phase, downloaded, total });
}

#[tauri::command]
pub fn cancel_ffmpeg_download() {
    CANCEL.store(true, Ordering::Release);
}

/// Télécharge, vérifie et installe FFmpeg. Retourne le chemin de `ffmpeg.exe` ;
/// c'est ensuite à l'appelant d'appeler `apply_ffmpeg_path`.
#[tauri::command]
pub async fn download_ffmpeg(app: AppHandle) -> Result<String, String> {
    if crate::state::ENCODING.load(Ordering::Acquire) {
        return Err("Un encodage est en cours : installez FFmpeg une fois qu'il est terminé.".into());
    }
    if DOWNLOADING.swap(true, Ordering::AcqRel) {
        return Err("Un téléchargement est déjà en cours.".into());
    }
    struct Reset;
    impl Drop for Reset {
        fn drop(&mut self) {
            DOWNLOADING.store(false, Ordering::Release);
        }
    }
    let _reset = Reset;
    CANCEL.store(false, Ordering::Release);

    install_ffmpeg(&app).await
}

async fn download_to(
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    app: &AppHandle,
) -> Result<(), String> {
    let mut resp = client
        .get(url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("Téléchargement impossible : {e}"))?;
    let total = resp.content_length();
    let mut file = tokio::fs::File::create(dest)
        .await
        .map_err(|e| format!("Création du fichier temporaire impossible : {e}"))?;

    let mut downloaded = 0u64;
    let mut last_emit = Instant::now();
    emit_progress(app, "download", 0, total);
    loop {
        if CANCEL.load(Ordering::Acquire) {
            return Err("Téléchargement annulé.".into());
        }
        let chunk = match tokio::time::timeout(Duration::from_secs(30), resp.chunk()).await {
            Err(_) => return Err("Connexion interrompue (aucune donnée reçue depuis 30 s).".into()),
            Ok(Err(e)) => return Err(format!("Téléchargement interrompu : {e}")),
            Ok(Ok(c)) => c,
        };
        let Some(chunk) = chunk else { break };
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Écriture impossible (disque plein ?) : {e}"))?;
        downloaded += chunk.len() as u64;
        if last_emit.elapsed() >= Duration::from_millis(100) {
            emit_progress(app, "download", downloaded, total);
            last_emit = Instant::now();
        }
    }
    file.flush().await.map_err(|e| e.to_string())?;
    emit_progress(app, "download", downloaded, total);
    Ok(())
}

async fn sha256_of(path: &Path) -> Result<String, String> {
    let out = tokio::process::Command::new("certutil")
        .arg("-hashfile")
        .arg(path)
        .arg("SHA256")
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .await
        .map_err(|e| format!("Calcul du SHA-256 impossible (certutil) : {e}"))?;
    parse_certutil(&String::from_utf8_lossy(&out.stdout))
        .ok_or_else(|| "Sortie de certutil illisible.".to_string())
}

async fn extract_zip(zip: &Path, dest: &Path) -> Result<(), String> {
    let tar = std::env::var("SystemRoot")
        .map(|r| PathBuf::from(r).join("System32").join("tar.exe"))
        .unwrap_or_else(|_| PathBuf::from("tar"));
    let ok = tokio::process::Command::new(tar)
        .arg("-xf")
        .arg(zip)
        .arg("-C")
        .arg(dest)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .await
        .map(|o| o.status.success())
        .unwrap_or(false);
    if ok {
        return Ok(());
    }

    // Repli : PowerShell (plus lent, mais présent partout).
    let script = format!(
        "Expand-Archive -LiteralPath '{}' -DestinationPath '{}' -Force",
        ps_quote(zip),
        ps_quote(dest)
    );
    let out = tokio::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .await
        .map_err(|e| format!("Extraction impossible : {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        Err(format!(
            "Extraction impossible : {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ))
    }
}

fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("RenCodeX")
        .connect_timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())
}

async fn fetch_checksums(client: &reqwest::Client) -> Result<String, String> {
    client
        .get(CHECKSUMS_URL)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("Impossible de joindre GitHub : {e}"))?
        .text()
        .await
        .map_err(|e| format!("Réponse GitHub illisible : {e}"))
}

async fn install_ffmpeg(app: &AppHandle) -> Result<String, String> {
    emit_progress(app, "prepare", 0, None);

    let client = http_client()?;

    // Les checksums sont récupérés d'abord : sans eux, on n'installe rien.
    let sums = fetch_checksums(&client).await?;
    let (asset, expected) =
        pick_asset(&sums).ok_or("Aucune build FFmpeg compatible n'a été trouvée.")?;

    let dir = managed_dir();
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Création du dossier « {} » impossible : {e}", dir.display()))?;
    let part = dir.join("download.zip.part");
    let zip = dir.join("ffmpeg.zip");
    let tmp = dir.join("extract_tmp");
    let cleanup = || {
        let _ = std::fs::remove_file(&part);
        let _ = std::fs::remove_file(&zip);
        let _ = std::fs::remove_dir_all(&tmp);
    };
    cleanup();

    if let Err(e) = download_to(&client, &format!("{DOWNLOAD_BASE}{asset}"), &part, app).await {
        cleanup();
        return Err(e);
    }

    emit_progress(app, "verify", 0, None);
    let actual = match sha256_of(&part).await {
        Ok(h) => h,
        Err(e) => {
            cleanup();
            return Err(e);
        }
    };
    if !actual.eq_ignore_ascii_case(&expected) {
        cleanup();
        return Err("Contrôle d'intégrité échoué (SHA-256 différent) : le fichier a été supprimé.".into());
    }
    if let Err(e) = std::fs::rename(&part, &zip) {
        cleanup();
        return Err(format!("Finalisation du téléchargement impossible : {e}"));
    }

    emit_progress(app, "extract", 0, None);
    if let Err(e) = std::fs::create_dir_all(&tmp) {
        cleanup();
        return Err(e.to_string());
    }
    if let Err(e) = extract_zip(&zip, &tmp).await {
        cleanup();
        return Err(e);
    }
    let Some(found_bin) = find_bin_dir(&tmp) else {
        cleanup();
        return Err("L'archive ne contient pas ffmpeg.exe / ffprobe.exe.".into());
    };

    let final_bin = dir.join("bin");
    let _ = std::fs::remove_dir_all(&final_bin);
    if let Err(e) = std::fs::rename(&found_bin, &final_bin) {
        cleanup();
        return Err(format!(
            "Installation impossible dans « {} » (fichier utilisé par un autre programme ?) : {e}",
            final_bin.display()
        ));
    }
    cleanup();

    let exe = managed_ffmpeg().display().to_string();
    let chk = check_ffmpeg(exe.clone()).await;
    if !(chk.exists && chk.executable) {
        return Err("FFmpeg a été installé mais ne démarre pas (antivirus ?).".into());
    }
    Ok(exe)
}

#[cfg(test)]
mod tests {
    use super::*;

    const H1: &str = "1111111111111111111111111111111111111111111111111111111111111111";
    const H2: &str = "2222222222222222222222222222222222222222222222222222222222222222";
    const H3: &str = "3333333333333333333333333333333333333333333333333333333333333333";
    const HM: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

    #[test]
    fn pick_asset_prefere_la_stable_la_plus_recente() {
        let sums = format!(
            "{HM}  ffmpeg-master-latest-win64-gpl.zip\n\
             {H1}  ffmpeg-n8.1-latest-win64-gpl-8.1.zip\n\
             {H3}  ffmpeg-n10.0-latest-win64-gpl-10.0.zip\n\
             {H2}  ffmpeg-n9.0-latest-win64-gpl-9.0.zip\n"
        );
        let (name, hash) = pick_asset(&sums).unwrap();
        assert_eq!(name, "ffmpeg-n10.0-latest-win64-gpl-10.0.zip");
        assert_eq!(hash, H3);
    }

    #[test]
    fn pick_asset_ignore_shared_lgpl_arm_et_retombe_sur_master() {
        let sums = format!(
            "{H1}  ffmpeg-n8.1-latest-win64-gpl-shared-8.1.zip\n\
             {H1}  ffmpeg-n8.1-latest-win64-lgpl-8.1.zip\n\
             {H1}  ffmpeg-n8.1-latest-winarm64-gpl-8.1.zip\n\
             {HM}  ffmpeg-master-latest-win64-gpl.zip\n"
        );
        let (name, hash) = pick_asset(&sums).unwrap();
        assert_eq!(name, MASTER_ASSET);
        assert_eq!(hash, HM);
    }

    #[test]
    fn pick_asset_rejette_hash_invalide_et_liste_vide() {
        assert!(pick_asset("").is_none());
        assert!(pick_asset("zzz  ffmpeg-master-latest-win64-gpl.zip\n").is_none());
        assert!(pick_asset("abc123  ffmpeg-master-latest-win64-gpl.zip\n").is_none());
    }

    #[test]
    fn pick_asset_accepte_le_mode_binaire_sha256sum() {
        let sums = format!("{HM} *ffmpeg-master-latest-win64-gpl.zip\n");
        assert_eq!(pick_asset(&sums).unwrap().0, MASTER_ASSET);
    }

    #[test]
    fn parse_certutil_extrait_le_hash_avec_ou_sans_espaces() {
        let out = format!(
            "SHA256 hash of file C:\\x.zip:\r\n{H1}\r\nCertUtil: -hashfile command completed successfully.\r\n"
        );
        assert_eq!(parse_certutil(&out).as_deref(), Some(H1));

        let spaced: String = H2
            .as_bytes()
            .chunks(2)
            .map(|c| std::str::from_utf8(c).unwrap())
            .collect::<Vec<_>>()
            .join(" ");
        assert_eq!(parse_certutil(&format!("hdr\n{spaced}\nok\n")).as_deref(), Some(H2));
        assert!(parse_certutil("CertUtil: -hashfile command FAILED\n").is_none());
    }

    #[test]
    fn parse_where_dedoublonne_sans_tenir_compte_de_la_casse() {
        let out = "C:\\a\\ffmpeg.exe\r\n\r\nc:\\A\\FFMPEG.EXE\r\nD:\\b\\ffmpeg.exe\r\n";
        assert_eq!(parse_where(out), vec!["C:\\a\\ffmpeg.exe", "D:\\b\\ffmpeg.exe"]);
        assert!(parse_where("").is_empty());
    }

    #[test]
    fn find_bin_dir_gere_dossier_racine_et_archive_incomplete() {
        let dir = tempfile::tempdir().unwrap();
        let nested = dir.path().join("ffmpeg-n8.1-latest-win64-gpl-8.1").join("bin");
        std::fs::create_dir_all(&nested).unwrap();
        // ffprobe manquant → rejeté
        std::fs::write(nested.join("ffmpeg.exe"), "x").unwrap();
        assert!(find_bin_dir(dir.path()).is_none());
        std::fs::write(nested.join("ffprobe.exe"), "x").unwrap();
        assert_eq!(find_bin_dir(dir.path()), Some(nested));

        let flat = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(flat.path().join("bin")).unwrap();
        std::fs::write(flat.path().join("bin").join("ffmpeg.exe"), "x").unwrap();
        std::fs::write(flat.path().join("bin").join("ffprobe.exe"), "x").unwrap();
        assert_eq!(find_bin_dir(flat.path()), Some(flat.path().join("bin")));
    }

    #[test]
    fn ffprobe_voisin_et_quote_powershell() {
        assert_eq!(
            ffprobe_sibling(r"C:\Outil\ffmpeg\bin\ffmpeg.exe"),
            PathBuf::from(r"C:\Outil\ffmpeg\bin\ffprobe.exe")
        );
        assert_eq!(ps_quote(Path::new("C:\\it's\\x")), "C:\\it''s\\x");
    }

    #[test]
    fn parse_version_gere_les_formats_connus() {
        assert_eq!(parse_version("8.1"), Some((8, 1)));
        assert_eq!(parse_version("n7.1-3-g1a2b3c-20260101"), Some((7, 1)));
        assert_eq!(parse_version("7.1.1-essentials_build-www.gyan.dev"), Some((7, 1)));
        assert_eq!(parse_version("6"), Some((6, 0)));
        assert_eq!(parse_version("N-118000-gabcdef"), None);
        assert_eq!(parse_version("2024-05-01-git-abc"), None);
        assert_eq!(parse_version(""), None);
    }

    #[test]
    fn stable_version_of_asset_ignore_master_et_variantes() {
        assert_eq!(stable_version_of_asset("ffmpeg-n8.1-latest-win64-gpl-8.1.zip"), Some((8, 1)));
        assert_eq!(stable_version_of_asset("ffmpeg-n10.0-latest-win64-gpl-10.0.zip"), Some((10, 0)));
        assert_eq!(stable_version_of_asset(MASTER_ASSET), None);
        assert_eq!(stable_version_of_asset("ffmpeg-n8.1-latest-win64-lgpl-8.1.zip"), None);
    }

    #[test]
    fn update_status_compare_installe_et_derniere_stable() {
        assert_eq!(update_status(false, None, Some((8, 1))), "not_installed");
        assert_eq!(update_status(true, Some("7.1"), Some((8, 1))), "update_available");
        assert_eq!(update_status(true, Some("n8.1-2-gabc"), Some((8, 1))), "up_to_date");
        assert_eq!(update_status(true, Some("9.0"), Some((8, 1))), "up_to_date");
        assert_eq!(update_status(true, Some("N-1-gabc"), Some((8, 1))), "unknown");
        assert_eq!(update_status(true, Some("7.1"), None), "unknown");
        assert_eq!(update_status(true, None, Some((8, 1))), "unknown");
    }

    #[test]
    fn parse_changelog_filtre_les_versions_et_joint_les_lignes_en_retrait() {
        let txt = "Entries are sorted.\n\n\nversion 9.0:\n- A\n- B\n  suite de B\n\n\nversion 8.1:\n- C\n\n\nversion 8.0:\n- D\n\n\nversion 7.1:\n- E\n";
        let r = parse_changelog(txt, Some((8, 0)), (9, 0));
        assert_eq!(r.iter().map(|s| s.version.as_str()).collect::<Vec<_>>(), vec!["9.0", "8.1"]);
        assert_eq!(r[0].items, vec!["A", "B suite de B"]);
        // Sans version de départ : tout jusqu'à `to`, plafonné.
        assert_eq!(parse_changelog(txt, None, (8, 1)).len(), 3);
        // Version cible plus ancienne que tout : rien.
        assert!(parse_changelog(txt, None, (6, 0)).is_empty());
    }
}
