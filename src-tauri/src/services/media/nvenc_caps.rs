//! Options NVENC que la carte ne gère pas toujours.
//!
//! L'AQ temporelle manque sur certaines cartes, parfois pour un seul codec (GTX 1650 Ti : acceptée en H.264, refusée
//! en H.265). FFmpeg n'ouvre alors pas l'encodeur et tout le fichier échoue. On l'essaie donc une fois par FFmpeg et
//! par codec, et on la retire du job seulement si la carte la refuse clairement.

use std::collections::HashMap;
use std::path::Path;
use std::time::Duration;

use tokio::sync::Mutex;

use crate::models::EncodeJob;

const TIMEOUT: Duration = Duration::from_secs(15);

/// Réponses sûres de la carte, gardées jusqu'à la fermeture de l'app : (FFmpeg, codec) → AQ temporelle gérée.
static TEMPORAL_AQ: Mutex<Option<HashMap<(String, &'static str), bool>>> = Mutex::const_new(None);

fn codec_of(job: &EncodeJob) -> &'static str {
    if job.video_codec.eq_ignore_ascii_case("h264") { "h264" } else { "hevc" }
}

/// Quelques images de mire avec l'AQ temporelle. `warning` : FFmpeg n'écrit la cause qu'à ce niveau.
fn probe_args(codec: &str) -> Vec<&'static str> {
    let (enc, profile, pix_fmt) = match codec {
        "h264" => ("h264_nvenc", "high", "yuv420p"),
        _ => ("hevc_nvenc", "main10", "p010le"),
    };
    vec![
        "-hide_banner", "-nostdin", "-loglevel", "warning",
        "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=24:duration=1",
        "-frames:v", "2",
        "-c:v", enc, "-profile:v", profile, "-pix_fmt", pix_fmt,
        "-temporal-aq", "1", "-f", "null", "-",
    ]
}

/// `Some` si la réponse est sûre. `None` : l'essai a échoué pour une autre raison (pilote, session occupée…).
fn read_probe(success: bool, stderr: &str) -> Option<bool> {
    if success {
        Some(true)
    } else if stderr.to_lowercase().contains("temporal aq not supported") {
        Some(false)
    } else {
        None
    }
}

/// La carte gère-t-elle l'AQ temporelle pour ce codec ? `None` : réponse impossible (pilote, FFmpeg, session occupée…).
pub async fn temporal_aq(ffmpeg: &Path, codec: &'static str) -> Option<bool> {
    let key = (ffmpeg.to_string_lossy().to_string(), codec);
    // Verrou gardé pendant l'essai : deux demandes simultanées ne lancent qu'un seul FFmpeg.
    let mut cache = TEMPORAL_AQ.lock().await;
    if let Some(known) = cache.as_ref().and_then(|c| c.get(&key)) {
        return Some(*known);
    }
    let mut cmd = tokio::process::Command::new(ffmpeg);
    cmd.args(probe_args(codec)).kill_on_drop(true);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x0800_0000);
    let Ok(Ok(out)) = tokio::time::timeout(TIMEOUT, cmd.output()).await else {
        return None;
    };
    let answer = read_probe(out.status.success(), &String::from_utf8_lossy(&out.stderr))?;
    cache.get_or_insert_with(HashMap::new).insert(key, answer);
    Some(answer)
}

/// Oublie les réponses gardées : le prochain appel refait l'essai.
pub async fn forget() {
    *TEMPORAL_AQ.lock().await = None;
}

/// Copie du job sans l'AQ temporelle, avec l'avertissement à afficher, si la carte la refuse. `None` : rien à changer.
pub async fn prepare(ffmpeg: &Path, job: &EncodeJob) -> Option<(EncodeJob, String)> {
    if job.video_mode == "copy" || !job.temporal_aq {
        return None;
    }
    let codec = codec_of(job);
    // Dans le doute, le réglage choisi est gardé : l'encodage donnera la vraie cause.
    if temporal_aq(ffmpeg, codec).await != Some(false) {
        return None;
    }
    let label = if codec == "h264" { "H.264" } else { "H.265" };
    Some((
        EncodeJob { temporal_aq: false, ..job.clone() },
        format!("AQ temporelle non gérée par cette carte graphique en {label} : encodage sans cette option"),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn job() -> EncodeJob {
        serde_json::from_str(include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../shared/encode_job_contract.json")))
            .expect("fixture EncodeJob")
    }

    #[test]
    fn seul_un_refus_explicite_retire_l_option() {
        // Vraie sortie de FFmpeg sur une GTX 1650 Ti.
        let refus = "[hevc_nvenc @ 000001d0] Temporal AQ not supported\n[hevc_nvenc @ 000001d0] No capable devices found";
        assert_eq!(read_probe(false, refus), Some(false));
        assert_eq!(read_probe(true, ""), Some(true));
        assert_eq!(read_probe(false, "[hevc_nvenc @ 1] Cannot load nvcuda.dll"), None);
        assert_eq!(read_probe(false, "OpenEncodeSessionEx failed: out of memory (10)"), None);
    }

    #[test]
    fn l_essai_utilise_l_encodeur_du_codec() {
        assert!(probe_args("hevc").contains(&"hevc_nvenc") && probe_args("hevc").contains(&"p010le"));
        assert!(probe_args("h264").contains(&"h264_nvenc") && probe_args("h264").contains(&"yuv420p"));
    }

    #[tokio::test]
    async fn rien_a_changer_sans_aq_temporelle_en_copie_ou_sans_ffmpeg() {
        let absent = Path::new("ffmpeg-absent-du-disque.exe");
        let sans = EncodeJob { temporal_aq: false, ..job() };
        assert!(prepare(absent, &sans).await.is_none());
        let copie = EncodeJob { temporal_aq: true, video_mode: "copy".into(), ..job() };
        assert!(prepare(absent, &copie).await.is_none());
        // Essai impossible : le réglage choisi est gardé.
        let avec = EncodeJob { temporal_aq: true, video_mode: "encode".into(), ..job() };
        assert!(prepare(absent, &avec).await.is_none());
    }

    #[tokio::test]
    async fn un_refus_connu_retire_seulement_l_aq_temporelle() {
        let ffmpeg = Path::new("ffmpeg-de-test-refus.exe");
        TEMPORAL_AQ.lock().await.get_or_insert_with(HashMap::new)
            .insert((ffmpeg.to_string_lossy().to_string(), "hevc"), false);
        let avec = EncodeJob {
            temporal_aq: true, spatial_aq: true, video_mode: "encode".into(), video_codec: "hevc".into(), ..job()
        };
        let (out, message) = prepare(ffmpeg, &avec).await.expect("job adapté");
        assert!(!out.temporal_aq && out.spatial_aq);
        assert!(message.contains("H.265"));
    }
}
