//! Test de l'encodeur vidéo : encode 1 seconde de mire avec les mêmes paramètres NVENC que les
//! vrais encodages (`hevc_nvenc`, main10, p010le), sortie jetée (`-f null`). Permet de détecter
//! un pilote NVIDIA absent ou trop ancien, ou un FFmpeg sans NVENC, avant un long lot.

use serde::Serialize;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use super::settings::load_config;
use crate::utils::resolve_config;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct EncoderTestResult {
    pub ok: bool,
    pub duration_ms: u64,
    /// Explication en français de la cause probable (échec uniquement).
    pub hint: Option<String>,
    /// Dernières lignes de la sortie d'erreur de FFmpeg (échec uniquement).
    pub detail: String,
}

/// Arguments du test (même profil que `build_ffmpeg_args`, sans audio ni sous-titres).
fn test_args() -> Vec<String> {
    [
        "-hide_banner", "-nostdin", "-loglevel", "error",
        "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=24:duration=1",
        "-frames:v", "24",
        "-c:v", "hevc_nvenc", "-profile:v", "main10", "-pix_fmt", "p010le",
        "-preset", "p4", "-cq", "28",
        "-f", "null", "-",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect()
}

/// Cause probable d'un échec, d'après la sortie d'erreur de FFmpeg.
fn diagnose(stderr: &str) -> Option<&'static str> {
    let s = stderr.to_lowercase();
    let has = |needle: &str| s.contains(needle);

    if has("unknown encoder") || has("encoder 'hevc_nvenc' not found") {
        Some("Ce FFmpeg ne contient pas l'encodeur hevc_nvenc : utilisez une build « gpl » complète (Paramètres › FFmpeg › télécharger).")
    } else if has("cannot load nvcuda") || has("could not dynamically load cuda") || has("no nvenc capable devices") {
        Some("Aucun GPU NVIDIA compatible NVENC n'a été trouvé ou le pilote NVIDIA est absent : installez ou mettez à jour le pilote NVIDIA.")
    } else if has("driver does not support the required nvenc api version") || has("minimum required nvidia driver") {
        Some("Le pilote NVIDIA est trop ancien pour cette version de FFmpeg : mettez-le à jour.")
    } else if has("openencodesessionex failed") || has("out of memory") || has("incompatible client key") {
        Some("Le GPU refuse d'ouvrir une session d'encodage (trop de sessions NVENC ouvertes, mémoire vidéo saturée ou clé incompatible) : fermez les autres applications d'encodage et réessayez.")
    } else if has("main10") && (has("profile") || has("not supported")) {
        Some("Ce GPU ne gère pas l'encodage HEVC 10 bits (main10) : il faut une carte NVIDIA plus récente.")
    } else {
        None
    }
}

/// Dernières lignes non vides de `stderr`, limitées à ~600 caractères.
fn tail_detail(stderr: &str) -> String {
    let lines: Vec<&str> = stderr.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let start = lines.len().saturating_sub(6);
    let mut text = lines[start..].join("\n");
    if text.chars().count() > 600 {
        let cut: String = text.chars().rev().take(600).collect::<Vec<_>>().into_iter().rev().collect();
        text = format!("…{cut}");
    }
    text
}

/// Lance le test avec `path` (champ de l'interface, éventuellement non enregistré) ou, à défaut,
/// le FFmpeg configuré.
#[tauri::command]
pub async fn test_encoder(path: Option<String>) -> Result<EncoderTestResult, String> {
    if crate::state::ENCODING.load(Ordering::Acquire) {
        return Err("Un encodage est en cours : lancez le test une fois qu'il est terminé.".into());
    }
    let ffmpeg = match path.filter(|p| !p.trim().is_empty()) {
        Some(p) => p,
        None => resolve_config(load_config()).ffmpeg_path,
    };
    if !std::path::Path::new(&ffmpeg).is_file() {
        return Err("FFmpeg introuvable : vérifiez le chemin ci-dessus.".into());
    }

    let started = Instant::now();
    let mut cmd = tokio::process::Command::new(&ffmpeg);
    cmd.args(test_args())
        .creation_flags(CREATE_NO_WINDOW)
        .kill_on_drop(true);

    let out = match tokio::time::timeout(TIMEOUT, cmd.output()).await {
        Err(_) => {
            return Ok(EncoderTestResult {
                ok: false,
                duration_ms: started.elapsed().as_millis() as u64,
                hint: Some("Le test a dépassé 30 s (pilote bloqué ?). Redémarrez l'ordinateur ou réinstallez le pilote NVIDIA.".into()),
                detail: String::new(),
            })
        }
        Ok(Err(e)) => return Err(format!("Impossible de lancer FFmpeg : {e}")),
        Ok(Ok(o)) => o,
    };

    let duration_ms = started.elapsed().as_millis() as u64;
    let stderr = String::from_utf8_lossy(&out.stderr);
    if out.status.success() {
        return Ok(EncoderTestResult { ok: true, duration_ms, hint: None, detail: String::new() });
    }
    Ok(EncoderTestResult {
        ok: false,
        duration_ms,
        hint: diagnose(&stderr).map(str::to_string),
        detail: tail_detail(&stderr),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_args_utilise_le_meme_profil_que_l_encodage() {
        let a = test_args();
        let pos = |k: &str| a.iter().position(|x| x == k).unwrap();
        assert_eq!(a[pos("-c:v") + 1], "hevc_nvenc");
        assert_eq!(a[pos("-profile:v") + 1], "main10");
        assert_eq!(a[pos("-pix_fmt") + 1], "p010le");
        assert_eq!(a.last().unwrap(), "-");
    }

    #[test]
    fn diagnose_reconnait_les_causes_courantes() {
        assert!(diagnose("Unknown encoder 'hevc_nvenc'").unwrap().contains("hevc_nvenc"));
        assert!(diagnose("[hevc_nvenc] Cannot load nvcuda.dll").unwrap().contains("pilote"));
        assert!(diagnose("No NVENC capable devices found").unwrap().contains("GPU"));
        assert!(diagnose("Driver does not support the required nvenc API version. Required: 13.0")
            .unwrap().contains("trop ancien"));
        assert!(diagnose("OpenEncodeSessionEx failed: out of memory (10)").unwrap().contains("session"));
        assert!(diagnose("quelque chose d'inattendu").is_none());
    }

    #[test]
    fn tail_detail_garde_les_dernieres_lignes_non_vides() {
        let txt = "a\n\nb\nc\nd\ne\nf\ng\n";
        assert_eq!(tail_detail(txt), "b\nc\nd\ne\nf\ng");
        assert_eq!(tail_detail(""), "");
        assert!(tail_detail(&"x".repeat(2000)).chars().count() <= 601);
    }
}
