//! Analyse d'un fichier média via ffprobe : pistes, HDR / Dolby Vision, chapitres, tags.

use std::process::Stdio;

use crate::naming::regex::normalize_hdr_tags;
use crate::utils::{ffprobe_path, normalize_lang};

/// Profondeur de bits d'une piste vidéo : `bits_per_raw_sample` si présent,
/// sinon déduite du `pix_fmt` (ex: `yuv420p10le` → 10, `p010le` → 10).
/// `bits_per_raw_sample` est souvent absent pour AV1/VP9 : le pix_fmt fait foi.
pub fn bit_depth_from(pix_fmt: &str, bits_per_raw_sample: Option<&str>) -> Option<u32> {
    if let Some(b) = bits_per_raw_sample.and_then(|s| s.parse::<u32>().ok()).filter(|b| *b > 0) {
        return Some(b);
    }
    if pix_fmt.is_empty() { return None; }
    let p = pix_fmt.to_lowercase();
    if p.contains("p010") || p.contains("p10") || p.contains("10le") || p.contains("10be") { return Some(10); }
    if p.contains("p012") || p.contains("p12") || p.contains("12le") || p.contains("12be") { return Some(12); }
    if p.contains("p016") || p.contains("16le") || p.contains("16be") { return Some(16); }
    Some(8)
}

/// Lit un entier ffprobe qui peut être un nombre JSON ou une chaîne.
fn json_u64(v: &serde_json::Value) -> Option<u64> {
    v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
}

/// Extrait les détails techniques d'une piste ffprobe.
pub fn stream_extra_from(s: &serde_json::Value) -> crate::models::StreamExtra {
    let codec_type = s["codec_type"].as_str().unwrap_or("");
    let pix_fmt = s["pix_fmt"].as_str().unwrap_or("").to_string();
    let bit_depth = match codec_type {
        "video" => bit_depth_from(&pix_fmt, s["bits_per_raw_sample"].as_str()),
        "audio" => s["bits_per_raw_sample"].as_str()
            .and_then(|b| b.parse::<u32>().ok())
            .filter(|b| *b > 0),
        _ => None,
    };
    // Débit : `bit_rate`, sinon tag MKV `BPS` (mkvmerge/ffmpeg ne remplissent pas
    // toujours `bit_rate` dans les Matroska).
    let bit_rate = json_u64(&s["bit_rate"])
        .or_else(|| s["tags"]["BPS"].as_str().and_then(|b| b.parse::<u64>().ok()))
        .or_else(|| s["tags"]["BPS-eng"].as_str().and_then(|b| b.parse::<u64>().ok()));
    crate::models::StreamExtra {
        index: s["index"].as_u64().unwrap_or(0) as u32,
        profile: s["profile"].as_str().unwrap_or("").to_string(),
        level: s["level"].as_i64().filter(|l| *l > 0),
        pix_fmt,
        bit_depth,
        bit_rate,
        color_range: s["color_range"].as_str().unwrap_or("").to_string(),
        field_order: s["field_order"].as_str().unwrap_or("").to_string(),
        display_aspect_ratio: s["display_aspect_ratio"].as_str().unwrap_or("").to_string(),
        channels: s["channels"].as_u64().map(|c| c as u32),
        channel_layout: s["channel_layout"].as_str().unwrap_or("").to_string(),
        sample_rate: json_u64(&s["sample_rate"]).map(|r| r as u32),
        default_flag: s["disposition"]["default"].as_i64().unwrap_or(0) == 1,
        forced_flag: s["disposition"]["forced"].as_i64().unwrap_or(0) == 1,
        hearing_impaired_flag: s["disposition"]["hearing_impaired"].as_i64().unwrap_or(0) == 1,
        visual_impaired_flag: s["disposition"]["visual_impaired"].as_i64().unwrap_or(0) == 1,
        comment_flag: s["disposition"]["comment"].as_i64().unwrap_or(0) == 1,
        original_flag: s["disposition"]["original"].as_i64().unwrap_or(0) == 1,
    }
}

pub async fn analyze_file(path: String) -> Result<crate::models::FileAnalysis, String> {
    let ffprobe = ffprobe_path();
    // BUG-04 : CREATE_NO_WINDOW (0x08000000) est un flag Win32 ; on l'applique
    // uniquement sur Windows pour que le code compile sur les autres cibles.
    let mut ffprobe_cmd = tokio::process::Command::new(&ffprobe);
    ffprobe_cmd
        .args(["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "-show_chapters", &path])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(target_os = "windows")]
    ffprobe_cmd.creation_flags(0x08000000);
    let output = ffprobe_cmd
        .output()
        .await
        .map_err(|e| format!("ffprobe error: {e}"))?;

    let stderr_txt = String::from_utf8_lossy(&output.stderr);
    let json: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|e| crate::services::probe::probe_error_message(&stderr_txt, &format!("JSON parse: {e}")))?;

    // ffprobe en échec (fichier illisible/tronqué) sans aucun flux : message explicite
    // plutôt qu'une analyse vide. Un code retour ≠ 0 avec des flux reste toléré.
    let has_streams = json["streams"].as_array().map_or(false, |a| !a.is_empty());
    if !output.status.success() && !has_streams {
        return Err(crate::services::probe::probe_error_message(&stderr_txt, "aucun flux détecté"));
    }

    let format = &json["format"];
    let duration = crate::services::probe::duration_secs(&json);

    let size_mb = std::fs::metadata(&path)
        .map(|m| m.len()).unwrap_or(0) as f64 / 1_048_576.0;

    // Flux vidéo principal (même choix que `-map 0:v:0` à l'encodage).
    let video_stream = crate::services::probe::main_video_stream(&json);
    let fps = crate::services::probe::pick_fps(video_stream);

    let container = format["format_long_name"].as_str()
        .or_else(|| format["format_name"].as_str())
        .unwrap_or("")
        .to_string();
    let file_bit_rate = json_u64(&format["bit_rate"]);
    let stream_extras: Vec<crate::models::StreamExtra> = json["streams"].as_array()
        .map(|a| a.iter().map(stream_extra_from).collect())
        .unwrap_or_default();

    let mut streams = Vec::new();
    let mut audio_langs = Vec::new();
    let mut sub_langs = Vec::new();

    for s in json["streams"].as_array().unwrap_or(&vec![]) {
        let codec_type = s["codec_type"].as_str().unwrap_or("").to_string();
        let codec_name = s["codec_name"].as_str().unwrap_or("").to_string();
        let index = s["index"].as_u64().unwrap_or(0) as u32;
        let language = normalize_lang(s["tags"]["language"].as_str().unwrap_or("und"));
        let width = s["width"].as_u64().map(|v| v as u32);
        let height = s["height"].as_u64().map(|v| v as u32);
        let title = s["tags"]["title"].as_str().unwrap_or("").to_string();
        // Région (audio et sous-titres) : lue sur le tag langue BRUT (fr-CA) puis sur le titre
        // (VFQ, Québec…). `language` reste le code ISO normalisé. Audio : nom de fichier, titre
        // normalisé, audio par défaut ; sous-titres : affichage dans l'inspecteur.
        let region = if codec_type == "audio" || codec_type == "subtitle" {
            crate::naming::lang_tags::detect_region_global(
                &language,
                s["tags"]["language"].as_str().unwrap_or(""),
                &title,
            )
        } else { None };

        match codec_type.as_str() {
            "audio" => { if !audio_langs.contains(&language) { audio_langs.push(language.clone()); } }
            "subtitle" => { if !sub_langs.contains(&language) { sub_langs.push(language.clone()); } }
            _ => {}
        }
        // Nombre de canaux : audio uniquement (titre « normalisé » des pistes).
        let channels = if codec_type == "audio" { s["channels"].as_u64().map(|c| c as u32) } else { None };
        streams.push(crate::models::StreamInfo { index, codec_type, codec_name, language, width, height, title, region, channels });
    }

    let order = ["fre", "eng", "jpn", "kor", "ger", "spa", "ita", "por", "rus", "chi", "und"];
    let sort = |v: &mut Vec<String>| {
        v.sort_by_key(|l| order.iter().position(|o| *o == l).unwrap_or(999));
    };
    sort(&mut audio_langs);
    sort(&mut sub_langs);

    let filename = std::path::Path::new(&path).file_name()
        .and_then(|f| f.to_str()).unwrap_or("").to_string();

    // ── Extraction des métadonnées HDR / Dolby Vision depuis le flux vidéo principal ──
    let color_primaries = video_stream
        .and_then(|v| v["color_primaries"].as_str())
        .unwrap_or("")
        .to_string();

    let color_transfer = video_stream
        .and_then(|v| v["color_transfer"].as_str())
        .unwrap_or("")
        .to_string();

    let color_space = video_stream
        .and_then(|v| v["color_space"].as_str())
        .unwrap_or("")
        .to_string();

    // Dolby Vision lu dans les métadonnées (side data), indépendamment du nom de fichier.
    let dolby_vision = crate::services::probe::dolby_vision_from(video_stream);

    // Le tag du nom de fichier reste prioritaire (choix de l'utilisateur) ; à défaut,
    // on déduit « DV HDR10 », « HDR10+ », « HLG »… des métadonnées ffprobe.
    let hdr_from_name = normalize_hdr_tags(&filename);
    let hdr_format = if !hdr_from_name.is_empty() {
        hdr_from_name
    } else {
        crate::services::probe::hdr_from_probe(video_stream, dolby_vision.as_ref())
    };

    let format_tags = crate::services::probe::format_tags_from(&json);
    let chapters = crate::services::probe::chapters_from(&json);

    Ok(crate::models::FileAnalysis {
        path, filename, size_mb, duration_secs: duration, fps, streams, audio_langs, sub_langs,
        hdr_format,
        color_primaries,
        color_transfer,
        color_space,
        container,
        bit_rate: file_bit_rate,
        stream_extras,
        dolby_vision,
        format_tags,
        chapters,
    })
}
