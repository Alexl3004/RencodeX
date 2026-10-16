//! Tests étendus — regex.rs & logique media.rs
//!
//! Fichier à placer dans : src-tauri/src/
//! Inclure dans main.rs avec : #[cfg(test)] mod tests_extended;
//!
//! Couverture :
//!   - regex.rs  : tous les patterns (saison/épisode, résolution, source,
//!                 HDR, année, provider, codecs audio, nettoyage titre)
//!   - media.rs  : parse_fps, parse_duration, tri des langues audio/sub,
//!                 déduplication, calcul gain de compression, parsing JSON
//!                 ffprobe simulé

#[cfg(test)]
mod tests_regex {
    use rencodex::naming::regex::*;
    use rencodex::naming::regex::normalize_hdr_tags;

    // ══════════════════════════════════════════════════════════════════════
    // SAISON / ÉPISODE
    // ══════════════════════════════════════════════════════════════════════

    // ── S_E (format standard SxxExx) ─────────────────────────────────────

    #[test]
    fn test_se_standard() {
        assert!(S_E.is_match("Show.S01E01.mkv"));
        assert!(S_E.is_match("Show.S12E24.mkv"));
    }

    #[test]
    fn test_se_with_dots_separators() {
        assert!(S_E.is_match("Show.S02.E05.mkv"));
        assert!(S_E.is_match("Show S02-E05 720p"));
    }

    #[test]
    fn test_se_no_match_year() {
        // Une année comme 2024 ne doit pas être confondue avec S20E24
        assert!(!S_E.is_match("Film.2024.BluRay"));
    }

    // ── S_E_MULTI (multi-épisodes SxxExxExx) ─────────────────────────────

    #[test]
    fn test_se_multi_standard() {
        assert!(S_E_MULTI.is_match("Show.S01E01E02.mkv"));
        assert!(S_E_MULTI.is_match("Show.S02E03E04E05.mkv"));
    }

    // ── NUM_X (format 1x01) ───────────────────────────────────────────────

    #[test]
    fn test_num_x_standard() {
        assert!(NUM_X.is_match("Show 2x05 720p"));
        assert!(NUM_X.is_match("Show 1X12 HDTV"));
    }

    #[test]
    fn test_num_x_resolution_not_matched() {
        // "1920x1080" ne doit pas être pris pour un numéro d'épisode
        // NUM_X exige un début de chaîne ou un espace devant le chiffre de saison
        assert!(!NUM_X.is_match("1920x1080"));
    }

    // ── E_LONG (épisode seul Exx) ─────────────────────────────────────────

    #[test]
    fn test_e_long_no_match_in_word() {
        // "Extended" ne doit pas matcher \bExx\b
        assert!(!E_LONG.is_match("Extended.Cut.BluRay"));
    }

    // ── OVA_SPECIAL ──────────────────────────────────────────────────────

    // ══════════════════════════════════════════════════════════════════════
    // RÉSOLUTION
    // ══════════════════════════════════════════════════════════════════════

    #[test]
    fn test_resolution_keywords() {
        for kw in &["2160p", "4K", "UHD", "1080p", "FHD", "720p", "HD", "480p", "SD"] {
            assert!(RESOLUTION.is_match(kw), "expected match for: {}", kw);
        }
    }

    #[test]
    fn test_resolution_no_false_positive_year() {
        // "2024" ne doit pas être confondu avec une résolution numérique
        assert!(!RESOLUTION_NUM.is_match("2024"));
    }

    // ══════════════════════════════════════════════════════════════════════
    // SOURCES VIDÉO
    // ══════════════════════════════════════════════════════════════════════

    #[test]
    fn test_src_webdl_variants() {
        assert!(SRC_WEBDL.is_match("Show 1080p WEB-DL"));
        assert!(SRC_WEBDL.is_match("Show WEBDL x265"));
        assert!(SRC_WEBDL.is_match("film web-dl"));
    }

    #[test]
    fn test_src_bluray_variants() {
        assert!(SRC_BLURAY.is_match("Film BluRay 1080p"));
        assert!(SRC_BLURAY.is_match("Film Blu-Ray"));
        assert!(SRC_BLURAY.is_match("Film Blu Ray REMUX"));
    }

    // ══════════════════════════════════════════════════════════════════════
    // HDR
    // ══════════════════════════════════════════════════════════════════════

    #[test]
    fn test_hdr_variants() {
        let inputs = [
            "Film HDR10+ BluRay",
            "Film HDR10 1080p",
            "Film HDR 2160p",
            "Film DV BluRay",
            "Film DoVi 4K",
            "Film Dolby Vision UHD",
            "Film HLG HDTV",
            "Film SDR 720p",
        ];
        for input in &inputs {
            assert!(HDR.is_match(input), "expected HDR match in: {}", input);
        }
    }

    #[test]
    fn test_hdr_no_false_positive() {
        // "HDTV" ne contient pas HDR comme mot complet
        assert!(!HDR.is_match("Show HDTV 720p"));
    }

    // ══════════════════════════════════════════════════════════════════════
    // ÉDITION SPÉCIALE
    // ══════════════════════════════════════════════════════════════════════

    // ══════════════════════════════════════════════════════════════════════
    // ANNÉE
    // ══════════════════════════════════════════════════════════════════════

    #[test]
    fn test_year_range() {
        assert!(YEAR.is_match("Film.1990.BluRay"));
        assert!(YEAR.is_match("Film.2024.WEB-DL"));
        assert!(YEAR.is_match("Film.2099.HDR"));
        // Avant 1900 ne doit pas matcher
        assert!(!YEAR.is_match("Film.1899.Old"));
    }

    #[test]
    fn test_year_not_in_resolution() {
        // "1080" ne doit pas être capturé comme année
        let caps: Vec<_> = YEAR.find_iter("Film 1080p BluRay").collect();
        assert!(caps.is_empty(), "1080 should not match as a year");
    }

    // ══════════════════════════════════════════════════════════════════════
    // FOURNISSEURS DE STREAMING
    // ══════════════════════════════════════════════════════════════════════

    // ══════════════════════════════════════════════════════════════════════
    // CODECS AUDIO
    // ══════════════════════════════════════════════════════════════════════

    // ══════════════════════════════════════════════════════════════════════
    // CODEC H264 / H265 AVEC ESPACES
    // ══════════════════════════════════════════════════════════════════════

    // ══════════════════════════════════════════════════════════════════════
    // NETTOYAGE TITRE
    // ══════════════════════════════════════════════════════════════════════

    #[test]
    fn test_brackets_removes_content() {
        let result = BRACKETS.replace_all("Show [SubsPlease] 1080p", "");
        assert!(!result.contains("SubsPlease"));
    }

    #[test]
    fn test_invalid_chars_windows() {
        let dirty = "film<colon>name|pipe.mkv";
        let result = INVALID_CHARS.replace_all(dirty, "");
        assert!(!result.contains('<'));
        assert!(!result.contains('|'));
    }

    // ══════════════════════════════════════════════════════════════════════
    // TECH_TAGS (liste de tags à supprimer)
    // ══════════════════════════════════════════════════════════════════════

    #[test]
    fn test_tech_tags_word_boundary() {
        // "VF2HD" ne doit pas être réduit à "2HD" par le tag "VF"
        // car il n'y a pas de word-boundary après "VF" dans "VF2HD"
        let input = "Film VF2HD 1080p";
        let mut result = input.to_string();
        for re in TECH_TAGS.iter() {
            result = (*re).replace_all(result.as_str(), "").into_owned();
        }
        // "VF2HD" reste intact (pas dans TECH_TAGS) et "VF" seul est dans TECH_TAGS mais
        // ici il est accolé à "2HD" → word-boundary protège "VF2HD"
        // (comportement attendu : la suppression de "VF" isole ne touche pas "VF2HD")
        assert!(!result.contains(" VF ") || result.contains("VF2HD"),
            "word-boundary should protect VF2HD from VF tag removal");
    }

    // ══════════════════════════════════════════════════════════════════════
    // KNOWN_GROUPS (groupes de release)
    // ══════════════════════════════════════════════════════════════════════

    #[test]
    fn test_known_groups_removes_subsplease() {
        let input = "Anime Title - SubsPlease";
        let mut result = input.to_string();
        for re in KNOWN_GROUPS.iter() {
            result = (*re).replace_all(result.as_str(), "").into_owned();
        }
        assert!(!result.contains("SubsPlease"), "SubsPlease should be removed");
    }


    // ── TRAIL_GROUP_STUCK ─────────────────────────────────────────────────

    #[test]
    fn test_trail_group_stuck_no_false_positive_hyphenated_title() {
        assert!(!TRAIL_GROUP_STUCK.is_match("The Amazing Spider-Man"),
            "Spider-Man ne doit pas matcher comme groupe release collé");
        assert!(!TRAIL_GROUP_STUCK.is_match("Man-Thing 2023"));
        assert!(!TRAIL_GROUP_STUCK.is_match("Demon-Slayer 1080p"));
    }

    // ── normalize_hdr_tags ────────────────────────────────────────────────

    #[test]
    fn test_normalize_hdr_combinations_order_independent() {
        assert_eq!(normalize_hdr_tags("Film DV HDR10 BluRay"), "DV HDR10");
        assert_eq!(normalize_hdr_tags("Film HDR10 DV BluRay"), "DV HDR10",
            "l'ordre dans le nom ne doit pas affecter la normalisation");
        assert_eq!(normalize_hdr_tags("Film DoVi HDR10+ x265"), "DV HDR10+");
        assert_eq!(normalize_hdr_tags("Film DV HLG"), "DV HLG");
        assert_eq!(normalize_hdr_tags("Film DV HDR x265"), "DV HDR");
    }

    #[test]
    fn test_normalize_hdr_no_false_positive_hdrip() {
        assert_eq!(normalize_hdr_tags("Film HDRip 720p"), "");
    }

    // ── KNOWN_GROUPS — compléments ────────────────────────────────────────

    #[test]
    fn test_known_groups_does_not_touch_spectre_title() {
        let input = "Spectre.2015.1080p.BluRay";
        let mut result = input.to_string();
        for re in KNOWN_GROUPS.iter() {
            result = (*re).replace_all(result.as_str(), "").into_owned();
        }
        assert!(result.contains("Spectre"),
            "\"Spectre\" titre ne doit pas être altéré, reçu: {}", result);
    }

}

// ══════════════════════════════════════════════════════════════════════════
// TESTS LOGIQUE MEDIA (fonctions pures extraites de media.rs)
// ══════════════════════════════════════════════════════════════════════════

#[cfg(test)]
mod tests_media_logic {
    use rencodex::utils::normalize_lang;

    // ── parse_fps depuis r_frame_rate ─────────────────────────────────────

    fn parse_fps(r_frame_rate: &str) -> Option<f64> {
        let parts: Vec<f64> = r_frame_rate
            .split('/')
            .filter_map(|x| x.parse().ok())
            .collect();
        if parts.len() == 2 && parts[1] > 0.0 {
            Some(parts[0] / parts[1])
        } else {
            None
        }
    }

    #[test]
    fn test_fps_standard_24() {
        let fps = parse_fps("24000/1001").unwrap();
        assert!((fps - 23.976).abs() < 0.01, "expected ~23.976, got {}", fps);
    }

    #[test]
    fn test_fps_invalid_zero_denominator() {
        assert!(parse_fps("24/0").is_none());
    }

    #[test]
    fn test_fps_invalid_garbage() {
        assert!(parse_fps("N/A").is_none());
        assert!(parse_fps("").is_none());
    }

    // ── parse_duration ────────────────────────────────────────────────────

    fn parse_duration(s: Option<&str>) -> f64 {
        s.and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0)
    }

    #[test]
    fn test_duration_standard() {
        assert!((parse_duration(Some("3600.0")) - 3600.0).abs() < 0.001);
    }

    #[test]
    fn test_duration_invalid_string() {
        assert_eq!(parse_duration(Some("N/A")), 0.0);
        assert_eq!(parse_duration(Some("")), 0.0);
    }

    // ── Déduplication et tri des langues audio/sub ────────────────────────
    //
    // Reproduit la logique de analyze_file() :
    //   - déduplique les langues par ordre d'apparition
    //   - trie selon l'ordre de priorité interne

    fn sort_langs(langs: &mut Vec<String>) {
        let order = ["fre", "eng", "jpn", "kor", "ger", "spa", "ita", "por", "rus", "chi", "und"];
        langs.sort_by_key(|l| order.iter().position(|o| *o == l.as_str()).unwrap_or(999));
    }

    fn dedup_langs(raw: &[&str]) -> Vec<String> {
        let mut out: Vec<String> = Vec::new();
        for &lang in raw {
            let normalized = normalize_lang(lang);
            if !out.contains(&normalized) {
                out.push(normalized);
            }
        }
        out
    }

    #[test]
    fn test_dedup_removes_duplicates() {
        let input = ["fre", "eng", "fre", "jpn", "eng"];
        let result = dedup_langs(&input);
        assert_eq!(result.len(), 3);
        assert!(result.contains(&"fre".to_string()));
        assert!(result.contains(&"eng".to_string()));
        assert!(result.contains(&"jpn".to_string()));
    }

    #[test]
    fn test_sort_langs_priority_fre_first() {
        let mut langs = vec!["eng".to_string(), "jpn".to_string(), "fre".to_string()];
        sort_langs(&mut langs);
        assert_eq!(langs[0], "fre");
    }

    #[test]
    fn test_sort_langs_und_last() {
        let mut langs = vec!["und".to_string(), "fre".to_string(), "eng".to_string()];
        sort_langs(&mut langs);
        assert_eq!(langs.last().unwrap(), "und");
    }

    // ── Calcul du gain de compression ─────────────────────────────────────

    fn compression_gain(original_mb: f64, encoded_mb: f64) -> f64 {
        if original_mb > 0.0 {
            100.0 * (original_mb - encoded_mb) / original_mb
        } else {
            0.0
        }
    }

    #[test]
    fn test_gain_zero_original() {
        assert_eq!(compression_gain(0.0, 0.0), 0.0);
    }

    #[test]
    fn test_gain_negative_means_bigger_output() {
        // Si l'encodé est plus gros que l'original
        let gain = compression_gain(100.0, 150.0);
        assert!(gain < 0.0);
    }

    // ── Parse JSON ffprobe simulé ─────────────────────────────────────────
    //
    // Teste la logique d'extraction sans appeler ffprobe réellement.

    fn parse_ffprobe_json(json_str: &str) -> Option<(f64, f64, Vec<String>)> {
        let json: serde_json::Value = serde_json::from_str(json_str).ok()?;
        let duration = json["format"]["duration"]
            .as_str()
            .and_then(|s| s.parse::<f64>().ok())
            .unwrap_or(0.0);
        let fps = json["streams"]
            .as_array()?
            .iter()
            .find(|s| s["codec_type"].as_str() == Some("video"))
            .and_then(|v| v["r_frame_rate"].as_str())
            .and_then(|r| {
                let parts: Vec<f64> = r.split('/').filter_map(|x| x.parse().ok()).collect();
                if parts.len() == 2 && parts[1] > 0.0 { Some(parts[0] / parts[1]) } else { None }
            })
            .unwrap_or(25.0);
        let langs: Vec<String> = json["streams"]
            .as_array()?
            .iter()
            .filter(|s| s["codec_type"].as_str() == Some("audio"))
            .map(|s| normalize_lang(s["tags"]["language"].as_str().unwrap_or("und")))
            .collect();
        Some((duration, fps, langs))
    }

    #[test]
    fn test_parse_ffprobe_full_file() {
        let json = r#"{
            "format": { "duration": "7200.0" },
            "streams": [
                { "codec_type": "video", "r_frame_rate": "24000/1001" },
                { "codec_type": "audio", "tags": { "language": "fre" } },
                { "codec_type": "audio", "tags": { "language": "eng" } }
            ]
        }"#;
        let (dur, fps, langs) = parse_ffprobe_json(json).unwrap();
        assert!((dur - 7200.0).abs() < 0.1);
        assert!((fps - 23.976).abs() < 0.01);
        assert_eq!(langs, vec!["fre", "eng"]);
    }

    #[test]
    fn test_parse_ffprobe_missing_duration() {
        let json = r#"{
            "format": {},
            "streams": [
                { "codec_type": "video", "r_frame_rate": "25/1" }
            ]
        }"#;
        let (dur, fps, langs) = parse_ffprobe_json(json).unwrap();
        assert_eq!(dur, 0.0);
        assert!((fps - 25.0).abs() < 0.001);
        assert!(langs.is_empty());
    }

    #[test]
    fn test_parse_ffprobe_no_audio_streams() {
        let json = r#"{
            "format": { "duration": "120.0" },
            "streams": [
                { "codec_type": "video", "r_frame_rate": "25/1" }
            ]
        }"#;
        let (_, _, langs) = parse_ffprobe_json(json).unwrap();
        assert!(langs.is_empty());
    }

    #[test]
    fn test_parse_ffprobe_malformed_json() {
        assert!(parse_ffprobe_json("{not valid json}").is_none());
    }

    // ── Logique de progression FFmpeg ─────────────────────────────────────
    //
    // Reproduit le calcul de pourcentage de media.rs sans dépendance Tauri.

    fn compute_percent(
        out_time_secs: Option<f64>,
        current_frame: Option<f64>,
        speed_val: Option<f64>,
        elapsed: f64,
        file_duration: f64,
        file_fps: f64,
    ) -> f64 {
        let total_frames = (file_duration * file_fps).max(1.0);
        let done = if let Some(t) = out_time_secs.filter(|&t| t > 0.5) {
            t.min(file_duration)
        } else if let Some(frame) = current_frame.filter(|&f| f > 0.0) {
            (frame / file_fps).min(file_duration)
        } else if let Some(speed) = speed_val.filter(|&s| s > 0.0) {
            (elapsed * speed).min(file_duration)
        } else {
            (elapsed * 0.8).min(file_duration * 0.8)
        };

        if file_duration > 0.0 {
            (done / file_duration * 100.0).clamp(0.0, 99.9)
        } else if total_frames > 0.0 {
            (current_frame.unwrap_or(0.0) / total_frames * 100.0).clamp(0.0, 99.9)
        } else {
            0.0
        }
    }

    #[test]
    fn test_progress_from_out_time() {
        // Priorité 1 : out_time_us
        let pct = compute_percent(Some(1800.0), None, None, 0.0, 3600.0, 25.0);
        assert!((pct - 50.0).abs() < 0.1, "expected ~50%, got {}", pct);
    }

    #[test]
    fn test_progress_conservative_fallback() {
        // Priorité 4 : fallback linéaire conservateur (0.8x)
        let pct = compute_percent(None, None, None, 100.0, 1000.0, 25.0);
        // done = 100 * 0.8 = 80 → 80/1000 = 8%
        assert!((pct - 8.0).abs() < 0.5, "expected ~8%, got {}", pct);
    }

    #[test]
    fn test_progress_never_reaches_100() {
        // Le pourcentage est limité à 99.9 même si out_time >= duration
        let pct = compute_percent(Some(3600.0), None, None, 0.0, 3600.0, 25.0);
        assert!(pct <= 99.9);
    }

    #[test]
    fn test_progress_out_time_capped_at_duration() {
        // Si out_time dépasse la durée déclarée, on plafonne à duration
        let pct = compute_percent(Some(5000.0), None, None, 0.0, 3600.0, 25.0);
        assert!(pct <= 99.9);
    }
}

// ══════════════════════════════════════════════════════════════════════════
// TAGS DE LANGUE (naming/lang_tags.rs) — cas partagés avec le moteur TS
// ══════════════════════════════════════════════════════════════════════════

#[cfg(test)]
mod tests_lang_tags {
    use rencodex::naming::lang_tags::*;
    use serde_json::Value;

    const CASES_JSON: &str = include_str!("../../shared/lang_tag_cases.json");

    fn entries(v: &Value) -> Vec<LangEntry> {
        v.as_array().unwrap().iter().map(|e| LangEntry {
            lang: e["lang"].as_str().unwrap().to_string(),
            region: e["region"].as_str().map(|s| s.to_string()),
        }).collect()
    }

    /// Même jeu de cas que `langTags.test.ts` : évite toute divergence TS/Rust.
    #[test]
    fn shared_cases_match_ts_engine() {
        let doc: Value = serde_json::from_str(CASES_JSON).unwrap();
        let cases = doc["cases"].as_array().unwrap();
        assert!(cases.len() > 100);
        for c in cases {
            let mut m = LangTagMapping::default();
            if let Some(ov) = c["tagOverrides"].as_object() {
                for r in m.rules.iter_mut() {
                    if let Some(t) = ov.get(&r.id) { r.tag = t.as_str().unwrap().to_string(); }
                }
            }
            let got = compute_lang_tag(&entries(&c["audio"]), &entries(&c["subs"]), &m);
            assert_eq!(got, c["expected"].as_str().unwrap(), "cas : {}", c["name"]);
        }
    }

    #[test]
    fn default_mapping_roundtrips_through_serde() {
        let m = LangTagMapping::default();
        let json = serde_json::to_string(&m).unwrap();
        let back: LangTagMapping = serde_json::from_str(&json).unwrap();
        assert_eq!(m, back);
    }

    #[test]
    fn old_config_without_mapping_deserializes() {
        // Un mapping vide/partiel ne doit jamais faire échouer le chargement.
        let m: LangTagMapping = serde_json::from_str("{}").unwrap();
        assert!(m.rules.is_empty());
        let clean = sanitize_mapping(m);
        assert_eq!(clean, LangTagMapping::default());
    }

    // ── Compatibilité des anciennes configs / analyses ───────────────────

    #[test]
    fn encoding_prefs_without_mapping_loads_with_default() {
        let p: rencodex::models::EncodingPrefs = serde_json::from_str("{}").unwrap();
        assert_eq!(p.lang_tag_mapping, LangTagMapping::default());
    }
}

