//! Test de l'encodeur vidéo : encode 1 seconde de mire avec les mêmes paramètres NVENC que les
//! vrais encodages (`hevc_nvenc` main10 p010le, ou `h264_nvenc` high yuv420p selon le codec
//! demandé), sortie jetée (`-f null`). Permet de détecter un pilote NVIDIA absent ou trop ancien,
//! ou un FFmpeg sans NVENC, avant un long lot.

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

/// Codec à tester : « h264 » (insensible à la casse) → `h264_nvenc` ; absent ou toute autre
/// valeur → « hevc » (défaut, comme `video_codec` dans `EncodeJob`).
fn normalize_codec(codec: Option<&str>) -> &'static str {
    match codec.map(str::trim) {
        Some(c) if c.eq_ignore_ascii_case("h264") => "h264",
        _ => "hevc",
    }
}

/// Nom de l'encodeur FFmpeg correspondant à `codec` (déjà normalisé).
fn encoder_name(codec: &str) -> &'static str {
    if codec == "h264" { "h264_nvenc" } else { "hevc_nvenc" }
}

/// Arguments du test (même profil que `build_ffmpeg_args`, sans audio ni sous-titres).
/// H.264 : NVENC ne fait pas de 10 bits → `high` + `yuv420p` (ni main10 ni p010le).
fn test_args(codec: &str) -> Vec<String> {
    let (enc, profile, pix_fmt) = if codec == "h264" {
        ("h264_nvenc", "high", "yuv420p")
    } else {
        ("hevc_nvenc", "main10", "p010le")
    };
    [
        "-hide_banner", "-nostdin", "-loglevel", "error",
        "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=24:duration=1",
        "-frames:v", "24",
        "-c:v", enc, "-profile:v", profile, "-pix_fmt", pix_fmt,
        "-preset", "p4", "-cq", "28",
        "-f", "null", "-",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect()
}

/// Cause probable d'un échec, d'après la sortie d'erreur de FFmpeg et le codec testé.
fn diagnose(stderr: &str, codec: &str) -> Option<String> {
    let s = stderr.to_lowercase();
    let has = |needle: &str| s.contains(needle);
    let enc = encoder_name(codec);

    if has("unknown encoder") || has(&format!("encoder '{enc}' not found")) {
        Some(format!("Ce FFmpeg ne contient pas l'encodeur {enc} : utilisez une build « gpl » complète (Paramètres › FFmpeg › télécharger)."))
    } else if has("cannot load nvcuda") || has("could not dynamically load cuda") || has("no nvenc capable devices") {
        Some("Aucun GPU NVIDIA compatible NVENC n'a été trouvé ou le pilote NVIDIA est absent : installez ou mettez à jour le pilote NVIDIA.".into())
    } else if has("driver does not support the required nvenc api version") || has("minimum required nvidia driver") {
        Some("Le pilote NVIDIA est trop ancien pour cette version de FFmpeg : mettez-le à jour.".into())
    } else if has("openencodesessionex failed") || has("out of memory") || has("incompatible client key") {
        Some("Le GPU refuse d'ouvrir une session d'encodage (trop de sessions NVENC ouvertes, mémoire vidéo saturée ou clé incompatible) : fermez les autres applications d'encodage et réessayez.".into())
    } else if codec != "h264" && has("main10") && (has("profile") || has("not supported")) {
        // Propre à HEVC : le H.264 NVENC est 8 bits, il n'utilise jamais main10.
        Some("Ce GPU ne gère pas l'encodage HEVC 10 bits (main10) : il faut une carte NVIDIA plus récente.".into())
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
/// le FFmpeg configuré. `codec` : « hevc » (défaut) ou « h264 ».
#[tauri::command]
pub async fn test_encoder(path: Option<String>, codec: Option<String>) -> Result<EncoderTestResult, String> {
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

    let codec = normalize_codec(codec.as_deref());
    let started = Instant::now();
    let mut cmd = tokio::process::Command::new(&ffmpeg);
    cmd.args(test_args(codec))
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
        hint: diagnose(&stderr, codec),
        detail: tail_detail(&stderr),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Valeur qui suit l'option `key` dans `args`.
    fn val<'a>(args: &'a [String], key: &str) -> &'a str {
        let pos = args.iter().position(|x| x == key).unwrap_or_else(|| panic!("option {key} absente"));
        &args[pos + 1]
    }

    #[test]
    fn test_args_hevc_utilise_le_meme_profil_que_l_encodage() {
        let a = test_args("hevc");
        assert_eq!(val(&a, "-c:v"), "hevc_nvenc");
        assert_eq!(val(&a, "-profile:v"), "main10");
        assert_eq!(val(&a, "-pix_fmt"), "p010le");
        assert_eq!(a.last().unwrap(), "-");
    }

    #[test]
    fn test_args_h264_est_en_high_8_bits() {
        let a = test_args("h264");
        assert_eq!(val(&a, "-c:v"), "h264_nvenc");
        assert_eq!(val(&a, "-profile:v"), "high");
        assert_eq!(val(&a, "-pix_fmt"), "yuv420p");
        // pas de 10 bits en H.264 NVENC
        assert!(!a.iter().any(|x| x == "main10" || x == "p010le"));
        // le reste de la ligne est celui du test HEVC
        assert_eq!(val(&a, "-preset"), "p4");
        assert_eq!(val(&a, "-cq"), "28");
        assert_eq!(a.last().unwrap(), "-");
    }

    #[test]
    fn normalize_codec_par_defaut_hevc() {
        assert_eq!(normalize_codec(None), "hevc");
        assert_eq!(normalize_codec(Some("hevc")), "hevc");
        assert_eq!(normalize_codec(Some("h264")), "h264");
        assert_eq!(normalize_codec(Some(" H264 ")), "h264");
        assert_eq!(normalize_codec(Some("")), "hevc");
        assert_eq!(normalize_codec(Some("av1")), "hevc");
    }

    #[test]
    fn diagnose_reconnait_les_causes_courantes() {
        for codec in ["hevc", "h264"] {
            let enc = encoder_name(codec);
            assert!(diagnose(&format!("Unknown encoder '{enc}'"), codec).unwrap().contains(enc));
            assert!(diagnose(&format!("[{enc}] Cannot load nvcuda.dll"), codec).unwrap().contains("pilote"));
            assert!(diagnose("No NVENC capable devices found", codec).unwrap().contains("GPU"));
            assert!(diagnose("Driver does not support the required nvenc API version. Required: 13.0", codec)
                .unwrap().contains("trop ancien"));
            assert!(diagnose("OpenEncodeSessionEx failed: out of memory (10)", codec).unwrap().contains("session"));
            assert!(diagnose("quelque chose d'inattendu", codec).is_none());
        }
    }

    #[test]
    fn diagnose_nomme_l_encodeur_du_codec_teste() {
        let h = diagnose("Encoder 'h264_nvenc' not found", "h264").unwrap();
        assert!(h.contains("h264_nvenc") && !h.contains("hevc_nvenc"));
        let e = diagnose("Unknown encoder 'hevc_nvenc'", "hevc").unwrap();
        assert!(e.contains("hevc_nvenc") && !e.contains("h264_nvenc"));
    }

    #[test]
    fn diagnose_main10_est_propre_a_hevc() {
        let err = "Profile main10 not supported";
        assert!(diagnose(err, "hevc").unwrap().contains("10 bits"));
        assert!(diagnose(err, "h264").is_none());
    }

    #[test]
    fn tail_detail_garde_les_dernieres_lignes_non_vides() {
        let txt = "a\n\nb\nc\nd\ne\nf\ng\n";
        assert_eq!(tail_detail(txt), "b\nc\nd\ne\nf\ng");
        assert_eq!(tail_detail(""), "");
        assert!(tail_detail(&"x".repeat(2000)).chars().count() <= 601);
    }
}
