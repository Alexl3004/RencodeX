//! Aperçu vidéo À LA DEMANDE du calage : un flux MP4 fragmenté (H.264 + AAC) produit par ffmpeg depuis une position
//! quelconque du fichier et lu par la WebView via Media Source Extensions. Remplace l'attente des 3 extraits du proxy :
//! les premières images arrivent en moins d'une seconde et on peut se placer n'importe où.
//!
//! - Encodage sur la carte graphique (NVENC, décodage CUDA) ; repli automatique sur x264 `ultrafast` si NVENC est
//!   indisponible. Le premier encodeur qui produit des données est mémorisé pour les flux suivants.
//! - Flux continu jusqu'à la fin du fichier, avec contre-pression : quand le front a assez d'avance, il met le flux en
//!   pause, on cesse de lire la sortie d'ffmpeg, qui se bloque sur son tube (aucun calcul inutile).
//! - Horodatage : la sortie commence à 0 à la position demandée ; le front place les données avec `timestampOffset`.
//! - Variante audio seul (piste audio décalée écoutée à part pendant un calage audio) : AAC sans vidéo, très léger.

use std::process::Stdio;
use std::sync::Mutex;

use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

/// Hauteur maximale de l'aperçu (même plafond que le proxy) : le calage n'a pas besoin de plus.
pub const MAX_HEIGHT: u32 = 720;
/// Taille maximale d'un envoi vers la WebView.
pub const CHUNK_BYTES: usize = 512 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Encoder {
    /// h264_nvenc + décodage CUDA (le cas normal : l'app exige une carte NVIDIA).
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

/// Encodeur qui a fonctionné en dernier (évite de retenter NVENC à chaque flux sur une machine sans).
static WORKING: Mutex<Option<Encoder>> = Mutex::new(None);

/// Encodeurs à essayer, dans l'ordre.
pub fn candidates(known: Option<Encoder>) -> Vec<Encoder> {
    match known {
        Some(Encoder::X264) => vec![Encoder::X264],
        Some(Encoder::Nvenc) => vec![Encoder::Nvenc, Encoder::X264],
        None => vec![Encoder::Nvenc, Encoder::X264],
    }
}

fn secs(ms: u64) -> String {
    format!("{}.{:03}", ms / 1000, ms % 1000)
}

/// Arguments ffmpeg du flux (seek AVANT `-i` : rapide, et exact puisqu'on réencode).
/// Les guillemets simples du filtre `scale` sont interprétés par ffmpeg (virgule de `min()` protégée), pas par un shell.
pub fn build_stream_args(spec: &StreamSpec, enc: Encoder) -> Vec<String> {
    let mut a: Vec<String> = Vec::new();
    let mut push = |xs: &[&str]| a.extend(xs.iter().map(|x| x.to_string()));
    push(&["-hide_banner", "-nostdin", "-loglevel", "error"]);
    if enc == Encoder::Nvenc && !spec.audio_only {
        push(&["-hwaccel", "cuda"]);
    }
    push(&["-ss", &secs(spec.start_ms), "-i", &spec.src]);
    let audio_map = format!("0:a:{}?", spec.audio_index);
    if spec.audio_only {
        push(&["-map", &audio_map, "-vn", "-sn", "-dn"]);
    } else {
        let vf = format!("scale=-2:'min({MAX_HEIGHT},ih)',format=yuv420p");
        push(&["-map", "0:v:0", "-map", &audio_map, "-sn", "-dn", "-vf", &vf]);
        match enc {
            // Pas de `-tune ll` : avec l'audio, il produisait des fragments illisibles sur les longs flux (ffmpeg 7).
            Encoder::Nvenc => push(&["-c:v", "h264_nvenc", "-preset", "p1", "-rc", "constqp", "-qp", "26"]),
            Encoder::X264 => push(&["-c:v", "libx264", "-preset", "ultrafast", "-crf", "26"]),
        }
        // Profil Main sans images B : horodatages simples pour Media Source ; une image clé par seconde.
        push(&["-profile:v", "main", "-bf", "0", "-force_key_frames", "expr:gte(t,n_forced*1)"]);
    }
    push(&["-c:a", "aac", "-b:a", "128k", "-ac", "2", "-f", "mp4"]);
    // Fragments courts (0,2 s) : le lecteur peut démarrer dès les premières images (mesuré : ~1 s au lieu de ~2,2 s
    // avec un fragment par image clé). Chaque trame audio étant « clé », l'audio seul fragmente à la durée uniquement.
    let flags = if spec.audio_only { "empty_moov+default_base_moof" } else { "frag_keyframe+empty_moov+default_base_moof" };
    push(&["-movflags", flags, "-frag_duration", "200000"]);
    push(&["pipe:1"]);
    a
}

/// Produit le flux et le passe morceau par morceau à `on_chunk`. Rend la main à la fin du fichier, à l'annulation ou
/// sur erreur. `paused` vrai : on cesse de lire la sortie d'ffmpeg (contre-pression).
pub async fn run_stream(
    ffmpeg: &str,
    spec: &StreamSpec,
    cancel: &CancellationToken,
    mut paused: watch::Receiver<bool>,
    on_chunk: impl Fn(Vec<u8>) -> bool,
) -> Result<(), StreamError> {
    let known = *WORKING.lock().unwrap_or_else(|e| e.into_inner());
    let mut last_err = StreamError::Ffmpeg("aucun encodeur".into());
    for enc in candidates(known) {
        match run_with(ffmpeg, spec, enc, cancel, &mut paused, &on_chunk).await {
            Ok(()) => return Ok(()),
            Err(Attempt::Started(e)) => return Err(e),
            Err(Attempt::NoOutput(e)) => {
                if matches!(e, StreamError::Cancelled) {
                    return Err(e);
                }
                if *WORKING.lock().unwrap_or_else(|e| e.into_inner()) == Some(enc) {
                    *WORKING.lock().unwrap_or_else(|e| e.into_inner()) = None;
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
    paused: &mut watch::Receiver<bool>,
    on_chunk: &impl Fn(Vec<u8>) -> bool,
) -> Result<(), Attempt> {
    let mut cmd = tokio::process::Command::new(ffmpeg);
    cmd.args(build_stream_args(spec, enc)).stdout(Stdio::piped()).stderr(Stdio::piped()).stdin(Stdio::null()).kill_on_drop(true);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);
    let mut child = cmd.spawn().map_err(|e| Attempt::NoOutput(StreamError::Spawn(e.to_string())))?;

    // stderr drainé en tâche pour ne jamais bloquer ffmpeg ; on garde la dernière ligne pour le message d'erreur.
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

    let mut out = child.stdout.take().ok_or_else(|| Attempt::NoOutput(StreamError::Spawn("stdout".into())))?;
    let mut buf = vec![0u8; CHUNK_BYTES];
    let mut started = false;
    let fail = |started: bool, e: StreamError| if started { Attempt::Started(e) } else { Attempt::NoOutput(e) };

    loop {
        // Contre-pression : on attend la reprise sans lire (ffmpeg se bloque sur son tube plein).
        while *paused.borrow() {
            tokio::select! {
                _ = cancel.cancelled() => {
                    let _ = child.kill().await;
                    return Err(fail(started, StreamError::Cancelled));
                }
                r = paused.changed() => if r.is_err() { break; }
            }
        }
        tokio::select! {
            _ = cancel.cancelled() => {
                let _ = child.kill().await;
                return Err(fail(started, StreamError::Cancelled));
            }
            r = out.read(&mut buf) => match r {
                Ok(0) => break,
                Ok(n) => {
                    if !started {
                        started = true;
                        *WORKING.lock().unwrap_or_else(|e| e.into_inner()) = Some(enc);
                    }
                    if !on_chunk(buf[..n].to_vec()) {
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

#[cfg(test)]
mod tests {
    use super::*;

    fn spec(audio_only: bool) -> StreamSpec {
        StreamSpec { src: "C:/v/film.mkv".into(), start_ms: 90_500, audio_index: 1, audio_only }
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
        assert_eq!(at(&a, "-vf").as_deref(), Some("scale=-2:'min(720,ih)',format=yuv420p"));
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
        assert_eq!(candidates(None), vec![Encoder::Nvenc, Encoder::X264]);
        assert_eq!(candidates(Some(Encoder::X264)), vec![Encoder::X264]);
        assert_eq!(candidates(Some(Encoder::Nvenc)), vec![Encoder::Nvenc, Encoder::X264]);
    }
}
