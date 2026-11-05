//! Sonde de lecture : ce que le front doit savoir pour choisir « direct » ou « proxy ».
//! Le Rust ne décide PAS (`canPlayType` n'existe que dans la WebView). `parse_playback_probe` est pure (testable
//! sans ffprobe) ; `probe_for_playback` lance ffprobe (CREATE_NO_WINDOW).

use std::path::PathBuf;
use std::process::Stdio;

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AudioInfo {
    /// Rang parmi les pistes AUDIO (valeur à passer à `-map 0:a:<rang>`).
    pub index: u32,
    pub codec: String,
    pub language: String,
    pub channels: Option<u32>,
    pub bits: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PlaybackProbe {
    pub video_codec: String,
    pub audio_codecs: Vec<String>,
    pub audio_tracks: Vec<AudioInfo>,
    /// `format_name` ffprobe (ex. « matroska,webm », « mov,mp4,m4a,3gp,3g2,mj2 »).
    pub container: String,
    /// Durée en secondes.
    pub duration: f64,
    /// `format.start_time` en secondes (0 si absent).
    pub start_time: f64,
    pub has_audio: bool,
}

#[derive(Debug)]
pub enum PlaybackError {
    Spawn(String),
    Parse(String),
    NoVideo,
}

impl std::fmt::Display for PlaybackError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Spawn(e) => write!(f, "ffprobe introuvable ou illisible : {e}"),
            Self::Parse(e) => write!(f, "Analyse de lecture impossible : {e}"),
            Self::NoVideo => write!(f, "Aucune piste vidéo dans ce fichier."),
        }
    }
}

fn num(v: &Value) -> Option<f64> {
    v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse::<f64>().ok()))
}

/// Construit la sonde depuis la sortie JSON de `ffprobe -show_format -show_streams`.
pub fn parse_playback_probe(json: &Value) -> Result<PlaybackProbe, PlaybackError> {
    let streams = json["streams"].as_array().ok_or_else(|| PlaybackError::Parse("aucun flux".into()))?;
    // Même choix que `-map 0:v:0` : première piste vidéo qui n'est pas une jaquette.
    let video = streams
        .iter()
        .find(|s| s["codec_type"] == "video" && s["disposition"]["attached_pic"].as_i64().unwrap_or(0) != 1)
        .ok_or(PlaybackError::NoVideo)?;

    let mut audio_tracks = Vec::new();
    for s in streams.iter().filter(|s| s["codec_type"] == "audio") {
        audio_tracks.push(AudioInfo {
            index: audio_tracks.len() as u32,
            codec: s["codec_name"].as_str().unwrap_or("").to_lowercase(),
            language: s["tags"]["language"].as_str().unwrap_or("und").to_string(),
            channels: s["channels"].as_u64().map(|c| c as u32),
            bits: s["bits_per_raw_sample"]
                .as_str()
                .and_then(|b| b.parse::<u32>().ok())
                .or_else(|| s["bits_per_sample"].as_u64().map(|b| b as u32))
                .filter(|b| *b > 0),
        });
    }

    Ok(PlaybackProbe {
        video_codec: video["codec_name"].as_str().unwrap_or("").to_lowercase(),
        audio_codecs: audio_tracks.iter().map(|a| a.codec.clone()).collect(),
        has_audio: !audio_tracks.is_empty(),
        audio_tracks,
        container: json["format"]["format_name"].as_str().unwrap_or("").to_lowercase(),
        duration: crate::services::probe::duration_secs(json).max(0.0),
        start_time: num(&json["format"]["start_time"]).filter(|t| t.is_finite()).unwrap_or(0.0),
    })
}

pub async fn probe_for_playback(path: PathBuf) -> Result<PlaybackProbe, PlaybackError> {
    let mut cmd = tokio::process::Command::new(crate::utils::ffprobe_path());
    cmd.args(["-v", "error", "-print_format", "json", "-show_format", "-show_streams"])
        .arg(&path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);
    let out = cmd.output().await.map_err(|e| PlaybackError::Spawn(e.to_string()))?;
    let json: Value = serde_json::from_slice(&out.stdout).map_err(|e| PlaybackError::Parse(e.to_string()))?;
    parse_playback_probe(&json)
}
