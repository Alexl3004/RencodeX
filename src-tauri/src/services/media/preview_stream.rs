//! Aperçu vidéo À LA DEMANDE du calage : un flux MP4 fragmenté (H.264 + AAC) produit par ffmpeg depuis une position
//! quelconque du fichier et lu par la WebView via Media Source Extensions. Remplace l'attente des 3 extraits du proxy :
//! les premières images arrivent en moins d'une seconde et on peut se placer n'importe où.
//!
//! - Copie DIRECTE quand la WebView sait lire la vidéo d'origine (H.264, AV1 ; décidé côté front, `streamCopy.ts`) :
//!   aucun réencodage, première image en ~0,1 s. Le flux garde alors les temps réels du fichier et commence à l'image
//!   clé qui précède la position demandée.
//! - Sinon, encodage sur la carte graphique, images gardées de bout en bout dans sa mémoire (décodage CUDA,
//!   `scale_cuda`, NVENC) : ~0,4 s en 1080p, ~0,6 s en 4K. Repli automatique sur le processeur (x264 `ultrafast`) si la
//!   carte ne sait pas décoder ce codec. Le choix qui marche est mémorisé par codec.
//! - Rien n'est envoyé avant la première image (`moof`) : l'en-tête MP4 part avant que le décodage n'échoue, et un
//!   flux déjà commencé ne pourrait plus changer d'encodeur.
//! - Flux continu jusqu'à la fin du fichier, avec contre-pression : quand le front a assez d'avance, il met le flux en
//!   pause, on cesse de lire la sortie d'ffmpeg, qui se bloque sur son tube (aucun calcul inutile).
//! - Horodatage (réencodage) : la sortie commence à 0 à la position demandée ; le front place les données avec
//!   `timestampOffset`.
//! - Variante audio seul (piste audio décalée écoutée à part pendant un calage audio) : AAC sans vidéo, très léger.

use std::collections::HashMap;
use std::process::Stdio;
use std::sync::Mutex;
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

/// Hauteur maximale de l'aperçu (même plafond que le proxy) : le calage n'a pas besoin de plus.
pub const MAX_HEIGHT: u32 = 720;
/// Hauteur de l'aperçu réencodé par le processeur (repli) : moins de calcul, démarrage plus rapide.
pub const MAX_HEIGHT_CPU: u32 = 540;
/// Largeur de l'image fixe montrée pendant un saut.
const FRAME_WIDTH: u32 = 960;
/// Sans première image dans ce délai, la carte graphique est abandonnée pour ce flux. Large : au tout premier usage
/// après une mise à jour du pilote NVIDIA, celui-ci compile ses fonctions pendant ~7 s (voir `warm_up`).
const FIRST_IMAGE_TIMEOUT: Duration = Duration::from_secs(12);
/// Taille maximale d'un envoi vers la WebView.
pub const CHUNK_BYTES: usize = 512 * 1024;
/// Octets envoyés que la WebView n'a pas encore reçus, au plus. Sans cette limite, une copie directe (des centaines de
/// Mo/s) empile des milliers d'envois : l'interface se fige et l'ordre de pause arrive derrière eux.
const MAX_IN_FLIGHT: u64 = 4 * 1024 * 1024;
/// Attente de la suite d'un morceau : le tube livre par 64 Ko, les regrouper divise le nombre d'envois.
const GATHER: Duration = Duration::from_millis(4);

/// Contrôle de débit, piloté par le front.
#[derive(Debug, Clone, Copy, Default)]
pub struct Flow {
    pub paused: bool,
    /// Total des octets reçus par la WebView.
    pub received: u64,
}

impl Flow {
    /// Faut-il attendre avant de lire la suite, après `sent` octets envoyés ?
    fn holds(&self, sent: u64) -> bool {
        self.paused || sent.saturating_sub(self.received) >= MAX_IN_FLIGHT
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Encoder {
    /// Vidéo d'origine recopiée, sans réencodage.
    Copy,
    /// Décodage, mise à l'échelle et encodage sur la carte (le cas normal : l'app exige une carte NVIDIA).
    Nvenc,
    /// libx264 `ultrafast` sur le processeur (repli).
    X264,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StreamSpec {
    pub src: String,
    /// Position de départ dans le fichier (ms, relative au début, comme `-ss`).
    pub start_ms: u64,
    pub audio_index: u32,
    pub audio_only: bool,
    /// Codec vidéo du fichier (« hevc », « av1 »…), nom ffprobe.
    pub codec: String,
    /// Recopier la vidéo sans la réencoder (la WebView sait la lire).
    pub copy: bool,
}

#[derive(Debug)]
pub enum StreamError {
    Cancelled,
    Spawn(String),
    Ffmpeg(String),
}

impl std::fmt::Display for StreamError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            StreamError::Cancelled => write!(f, "Aperçu annulé."),
            StreamError::Spawn(e) => write!(f, "Impossible de lancer ffmpeg : {e}"),
            StreamError::Ffmpeg(e) => write!(f, "L'aperçu n'a pas pu être généré ({e})."),
        }
    }
}

/// Encodeur qui marche, par codec d'origine (évite de retenter à chaque saut une carte qui ne sait pas le décoder).
static WORKING: Mutex<Option<HashMap<String, Encoder>>> = Mutex::new(None);

fn known_for(codec: &str) -> Option<Encoder> {
    WORKING.lock().unwrap_or_else(|e| e.into_inner()).as_ref().and_then(|m| m.get(codec).copied())
}

fn remember(codec: &str, enc: Encoder) {
    WORKING.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new).insert(codec.to_string(), enc);
}

/// Encodeurs à essayer, dans l'ordre. Copie directe : elle seule, le front relance un flux réencodé si elle échoue.
pub fn candidates(copy: bool, known: Option<Encoder>) -> Vec<Encoder> {
    match known {
        _ if copy => vec![Encoder::Copy],
        Some(Encoder::X264) => vec![Encoder::X264],
        _ => vec![Encoder::Nvenc, Encoder::X264],
    }
}

/// Message de ffmpeg disant que la carte ne décode pas cette vidéo (il continue sinon, une erreur par image).
fn is_hwaccel_refusal(line: &str) -> bool {
    line.contains("Failed setup for format cuda") || line.contains("doesn't support hardware accelerated")
}

fn secs(ms: u64) -> String {
    format!("{}.{:03}", ms / 1000, ms % 1000)
}

/// Arguments ffmpeg du flux (seek AVANT `-i` : rapide, et exact quand on réencode).
/// Les guillemets simples du filtre `scale` sont interprétés par ffmpeg (virgule de `min()` protégée), pas par un shell.
pub fn build_stream_args(spec: &StreamSpec, enc: Encoder) -> Vec<String> {
    let mut a: Vec<String> = Vec::new();
    let mut push = |xs: &[&str]| a.extend(xs.iter().map(|x| x.to_string()));
    push(&["-hide_banner", "-nostdin", "-loglevel", "error"]);
    let copy = enc == Encoder::Copy && !spec.audio_only;
    if enc == Encoder::Nvenc && !spec.audio_only {
        push(&["-hwaccel", "cuda", "-hwaccel_output_format", "cuda"]);
    }
    if copy {
        // Temps réels conservés, et audio pris lui aussi depuis l'image clé.
        push(&["-copyts", "-noaccurate_seek"]);
    }
    push(&["-ss", &secs(spec.start_ms), "-i", &spec.src]);
    let audio_map = format!("0:a:{}?", spec.audio_index);
    if spec.audio_only {
        push(&["-map", &audio_map, "-vn", "-sn", "-dn"]);
    } else {
        push(&["-map", "0:v:0", "-map", &audio_map, "-sn", "-dn", "-map_chapters", "-1"]);
        match enc {
            Encoder::Copy => {
                push(&["-c:v", "copy", "-avoid_negative_ts", "disabled"]);
                if spec.codec == "hevc" {
                    push(&["-tag:v", "hvc1"]); // seule étiquette acceptée par Media Source
                }
            }
            // Pas de `-tune ll` : avec l'audio, il produisait des fragments illisibles sur les longs flux (ffmpeg 7).
            Encoder::Nvenc => {
                let vf = format!("scale_cuda=-2:'min({MAX_HEIGHT},ih)':format=yuv420p");
                push(&["-vf", &vf, "-c:v", "h264_nvenc", "-preset", "p1", "-rc", "constqp", "-qp", "26"]);
            }
            Encoder::X264 => {
                let vf = format!("scale=-2:'min({MAX_HEIGHT_CPU},ih)':flags=fast_bilinear,format=yuv420p");
                push(&["-vf", &vf, "-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency", "-crf", "26"]);
            }
        }
        if !copy {
            // Profil Main sans images B : horodatages simples pour Media Source ; une image clé par seconde.
            push(&["-profile:v", "main", "-bf", "0", "-force_key_frames", "expr:gte(t,n_forced*1)"]);
        }
    }
    push(&["-c:a", "aac", "-b:a", "128k", "-ac", "2", "-f", "mp4"]);
    // Fragments courts (0,2 s) : le lecteur peut démarrer dès les premières images (mesuré : ~1 s au lieu de ~2,2 s
    // avec un fragment par image clé). Chaque trame audio étant « clé », l'audio seul fragmente à la durée uniquement.
    let flags = match (spec.audio_only, copy) {
        (true, _) => "empty_moov+default_base_moof",
        // `frag_discont` : les fragments portent le temps réel au lieu de repartir de 0.
        (false, true) => "empty_moov+default_base_moof+frag_discont",
        (false, false) => "frag_keyframe+empty_moov+default_base_moof",
    };
    push(&["-movflags", flags, "-frag_duration", "200000"]);
    push(&["pipe:1"]);
    a
}

/// Produit le flux et le passe morceau par morceau à `on_chunk`. Rend la main à la fin du fichier, à l'annulation ou
/// sur erreur. `flow` : en pause, ou trop d'octets pas encore reçus, on cesse de lire la sortie d'ffmpeg (contre-pression).
pub async fn run_stream(
    ffmpeg: &str,
    spec: &StreamSpec,
    cancel: &CancellationToken,
    mut flow: watch::Receiver<Flow>,
    on_chunk: impl Fn(Vec<u8>) -> bool,
) -> Result<(), StreamError> {
    let mut last_err = StreamError::Ffmpeg("aucun encodeur".into());
    for enc in candidates(spec.copy && !spec.audio_only, known_for(&spec.codec)) {
        match run_with(ffmpeg, spec, enc, cancel, &mut flow, &on_chunk).await {
            Ok(()) => return Ok(()),
            Err(Attempt::Started(e)) => return Err(e),
            Err(Attempt::NoOutput(e)) => {
                if matches!(e, StreamError::Cancelled) {
                    return Err(e);
                }
                last_err = e;
            }
        }
    }
    Err(last_err)
}

enum Attempt {
    /// Échec avant la moindre donnée : on peut essayer l'encodeur suivant.
    NoOutput(StreamError),
    /// Échec après le début du flux : définitif.
    Started(StreamError),
}

async fn run_with(
    ffmpeg: &str,
    spec: &StreamSpec,
    enc: Encoder,
    cancel: &CancellationToken,
    flow: &mut watch::Receiver<Flow>,
    on_chunk: &impl Fn(Vec<u8>) -> bool,
) -> Result<(), Attempt> {
    let mut cmd = tokio::process::Command::new(ffmpeg);
    cmd.args(build_stream_args(spec, enc)).stdout(Stdio::piped()).stderr(Stdio::piped()).stdin(Stdio::null()).kill_on_drop(true);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);
    let mut child = cmd.spawn().map_err(|e| Attempt::NoOutput(StreamError::Spawn(e.to_string())))?;

    // stderr drainé en tâche pour ne jamais bloquer ffmpeg ; on garde la dernière ligne pour le message d'erreur.
    let stderr = child.stderr.take();
    let refused = CancellationToken::new();
    let on_refusal = refused.clone();
    let err_task = tokio::spawn(async move {
        let mut tail = String::new();
        if let Some(se) = stderr {
            let mut lines = BufReader::new(se).lines();
            while let Ok(Some(l)) = lines.next_line().await {
                if is_hwaccel_refusal(&l) {
                    on_refusal.cancel();
                }
                tail = l;
            }
        }
        tail
    });

    let mut out = child.stdout.take().ok_or_else(|| Attempt::NoOutput(StreamError::Spawn("stdout".into())))?;
    let mut buf = vec![0u8; CHUNK_BYTES];
    let mut started = false;
    let mut sent: u64 = 0;
    // En-tête MP4 retenu jusqu'à la première image.
    let mut held: Vec<u8> = Vec::new();
    let deadline = tokio::time::Instant::now() + FIRST_IMAGE_TIMEOUT;
    let fail = |started: bool, e: StreamError| if started { Attempt::Started(e) } else { Attempt::NoOutput(e) };

    loop {
        // Contre-pression : on attend la reprise sans lire (ffmpeg se bloque sur son tube plein).
        while flow.borrow().holds(sent) {
            tokio::select! {
                _ = cancel.cancelled() => {
                    let _ = child.kill().await;
                    return Err(fail(started, StreamError::Cancelled));
                }
                r = flow.changed() => if r.is_err() { break; }
            }
        }
        tokio::select! {
            _ = cancel.cancelled() => {
                let _ = child.kill().await;
                return Err(fail(started, StreamError::Cancelled));
            }
            _ = refused.cancelled(), if !started && enc == Encoder::Nvenc => {
                let _ = child.kill().await;
                return Err(Attempt::NoOutput(StreamError::Ffmpeg("décodage impossible sur la carte graphique".into())));
            }
            _ = tokio::time::sleep_until(deadline), if !started && enc == Encoder::Nvenc => {
                let _ = child.kill().await;
                return Err(Attempt::NoOutput(StreamError::Ffmpeg("carte graphique sans réponse".into())));
            }
            r = out.read(&mut buf) => match r {
                Ok(0) => break,
                Ok(mut n) => {
                    while started && n < CHUNK_BYTES {
                        match tokio::time::timeout(GATHER, out.read(&mut buf[n..])).await {
                            Ok(Ok(more)) if more > 0 => n += more,
                            _ => break, // rien de plus tout de suite (fin ou erreur : revues au prochain tour)
                        }
                    }
                    let chunk = if started {
                        buf[..n].to_vec()
                    } else {
                        held.extend_from_slice(&buf[..n]);
                        if !held.windows(4).any(|w| w == b"moof") {
                            continue;
                        }
                        started = true;
                        if enc != Encoder::Copy && !spec.audio_only {
                            remember(&spec.codec, enc);
                        }
                        std::mem::take(&mut held)
                    };
                    sent += chunk.len() as u64;
                    if !on_chunk(chunk) {
                        // La WebView n'écoute plus (vue fermée) : on arrête.
                        let _ = child.kill().await;
                        return Err(Attempt::Started(StreamError::Cancelled));
                    }
                }
                Err(e) => {
                    let _ = child.kill().await;
                    return Err(fail(started, StreamError::Ffmpeg(e.to_string())));
                }
            }
        }
    }
    let status = child.wait().await.map_err(|e| fail(started, StreamError::Spawn(e.to_string())))?;
    if cancel.is_cancelled() {
        return Err(fail(started, StreamError::Cancelled));
    }
    if !status.success() {
        let tail = err_task.await.unwrap_or_default();
        let msg = format!("code {} {}", status.code().unwrap_or(-1), tail.chars().take(200).collect::<String>());
        return Err(fail(started, StreamError::Ffmpeg(msg)));
    }
    if !started {
        return Err(Attempt::NoOutput(StreamError::Ffmpeg("aucune donnée produite".into())));
    }
    Ok(())
}

// ── Image fixe et chauffe ───────────────────────────────────────────────────

/// Image clé la plus proche avant `start_ms`, en JPEG : seule cette image est décodée (~0,1 à 0,3 s).
pub fn build_frame_args(src: &str, start_ms: u64) -> Vec<String> {
    let vf = format!("scale='min({FRAME_WIDTH},iw)':-2:flags=fast_bilinear");
    [
        "-hide_banner", "-nostdin", "-loglevel", "error", "-skip_frame", "nokey", "-noaccurate_seek", "-ss", &secs(start_ms), "-i", src,
        "-map", "0:v:0", "-frames:v", "1", "-vf", &vf, "-q:v", "4", "-f", "mjpeg", "pipe:1",
    ]
    .iter()
    .map(|x| x.to_string())
    .collect()
}

fn quiet_command(ffmpeg: &str) -> tokio::process::Command {
    let mut cmd = tokio::process::Command::new(ffmpeg);
    cmd.stdin(Stdio::null()).kill_on_drop(true);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);
    cmd
}

/// Image fixe montrée pendant qu'un saut charge la vidéo.
pub async fn still_frame(ffmpeg: &str, src: &str, start_ms: u64) -> Result<Vec<u8>, StreamError> {
    let out = quiet_command(ffmpeg).args(build_frame_args(src, start_ms)).output().await.map_err(|e| StreamError::Spawn(e.to_string()))?;
    if out.stdout.is_empty() {
        return Err(StreamError::Ffmpeg("aucune image".into()));
    }
    Ok(out.stdout)
}

/// Minuscule encodage sur la carte graphique, sans fichier : le pilote NVIDIA compile `scale_cuda` à son premier usage
/// (~7 s, une fois par version du pilote). Fait en arrière-plan, ce délai ne tombe pas sur l'ouverture du Studio.
pub async fn warm_up(ffmpeg: &str) {
    let args = [
        "-v", "error", "-nostdin", "-init_hw_device", "cuda=c", "-filter_hw_device", "c", "-f", "lavfi", "-i", "color=s=640x360:r=24:d=0.2",
        "-vf", "format=p010le,hwupload,scale_cuda=-2:240:format=yuv420p", "-c:v", "h264_nvenc", "-f", "null", "-",
    ];
    let _ = quiet_command(ffmpeg).args(args).output().await;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec(audio_only: bool) -> StreamSpec {
        StreamSpec { src: "C:/v/film.mkv".into(), start_ms: 90_500, audio_index: 1, audio_only, codec: "hevc".into(), copy: false }
    }
    fn at(args: &[String], flag: &str) -> Option<String> {
        args.iter().position(|a| a == flag).and_then(|i| args.get(i + 1).cloned())
    }

    #[test]
    fn nvenc_video_args() {
        let a = build_stream_args(&spec(false), Encoder::Nvenc);
        assert_eq!(at(&a, "-hwaccel").as_deref(), Some("cuda"));
        assert_eq!(at(&a, "-ss").as_deref(), Some("90.500"));
        assert_eq!(at(&a, "-c:v").as_deref(), Some("h264_nvenc"));
        assert_eq!(at(&a, "-bf").as_deref(), Some("0"));
        assert_eq!(at(&a, "-vf").as_deref(), Some("scale_cuda=-2:'min(720,ih)':format=yuv420p"));
        assert_eq!(at(&a, "-hwaccel_output_format").as_deref(), Some("cuda"));
        assert_eq!(at(&a, "-movflags").as_deref(), Some("frag_keyframe+empty_moov+default_base_moof"));
        assert_eq!(at(&a, "-frag_duration").as_deref(), Some("200000"));
        assert!(a.iter().any(|x| x == "0:a:1?"));
        assert!(!a.iter().any(|x| x == "ll"));
        assert_eq!(a.last().map(String::as_str), Some("pipe:1"));
        // -ss avant -i (seek rapide)
        let ss = a.iter().position(|x| x == "-ss").unwrap();
        let i = a.iter().position(|x| x == "-i").unwrap();
        assert!(ss < i);
    }

    #[test]
    fn x264_fallback_has_no_hwaccel() {
        let a = build_stream_args(&spec(false), Encoder::X264);
        assert!(at(&a, "-hwaccel").is_none());
        assert_eq!(at(&a, "-c:v").as_deref(), Some("libx264"));
        assert_eq!(at(&a, "-preset").as_deref(), Some("ultrafast"));
    }

    #[test]
    fn audio_only_args() {
        let a = build_stream_args(&spec(true), Encoder::Nvenc);
        assert!(at(&a, "-hwaccel").is_none());
        assert!(a.iter().any(|x| x == "-vn"));
        assert!(at(&a, "-c:v").is_none());
        assert_eq!(at(&a, "-movflags").as_deref(), Some("empty_moov+default_base_moof"));
        assert_eq!(at(&a, "-frag_duration").as_deref(), Some("200000"));
    }

    #[test]
    fn candidates_order() {
        assert_eq!(candidates(false, None), vec![Encoder::Nvenc, Encoder::X264]);
        assert_eq!(candidates(false, Some(Encoder::X264)), vec![Encoder::X264]);
        assert_eq!(candidates(false, Some(Encoder::Nvenc)), vec![Encoder::Nvenc, Encoder::X264]);
        assert_eq!(candidates(true, Some(Encoder::X264)), vec![Encoder::Copy]);
    }

    #[test]
    fn copy_keeps_the_video_and_its_real_times() {
        let a = build_stream_args(&StreamSpec { codec: "h264".into(), copy: true, ..spec(false) }, Encoder::Copy);
        assert_eq!(at(&a, "-c:v").as_deref(), Some("copy"));
        assert!(at(&a, "-vf").is_none() && at(&a, "-hwaccel").is_none() && at(&a, "-tag:v").is_none());
        assert!(a.iter().any(|x| x == "-copyts") && a.iter().any(|x| x == "-noaccurate_seek"));
        assert_eq!(at(&a, "-avoid_negative_ts").as_deref(), Some("disabled"));
        assert!(at(&a, "-movflags").unwrap().contains("frag_discont"));
        let h = build_stream_args(&StreamSpec { copy: true, ..spec(false) }, Encoder::Copy);
        assert_eq!(at(&h, "-tag:v").as_deref(), Some("hvc1"));
    }

    #[test]
    fn flow_limits_what_is_in_flight() {
        let f = Flow { paused: false, received: 1000 };
        assert!(!f.holds(1000) && !f.holds(1000 + MAX_IN_FLIGHT - 1));
        assert!(f.holds(1000 + MAX_IN_FLIGHT));
        assert!(Flow { paused: true, received: 0 }.holds(0));
    }

    #[test]
    fn known_encoder_is_kept_per_codec() {
        remember("codec-a", Encoder::X264);
        assert_eq!(known_for("codec-a"), Some(Encoder::X264));
        assert_eq!(known_for("codec-b"), None);
    }

    #[test]
    fn detects_a_card_that_cannot_decode() {
        assert!(is_hwaccel_refusal("[av1 @ 0] Failed setup for format cuda: hwaccel initialisation returned error."));
        assert!(!is_hwaccel_refusal("[hevc @ 0] Could not find ref with POC 12"));
    }

    #[test]
    fn still_frame_decodes_only_the_key_frame() {
        let a = build_frame_args("C:/v/film.mkv", 90_500);
        assert_eq!(at(&a, "-skip_frame").as_deref(), Some("nokey"));
        assert_eq!(at(&a, "-frames:v").as_deref(), Some("1"));
        assert!(a.iter().position(|x| x == "-ss") < a.iter().position(|x| x == "-i"));
    }
}
