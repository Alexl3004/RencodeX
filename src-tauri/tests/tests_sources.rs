//! Tests — sources vidéo (table intégrée, alias, sources personnalisées).
//!
//! Les sources personnalisées / désactivées / alias sont un état global : tous
//! les tests prennent `LOCK` et remettent tout à zéro à la fin (`reset`).

#[cfg(test)]
mod tests_sources {
    use rencodex::naming::clean_filename;
    use rencodex::naming::regex::{
        custom_source_defs, detect_source, disabled_source_names, extra_alias_map,
        has_source_hint, normalize_source_alias, normalize_source_label, set_custom_sources,
        set_disabled_sources, set_extra_aliases, source_owner, strip_sources, strip_tech_tags,
        SourceDef, BUILTIN_SOURCES,
    };
    use std::collections::BTreeMap;
    use std::sync::Mutex;

    static LOCK: Mutex<()> = Mutex::new(());

    fn reset() {
        set_custom_sources(&[]);
        set_disabled_sources(&[]);
        set_extra_aliases(&BTreeMap::new());
    }

    fn def(label: &str, aliases: &[&str]) -> SourceDef {
        SourceDef { label: label.into(), aliases: aliases.iter().map(|s| s.to_string()).collect() }
    }

    fn aliases_of(label: &str, aliases: &[&str]) -> BTreeMap<String, Vec<String>> {
        let mut m = BTreeMap::new();
        m.insert(label.to_string(), aliases.iter().map(|s| s.to_string()).collect());
        m
    }

    // ── validation ────────────────────────────────────────────────────────

    #[test]
    fn label_validation() {
        assert_eq!(normalize_source_label("  WEB   HR ").unwrap(), "WEB HR");
        assert!(normalize_source_label("WEB-HR+.1").is_ok());
        assert!(normalize_source_label("").is_err());
        assert!(normalize_source_label("---").is_err());
        assert!(normalize_source_label("a/b").is_err());
        assert!(normalize_source_label("a_b").is_err());
        assert!(normalize_source_label(&"x".repeat(21)).is_err());
        assert!(normalize_source_label(&"x".repeat(20)).is_ok());
    }

    #[test]
    fn alias_validation() {
        assert_eq!(normalize_source_alias("  WEB.HR ").unwrap(), "WEB.HR");
        assert!(normalize_source_alias("").is_err());
        assert!(normalize_source_alias("---").is_err());
        assert!(normalize_source_alias("a/b").is_err());
        assert!(normalize_source_alias("bad\u{0007}").is_err());
    }

    // ── comportement par défaut ───────────────────────────────────────────

    #[test]
    fn default_detection_is_unchanged() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        for (input, expected) in [
            ("Show.S01E01.1080p.WEB-DL", "WEB-DL"),
            ("Show S01E01 1080p WEBDL", "WEB-DL"),
            ("Film 1080p WEBRip", "WEBRip"),
            ("Film 1080p Blu-Ray", "BluRay"),
            ("Film 1080p BDRip", "BDRip"),
            ("Film 1080p BRRip", "BRRip"),
            ("Film 720p HDTV", "HDTV"),
            ("Film DVDRip", "DVDRip"),
            ("Film HDRip", "HDRip"),
            ("Film 1080p BD", "BluRay"),
            ("Film 1080p WEB", "WEB"),
            ("Webmaster 1080p", ""),
            ("Film 1080p", ""),
        ] {
            assert_eq!(detect_source(input), expected, "détection sur : {input}");
        }
    }

    #[test]
    fn web_dl_is_not_overridden_by_web_or_custom() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        assert_eq!(detect_source("Film 1080p WEB WEB-DL"), "WEB-DL");
        set_custom_sources(&[def("WEB-HR", &[])]);
        assert_eq!(detect_source("Film 1080p WEB-DL WEB HR"), "WEB-DL");
        assert_eq!(detect_source("Film 1080p WEB HR"), "WEB-HR");
        reset();
    }

    #[test]
    fn strip_order_keeps_web_dl_intact() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        let out = strip_sources("Film 1080p WEB DL x264");
        assert!(!out.to_uppercase().contains("WEB"), "reçu : {out}");
        assert!(!out.to_uppercase().contains("DL"), "reçu : {out}");
        reset();
    }

    // ── Remux ─────────────────────────────────────────────────────────────

    #[test]
    fn remux_wins_over_bluray_and_strips_both() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        assert_eq!(detect_source("Film.BluRay.REMUX"), "Remux");
        let out = strip_sources("Film BluRay REMUX");
        assert!(!out.to_lowercase().contains("bluray"), "reçu : {out}");
        assert!(!out.to_lowercase().contains("remux"), "reçu : {out}");
        reset();
    }

    #[test]
    fn disabling_remux_leaves_it_to_tech_tags() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        set_disabled_sources(&["Remux".to_string()]);
        assert_eq!(detect_source("Film.BluRay.REMUX"), "BluRay");
        let after_sources = strip_sources("Film BluRay REMUX");
        assert!(after_sources.contains("REMUX"), "reçu : {after_sources}");
        assert!(!strip_tech_tags(&after_sources).contains("REMUX"));
        reset();
    }

    // ── sources personnalisées ────────────────────────────────────────────

    #[test]
    fn custom_source_spellings_give_one_label() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        set_custom_sources(&[def("WEB-HR", &["WEBHR", "WEB.HR"])]);
        for input in ["Film 1080p WEB-HR", "Film 1080p WEB HR", "Film.1080p.WEB.HR", "Film 1080p WEBHR"] {
            assert_eq!(detect_source(input), "WEB-HR", "sur : {input}");
        }
        // Le générique WEB ne mange pas le début de la source personnalisée.
        let out = strip_sources("Film 2010 1080p WEB HR");
        assert!(!out.to_uppercase().contains("WEB"), "reçu : {out}");
        assert!(!out.to_uppercase().contains("HR"), "reçu : {out}");
        reset();
    }

    #[test]
    fn custom_source_with_distinct_alias() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        set_custom_sources(&[def("Mega Rip", &["MGRip"])]);
        assert_eq!(detect_source("Film 1080p MGRip"), "Mega Rip");
        assert_eq!(detect_source("Film 1080p Mega.Rip"), "Mega Rip");
        assert_eq!(custom_source_defs()[0].aliases, vec!["MGRip".to_string()]);
        reset();
    }

    // ── alias sur source intégrée ─────────────────────────────────────────

    #[test]
    fn extra_alias_keeps_builtin_label() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        set_extra_aliases(&aliases_of("WEB-DL", &["WEB-HD"]));
        assert_eq!(detect_source("Film 1080p WEB HD"), "WEB-DL");
        assert_eq!(detect_source("Film.1080p.WEB-HD"), "WEB-DL");
        let out = strip_sources("Film 1080p WEB HD");
        assert!(!out.to_uppercase().contains("WEB"), "reçu : {out}");
        assert_eq!(extra_alias_map().get("web-dl").map(|v| v.len()), Some(1));
        reset();
    }

    // ── désactivation ─────────────────────────────────────────────────────

    #[test]
    fn disabled_web_is_left_untouched() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        set_disabled_sources(&["WEB".to_string(), "not-a-source".to_string()]);
        assert_eq!(disabled_source_names(), vec!["web".to_string()]);
        assert_eq!(detect_source("Film 1080p WEB"), "");
        assert_eq!(strip_sources("Film WEB"), "Film WEB");
        assert_eq!(detect_source("Film 1080p WEB-DL"), "WEB-DL");
        reset();
    }

    // ── doublons ──────────────────────────────────────────────────────────

    #[test]
    fn owner_lookup_ignores_case_and_separators() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        assert_eq!(source_owner("web dl", None).as_deref(), Some("WEB-DL"));
        assert_eq!(source_owner("webrip", None).as_deref(), Some("WEBRip"));
        assert_eq!(source_owner("BD", None).as_deref(), Some("BluRay"));
        assert_eq!(source_owner("Brand-New", None), None);
        assert_eq!(source_owner("web dl", Some("WEB-DL")), None);
        set_custom_sources(&[def("WEB-HR", &["HRW"])]);
        assert_eq!(source_owner("hrw", None).as_deref(), Some("WEB-HR"));
        assert_eq!(source_owner("hrw", Some("web-hr")), None);
        set_extra_aliases(&aliases_of("HDTV", &["TVHD"]));
        assert_eq!(source_owner("tv-hd", None).as_deref(), Some("HDTV"));
        reset();
    }

    #[test]
    fn set_custom_sources_drops_invalid_and_duplicates() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        set_custom_sources(&[
            def("Alpha", &["Al", "al", "WEBDL"]), // « al » doublon, « WEBDL » pris par WEB-DL
            def("alpha", &[]),                    // libellé en doublon
            def("WEBRip", &[]),                   // libellé intégré
            def("", &[]),                         // invalide
            def("Beta", &["Al"]),                 // alias pris par Alpha
        ]);
        let defs = custom_source_defs();
        assert_eq!(defs.len(), 2);
        assert_eq!(defs[0], def("Alpha", &["Al"]));
        assert_eq!(defs[1], def("Beta", &[]));
        reset();
    }

    #[test]
    fn set_extra_aliases_drops_taken_aliases_and_unknown_labels() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        set_custom_sources(&[def("Alpha", &["Al"])]);
        let mut m = aliases_of("HDTV", &["al", "WEBDL", "TVHD", "tv hd"]);
        m.insert("unknown".into(), vec!["zzz".into()]);
        set_extra_aliases(&m);
        assert_eq!(extra_alias_map().get("hdtv"), Some(&vec!["TVHD".to_string()]));
        assert!(extra_alias_map().get("unknown").is_none());
        reset();
    }

    #[test]
    fn applying_the_same_state_twice_does_not_duplicate() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        let defs = vec![def("WEB-HR", &["WEBHR2"])];
        let extra = aliases_of("WEB-DL", &["WEB-HD"]);
        for _ in 0..2 {
            let mut all = custom_source_defs();
            all.extend(defs.clone());
            set_custom_sources(&all);
            set_extra_aliases(&extra);
        }
        assert_eq!(custom_source_defs().len(), 1);
        assert_eq!(extra_alias_map().get("web-dl").map(|v| v.len()), Some(1));
        reset();
    }

    // ── year_hint ─────────────────────────────────────────────────────────

    #[test]
    fn source_hint_matches_previous_hardcoded_checks() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        for hinted in ["WEB-DL", "WEBRip", "BluRay", "WEB"] {
            assert!(has_source_hint(hinted), "devrait signaler : {hinted}");
        }
        for plain in ["BDRip", "HDTV", "DVDRip", "REMUX", "Film"] {
            assert!(!has_source_hint(plain), "ne doit pas signaler : {plain}");
        }
        set_custom_sources(&[def("WEB-HR", &[])]);
        assert!(has_source_hint("WEB HR"));
        set_disabled_sources(&["WEB".to_string()]);
        assert!(!has_source_hint("WEB"));
        reset();
    }

    #[test]
    fn builtin_table_is_sane() {
        assert!(BUILTIN_SOURCES.iter().any(|s| s.label == "Remux" && s.score == 11));
        assert!(BUILTIN_SOURCES.iter().all(|s| !s.aliases.is_empty()));
    }

    // ── clean_filename ────────────────────────────────────────────────────
    // (nécessite le pipeline complet)

    fn cleaned(raw: &str) -> (String, String) {
        let c = clean_filename(raw.to_string(), vec![], vec![]);
        (c.title, c.source)
    }

    #[test]
    fn clean_filename_default_source_unchanged() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        assert_eq!(cleaned("Show.S01E01.1080p.WEB-DL.mkv").1, "WEB-DL");
    }

    #[test]
    fn clean_filename_remux() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        let (title, source) = cleaned("Film.Title.2022.1080p.BluRay.REMUX.mkv");
        assert_eq!(source, "Remux");
        assert!(!title.to_lowercase().contains("bluray"), "reçu : {title}");
        assert!(!title.to_lowercase().contains("remux"), "reçu : {title}");
        reset();
    }

    #[test]
    fn clean_filename_custom_source() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        set_custom_sources(&[def("WEB-HR", &["WEBHR"])]);
        let (title, source) = cleaned("Film.Title.2010.1080p.WEB.HR.mkv");
        assert_eq!(source, "WEB-HR");
        assert!(!title.to_uppercase().contains("HR"), "reçu : {title}");
        reset();
    }
}