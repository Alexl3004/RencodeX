//! Lecture ffprobe du fichier produit : flux vidéo principal, pistes audio / sous-titres, durée, chapitres.
//! `parse_probe` est pur (testé sans ffprobe) ; `probe_file` lance ffprobe (bloquant).

use super::*;

/// Flux vidéo principal du fichier produit (le premier hors jaquette).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct VideoProbe {
    pub codec_name: String,
    /// Profil ffprobe (« Main 10 »…), vide si absent.
    pub profile: String,
    pub pix_fmt: String,
    pub width: u32,
    pub height: u32,
    /// `avg_frame_rate` (à défaut `r_frame_rate`), `None` si absent ou 0/0.
    pub fps: Option<f64>,
    pub color_primaries: String,
    pub color_transfer: String,
    pub color_space: String,
    /// Débit du flux en bit/s (champ `bit_rate`, à défaut tag `BPS` du MKV).
    pub bit_rate: Option<u64>,
    /// Side data « DOVI configuration record » présente (RPU Dolby Vision conservé).
    pub has_dovi: bool,
    /// `start_time` du flux en secondes (peut être négatif), `None` si absent (`N/A`).
    pub start_secs: Option<f64>,
    /// Durée du flux en secondes : champ `duration`, à défaut tag MKV `DURATION`.
    pub duration_secs: Option<f64>,
}

/// Une piste audio ou de sous-titres du fichier produit.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct TrackProbe {
    /// Tag `language` brut (vide si absent).
    pub language: String,
    /// Tag `title` (vide si absent).
    pub title: String,
    pub default: bool,
    pub forced: bool,
    /// Disposition `hearing_impaired` (SDH), `visual_impaired` (audiodescription), `comment`
    /// (commentaire) et `original` (langue originale) du flux produit.
    pub hearing_impaired: bool,
    pub visual_impaired: bool,
    pub comment: bool,
    pub original: bool,
    pub bit_rate: Option<u64>,
    /// `start_time` du flux en secondes (peut être négatif), `None` si absent (`N/A`).
    pub start_secs: Option<f64>,
    /// Durée du flux en secondes : champ `duration`, à défaut tag MKV `DURATION`.
    pub duration_secs: Option<f64>,
}

/// Ce que ffprobe a relevé dans le fichier produit.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ProbeData {
    pub duration_secs: Option<f64>,
    pub video: u32,
    pub audio: u32,
    pub subtitle: u32,
    /// Sortie d'erreur de ffprobe (`-v error`) même quand il a réussi : fichier lisible mais suspect.
    pub stderr: String,
    /// Détail du flux vidéo principal (`None` si aucun flux vidéo).
    pub video_stream: Option<VideoProbe>,
    /// Pistes audio / sous-titres, dans l'ordre du fichier.
    pub audio_streams: Vec<TrackProbe>,
    pub subtitle_streams: Vec<TrackProbe>,
    /// Nombre de chapitres du fichier.
    pub chapters: u32,
    /// Titre global (`format.tags.title`), `None` si absent.
    pub format_title: Option<String>,
    /// Débit global du fichier en bit/s (`format.bit_rate`).
    pub format_bit_rate: Option<u64>,
}

/// Valeur d'un tag ffprobe, sans tenir compte de la casse de la clé (MKV : `BPS`, `title`…).
pub(super) fn tag<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v.get("tags")?
        .as_object()?
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(key))
        .and_then(|(_, val)| val.as_str())
}

/// Nombre ffprobe : ffprobe sérialise la plupart des entiers en chaînes (`"bit_rate":"4500000"`).
pub(super) fn num_u64(v: Option<&Value>) -> Option<u64> {
    let v = v?;
    v.as_u64().or_else(|| v.as_str().and_then(|s| s.trim().parse::<u64>().ok()))
}

/// `"24000/1001"` → 23.976… ; `"0/0"`, absent ou illisible → `None`.
pub(super) fn parse_rate(s: &str) -> Option<f64> {
    let (n, d) = s.split_once('/').unwrap_or((s, "1"));
    let (n, d) = (n.trim().parse::<f64>().ok()?, d.trim().parse::<f64>().ok()?);
    let r = n / d;
    (r.is_finite() && r > 0.0).then_some(r)
}

pub(super) fn flag(s: &Value, name: &str) -> bool {
    s.pointer(&format!("/disposition/{name}")).and_then(Value::as_i64).unwrap_or(0) == 1
}

/// Secondes d'un champ ffprobe (chaîne `"0.007000"` ou nombre) ; `N/A`, illisible ou non fini → `None`.
pub(super) fn secs_field(s: &Value, key: &str) -> Option<f64> {
    let v = s.get(key)?;
    v.as_f64()
        .or_else(|| v.as_str().and_then(|t| t.trim().parse::<f64>().ok()))
        .filter(|f| f.is_finite())
}

/// Tag MKV `DURATION` (`"01:30:05.123000000"`) → secondes. Absent ou illisible → `None`.
pub(super) fn tag_duration_secs(s: &Value) -> Option<f64> {
    let raw = tag(s, "DURATION")?.trim();
    let mut total = 0.0_f64;
    let mut parts = 0;
    for part in raw.split(':') {
        total = total * 60.0 + part.trim().parse::<f64>().ok()?;
        parts += 1;
    }
    (parts == 3 && total.is_finite() && total >= 0.0).then_some(total)
}

/// Durée d'un flux : champ `duration`, sinon tag `DURATION` (le MKV n'écrit souvent que lui).
pub(super) fn stream_duration_secs(s: &Value) -> Option<f64> {
    secs_field(s, "duration").filter(|d| *d >= 0.0).or_else(|| tag_duration_secs(s))
}

pub(super) fn track_probe(s: &Value) -> TrackProbe {
    TrackProbe {
        start_secs: secs_field(s, "start_time"),
        duration_secs: stream_duration_secs(s),
        language: tag(s, "language").unwrap_or("").to_string(),
        title: tag(s, "title").unwrap_or("").to_string(),
        default: flag(s, "default"),
        forced: flag(s, "forced"),
        hearing_impaired: flag(s, "hearing_impaired"),
        visual_impaired: flag(s, "visual_impaired"),
        comment: flag(s, "comment"),
        original: flag(s, "original"),
        bit_rate: num_u64(s.get("bit_rate")).or_else(|| tag(s, "BPS").and_then(|b| b.trim().parse().ok())),
    }
}

pub(super) fn video_probe(s: &Value) -> VideoProbe {
    let text = |k: &str| s.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    VideoProbe {
        start_secs: secs_field(s, "start_time"),
        duration_secs: stream_duration_secs(s),
        codec_name: text("codec_name"),
        profile: text("profile"),
        pix_fmt: text("pix_fmt"),
        width: num_u64(s.get("width")).unwrap_or(0) as u32,
        height: num_u64(s.get("height")).unwrap_or(0) as u32,
        fps: s
            .get("avg_frame_rate")
            .and_then(Value::as_str)
            .and_then(parse_rate)
            .or_else(|| s.get("r_frame_rate").and_then(Value::as_str).and_then(parse_rate)),
        color_primaries: text("color_primaries"),
        color_transfer: text("color_transfer"),
        color_space: text("color_space"),
        bit_rate: num_u64(s.get("bit_rate")).or_else(|| tag(s, "BPS").and_then(|b| b.trim().parse().ok())),
        has_dovi: s
            .get("side_data_list")
            .and_then(Value::as_array)
            .is_some_and(|l| {
                l.iter().any(|d| {
                    d.get("side_data_type")
                        .and_then(Value::as_str)
                        .is_some_and(|t| t.to_ascii_lowercase().contains("dovi"))
                })
            }),
    }
}

/// Interprète la sortie JSON de `ffprobe -show_format -show_streams -show_chapters`.
pub fn parse_probe(stdout: &[u8], stderr: String) -> Result<ProbeData, String> {
    let v: Value = serde_json::from_slice(stdout)
        .map_err(|e| format!("sortie ffprobe illisible : {e}"))?;
    let streams = v
        .get("streams")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty())
        .ok_or_else(|| "ffprobe ne trouve aucun flux dans le fichier".to_string())?;

    let mut d = ProbeData { stderr, ..Default::default() };
    for s in streams {
        match s.get("codec_type").and_then(Value::as_str).unwrap_or("") {
            "video" if !flag(s, "attached_pic") => {
                d.video += 1;
                if d.video_stream.is_none() {
                    d.video_stream = Some(video_probe(s));
                }
            }
            "audio" => {
                d.audio += 1;
                d.audio_streams.push(track_probe(s));
            }
            "subtitle" => {
                d.subtitle += 1;
                d.subtitle_streams.push(track_probe(s));
            }
            _ => {}
        }
    }
    d.duration_secs = v
        .pointer("/format/duration")
        .and_then(|x| x.as_str().map(str::to_owned).or_else(|| x.as_f64().map(|f| f.to_string())))
        .and_then(|s| s.parse::<f64>().ok())
        .filter(|f| f.is_finite() && *f > 0.0);
    d.chapters = v.get("chapters").and_then(Value::as_array).map_or(0, |c| c.len() as u32);
    d.format_title = v.get("format").and_then(|f| tag(f, "title")).map(str::to_string);
    d.format_bit_rate = num_u64(v.pointer("/format/bit_rate")).filter(|b| *b > 0);
    Ok(d)
}

/// Lance ffprobe sur le fichier produit.
pub fn probe_file(ffprobe: &Path, file: &Path) -> Result<ProbeData, String> {
    if !file.is_file() {
        return Err("le fichier de sortie est introuvable".to_string());
    }
    let mut cmd = Command::new(ffprobe);
    cmd.args(["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "-show_chapters"])
        .arg(file);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd
        .output()
        .map_err(|e| format!("ffprobe n'a pas pu démarrer ({}) : {e}", ffprobe.display()))?;
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    if !out.status.success() {
        return Err(if stderr.is_empty() {
            format!("ffprobe a échoué ({})", out.status)
        } else {
            stderr
        });
    }
    parse_probe(&out.stdout, stderr)
}
