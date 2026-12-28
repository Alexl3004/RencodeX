//! Extraction pure des métadonnées ffprobe (aucune E/S) : durée, fps, HDR / Dolby Vision,
//! tags globaux, chapitres et message d'erreur. Séparé de `media::analyze_file` pour
//! pouvoir être testé sans lancer ffprobe.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::models::{ChapterInfo, DolbyVisionInfo};

/// Nombre maximal de tags globaux / chapitres conservés (garde-fou pour la session persistée).
const MAX_TAGS: usize = 40;
const MAX_CHAPTERS: usize = 1000;
const MAX_TAG_VALUE_CHARS: usize = 300;

/// Premier flux vidéo (celui que l'encodeur utilise avec `-map 0:v:0`).
pub fn main_video_stream(json: &Value) -> Option<&Value> {
    json["streams"]
        .as_array()
        .and_then(|a| a.iter().find(|s| s["codec_type"].as_str() == Some("video")))
}

/// `"24000/1001"` → 23.976… ; `None` si invalide, nul ou « 0/0 ».
pub fn parse_rational(s: &str) -> Option<f64> {
    let mut it = s.split('/');
    let num: f64 = it.next()?.trim().parse().ok()?;
    match it.next() {
        None => (num > 0.0).then_some(num),
        Some(d) => {
            let den: f64 = d.trim().parse().ok()?;
            (den > 0.0 && num > 0.0).then_some(num / den)
        }
    }
}

/// Fréquence d'images du flux vidéo.
///
/// `r_frame_rate` est exacte pour le CFR mais aberrante pour le VFR (ex : 1000 ou 120 fps).
/// On la garde quand elle est plausible et proche (≤ 1 %) de `avg_frame_rate` ; sinon on prend
/// `avg_frame_rate`. Repli final : 25 fps.
pub fn pick_fps(video: Option<&Value>) -> f64 {
    const MAX_PLAUSIBLE: f64 = 240.0;
    let Some(v) = video else { return 25.0 };
    let r = v["r_frame_rate"].as_str().and_then(parse_rational);
    let avg = v["avg_frame_rate"].as_str().and_then(parse_rational);
    match (r, avg) {
        (Some(r), Some(a)) => {
            if r <= MAX_PLAUSIBLE && ((r - a).abs() / r) <= 0.01 {
                r
            } else if a <= MAX_PLAUSIBLE {
                a
            } else if r <= MAX_PLAUSIBLE {
                r
            } else {
                25.0
            }
        }
        (Some(r), None) if r <= MAX_PLAUSIBLE => r,
        (None, Some(a)) if a <= MAX_PLAUSIBLE => a,
        _ => 25.0,
    }
}

/// `"00:42:10.123000000"` (tag MKV `DURATION`) → secondes.
pub fn parse_duration_tag(s: &str) -> Option<f64> {
    let mut parts = s.trim().split(':');
    let h: f64 = parts.next()?.parse().ok()?;
    let m: f64 = parts.next()?.parse().ok()?;
    let sec: f64 = parts.next()?.parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    let total = h * 3600.0 + m * 60.0 + sec;
    (total > 0.0).then_some(total)
}

fn value_as_f64(v: &Value) -> Option<f64> {
    v.as_f64()
        .or_else(|| v.as_str().and_then(|s| s.parse::<f64>().ok()))
        .filter(|d| d.is_finite() && *d > 0.0)
}

/// Durée en secondes : `format.duration`, sinon la plus longue durée de flux,
/// sinon le tag `DURATION` des flux (Matroska), sinon 0.
pub fn duration_secs(json: &Value) -> f64 {
    if let Some(d) = value_as_f64(&json["format"]["duration"]) {
        return d;
    }
    let streams = json["streams"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    let from_streams = streams
        .iter()
        .filter_map(|s| value_as_f64(&s["duration"]))
        .fold(0.0_f64, f64::max);
    if from_streams > 0.0 {
        return from_streams;
    }
    streams
        .iter()
        .filter_map(|s| {
            let tags = &s["tags"];
            tags["DURATION"]
                .as_str()
                .or_else(|| tags["DURATION-eng"].as_str())
                .or_else(|| tags["duration"].as_str())
                .and_then(parse_duration_tag)
        })
        .fold(0.0_f64, f64::max)
}

fn side_data(video: &Value) -> &[Value] {
    video["side_data_list"].as_array().map(Vec::as_slice).unwrap_or(&[])
}

/// Dolby Vision d'après le `side_data_list` du flux vidéo.
pub fn dolby_vision_from(video: Option<&Value>) -> Option<DolbyVisionInfo> {
    let video = video?;
    let list = side_data(video);
    let is_dv = |sd: &Value| {
        let t = sd["side_data_type"].as_str().unwrap_or("").to_lowercase();
        t.contains("dovi") || t.contains("dolby vision")
    };
    let dv_entries: Vec<&Value> = list.iter().filter(|sd| is_dv(sd)).collect();
    if dv_entries.is_empty() {
        return None;
    }
    // L'entrée « DOVI configuration record » porte le profil ; les autres (RPU/metadata)
    // prouvent seulement la présence de Dolby Vision.
    let cfg = dv_entries
        .iter()
        .find(|sd| sd.get("dv_profile").is_some())
        .copied();
    let u32_of = |k: &str| cfg.and_then(|c| c[k].as_u64()).map(|v| v as u32);
    let flag = |k: &str| cfg.map(|c| c[k].as_u64().unwrap_or(0) != 0).unwrap_or(false);
    Some(DolbyVisionInfo {
        profile: u32_of("dv_profile"),
        level: u32_of("dv_level"),
        bl_compat_id: u32_of("dv_bl_signal_compatibility_id"),
        rpu_present: flag("rpu_present_flag"),
        el_present: flag("el_present_flag"),
        bl_present: flag("bl_present_flag"),
    })
}

/// Tag HDR canonique (`"DV HDR10"`, `"HDR10+"`, `"HLG"`, `"DV"`…) d'après les métadonnées ffprobe ;
/// chaîne vide pour du SDR. Les combinaisons suivent `normalize_hdr_tags` (DV toujours en premier).
pub fn hdr_from_probe(video: Option<&Value>, dv: Option<&DolbyVisionInfo>) -> String {
    let transfer = video.and_then(|v| v["color_transfer"].as_str()).unwrap_or("");
    let base = match transfer {
        "smpte2084" => {
            let has_plus = video
                .map(|v| {
                    side_data(v).iter().any(|sd| {
                        let t = sd["side_data_type"].as_str().unwrap_or("");
                        // Anciennes versions : « HDR10+ Dynamic Metadata » ; récentes :
                        // « HDR Dynamic Metadata SMPTE2094-40 (HDR10+) ».
                        t.contains("HDR10+") || t.contains("SMPTE2094-40")
                    })
                })
                .unwrap_or(false);
            if has_plus { "HDR10+" } else { "HDR10" }
        }
        "arib-std-b67" => "HLG",
        _ => "",
    };
    match dv {
        // Profil 5 (ou compat id 0) : pas de couche de base HDR10 exploitable.
        Some(d) if d.profile == Some(5) || d.bl_compat_id == Some(0) => "DV".to_string(),
        // Compat id 2 = base SDR.
        Some(d) if d.bl_compat_id == Some(2) => "DV".to_string(),
        Some(_) if base.is_empty() => "DV".to_string(),
        Some(_) => format!("DV {base}"),
        None => base.to_string(),
    }
}

fn is_noise_tag(key: &str) -> bool {
    let k = key.to_lowercase();
    matches!(k.as_str(), "major_brand" | "minor_version" | "compatible_brands")
        || k.starts_with("_statistics")
        || k.starts_with("duration")
        || k.starts_with("number_of_")
        || k.starts_with("bps")
}

/// Tags globaux du conteneur (`format.tags`), sans le bruit technique, valeurs tronquées.
pub fn format_tags_from(json: &Value) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    if let Some(obj) = json["format"]["tags"].as_object() {
        for (k, v) in obj {
            if out.len() >= MAX_TAGS {
                break;
            }
            let Some(raw) = v.as_str() else { continue };
            let val = raw.trim();
            if val.is_empty() || is_noise_tag(k) {
                continue;
            }
            out.insert(k.clone(), val.chars().take(MAX_TAG_VALUE_CHARS).collect());
        }
    }
    out
}

/// Titre d'un chapitre : tag `title` quelle que soit la casse (`title`, `TITLE`, `Title`…),
/// premier non vide ; chaîne vide si absent.
fn chapter_title(chapter: &Value) -> String {
    chapter["tags"]
        .as_object()
        .and_then(|tags| {
            tags.iter()
                .filter(|(k, _)| k.eq_ignore_ascii_case("title"))
                .filter_map(|(_, v)| v.as_str())
                .map(str::trim)
                .find(|t| !t.is_empty())
        })
        .unwrap_or("")
        .to_string()
}

/// Chapitres (`-show_chapters`), triés par début ; titre vide si absent.
pub fn chapters_from(json: &Value) -> Vec<ChapterInfo> {
    let mut out: Vec<ChapterInfo> = json["chapters"]
        .as_array()
        .map(|a| {
            a.iter()
                .take(MAX_CHAPTERS)
                .filter_map(|c| {
                    let start = value_as_f64(&c["start_time"]).or_else(|| {
                        // « 0.000000 » est filtré par value_as_f64 (> 0) : un début à 0 est valide.
                        c["start_time"].as_str().and_then(|s| s.parse::<f64>().ok())
                    })?;
                    let end = c["end_time"]
                        .as_str()
                        .and_then(|s| s.parse::<f64>().ok())
                        .unwrap_or(start);
                    let title = chapter_title(c);
                    Some(ChapterInfo { start_secs: start, end_secs: end.max(start), title })
                })
                .collect()
        })
        .unwrap_or_default();
    out.sort_by(|a, b| a.start_secs.partial_cmp(&b.start_secs).unwrap_or(std::cmp::Ordering::Equal));
    out
}

/// Message d'erreur lisible quand ffprobe échoue : première ligne utile de stderr, sinon repli.
pub fn probe_error_message(stderr: &str, fallback: &str) -> String {
    let line = stderr
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    let detail: String = if line.is_empty() { fallback.to_string() } else { line.to_string() };
    let detail: String = detail.chars().take(300).collect();
    format!("ffprobe n'a pas pu lire le fichier : {detail}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn rational_parsing() {
        assert!((parse_rational("24000/1001").unwrap() - 23.976).abs() < 0.001);
        assert_eq!(parse_rational("25/1"), Some(25.0));
        assert_eq!(parse_rational("0/0"), None);
        assert_eq!(parse_rational("abc"), None);
        assert_eq!(parse_rational("30"), Some(30.0));
    }

    #[test]
    fn fps_cfr_keeps_r_frame_rate() {
        let v = json!({"r_frame_rate":"24000/1001","avg_frame_rate":"24000/1001"});
        assert!((pick_fps(Some(&v)) - 23.976).abs() < 0.001);
    }

    #[test]
    fn fps_vfr_uses_avg() {
        let v = json!({"r_frame_rate":"1000/1","avg_frame_rate":"30000/1001"});
        assert!((pick_fps(Some(&v)) - 29.97).abs() < 0.01);
        let v = json!({"r_frame_rate":"120/1","avg_frame_rate":"2997/100"});
        assert!((pick_fps(Some(&v)) - 29.97).abs() < 0.01);
    }

    #[test]
    fn fps_fallbacks() {
        assert_eq!(pick_fps(None), 25.0);
        let v = json!({"r_frame_rate":"0/0","avg_frame_rate":"0/0"});
        assert_eq!(pick_fps(Some(&v)), 25.0);
        let v = json!({"r_frame_rate":"0/0","avg_frame_rate":"25/1"});
        assert_eq!(pick_fps(Some(&v)), 25.0);
        let v = json!({"r_frame_rate":"50/1","avg_frame_rate":"0/0"});
        assert_eq!(pick_fps(Some(&v)), 50.0);
    }

    #[test]
    fn duration_sources() {
        let j = json!({"format":{"duration":"120.5"},"streams":[]});
        assert_eq!(duration_secs(&j), 120.5);
        let j = json!({"format":{},"streams":[{"duration":"60.0"},{"duration":"61.5"}]});
        assert_eq!(duration_secs(&j), 61.5);
        let j = json!({"format":{},"streams":[{"tags":{"DURATION":"00:01:30.500000000"}}]});
        assert_eq!(duration_secs(&j), 90.5);
        let j = json!({"format":{"duration":"N/A"},"streams":[]});
        assert_eq!(duration_secs(&j), 0.0);
    }

    fn dv_video(profile: u64, compat: u64, transfer: &str) -> Value {
        json!({
            "codec_type":"video","color_transfer":transfer,
            "side_data_list":[{
                "side_data_type":"DOVI configuration record",
                "dv_version_major":1,"dv_version_minor":0,
                "dv_profile":profile,"dv_level":6,
                "rpu_present_flag":1,"el_present_flag":0,"bl_present_flag":1,
                "dv_bl_signal_compatibility_id":compat
            }]
        })
    }

    #[test]
    fn dolby_vision_profile_8_1() {
        let v = dv_video(8, 1, "smpte2084");
        let dv = dolby_vision_from(Some(&v)).unwrap();
        assert_eq!(dv.profile, Some(8));
        assert_eq!(dv.level, Some(6));
        assert_eq!(dv.bl_compat_id, Some(1));
        assert!(dv.rpu_present && dv.bl_present && !dv.el_present);
        assert_eq!(hdr_from_probe(Some(&v), Some(&dv)), "DV HDR10");
    }

    #[test]
    fn dolby_vision_profile_5_has_no_base() {
        let v = dv_video(5, 0, "smpte2084");
        let dv = dolby_vision_from(Some(&v)).unwrap();
        assert_eq!(hdr_from_probe(Some(&v), Some(&dv)), "DV");
    }

    #[test]
    fn dolby_vision_hlg_and_hdr10plus() {
        let v = dv_video(8, 4, "arib-std-b67");
        let dv = dolby_vision_from(Some(&v)).unwrap();
        assert_eq!(hdr_from_probe(Some(&v), Some(&dv)), "DV HLG");

        let mut v = dv_video(8, 1, "smpte2084");
        v["side_data_list"].as_array_mut().unwrap().push(
            json!({"side_data_type":"HDR Dynamic Metadata SMPTE2094-40 (HDR10+)"}),
        );
        let dv = dolby_vision_from(Some(&v)).unwrap();
        assert_eq!(hdr_from_probe(Some(&v), Some(&dv)), "DV HDR10+");
    }

    #[test]
    fn dolby_vision_rpu_only_entry() {
        let v = json!({"color_transfer":"smpte2084","side_data_list":[{"side_data_type":"Dolby Vision RPU Data"}]});
        let dv = dolby_vision_from(Some(&v)).unwrap();
        assert_eq!(dv.profile, None);
        assert_eq!(hdr_from_probe(Some(&v), Some(&dv)), "DV HDR10");
    }

    #[test]
    fn plain_hdr_without_dv() {
        let v = json!({"color_transfer":"smpte2084","side_data_list":[]});
        assert!(dolby_vision_from(Some(&v)).is_none());
        assert_eq!(hdr_from_probe(Some(&v), None), "HDR10");
        let v = json!({"color_transfer":"smpte2084","side_data_list":[{"side_data_type":"HDR10+ Dynamic Metadata"}]});
        assert_eq!(hdr_from_probe(Some(&v), None), "HDR10+");
        let v = json!({"color_transfer":"arib-std-b67"});
        assert_eq!(hdr_from_probe(Some(&v), None), "HLG");
        let v = json!({"color_transfer":"bt709"});
        assert_eq!(hdr_from_probe(Some(&v), None), "");
        assert_eq!(hdr_from_probe(None, None), "");
    }

    #[test]
    fn tags_are_filtered() {
        let j = json!({"format":{"tags":{
            "title":"  Mon film ","ENCODER":"Lavf60.3.100","creation_time":"2024-01-01T00:00:00Z",
            "major_brand":"isom","compatible_brands":"isomiso2","minor_version":"512","comment":"  "
        }}});
        let t = format_tags_from(&j);
        assert_eq!(t.get("title").map(String::as_str), Some("Mon film"));
        assert!(t.contains_key("ENCODER") && t.contains_key("creation_time"));
        assert!(!t.contains_key("major_brand") && !t.contains_key("comment"));
        assert_eq!(t.len(), 3);
    }

    #[test]
    fn tags_value_truncated_on_char_boundary() {
        let long = "é".repeat(500);
        let j = json!({"format":{"tags":{"description":long}}});
        let t = format_tags_from(&j);
        assert_eq!(t["description"].chars().count(), MAX_TAG_VALUE_CHARS);
    }

    #[test]
    fn chapters_parsed_and_sorted() {
        let j = json!({"chapters":[
            {"id":2,"start_time":"600.000000","end_time":"1200.5","tags":{"title":"Partie 2"}},
            {"id":1,"start_time":"0.000000","end_time":"600.000000","tags":{"title":"Intro"}},
            {"id":3,"start_time":"1200.5","end_time":"1300","tags":{}}
        ]});
        let c = chapters_from(&j);
        assert_eq!(c.len(), 3);
        assert_eq!(c[0].title, "Intro");
        assert_eq!(c[0].start_secs, 0.0);
        assert_eq!(c[1].end_secs, 1200.5);
        assert_eq!(c[2].title, "");
        assert!(chapters_from(&json!({})).is_empty());
    }

    #[test]
    fn chapter_title_ignores_tag_case() {
        let j = json!({"chapters":[
            {"start_time":"0.0","end_time":"10","tags":{"Title":"  Générique  "}},
            {"start_time":"10.0","end_time":"20","tags":{"TITLE":"Épisode"}}
        ]});
        let c = chapters_from(&j);
        assert_eq!(c[0].title, "Générique");
        assert_eq!(c[1].title, "Épisode");
    }

    #[test]
    fn error_message_uses_first_stderr_line() {
        let m = probe_error_message("\n  x.mkv: Invalid data found when processing input\nmore", "JSON");
        assert!(m.contains("Invalid data found"));
        assert!(!m.contains("more"));
        let m = probe_error_message("", "EOF while parsing");
        assert!(m.contains("EOF while parsing"));
    }
}
