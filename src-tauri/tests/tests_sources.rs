//! Tests — sources vidéo (table intégrée, alias, sources personnalisées).
//!
//! Les sources personnalisées / désactivées / alias sont un état global : tous
//! les tests prennent `LOCK` et remettent tout à zéro à la fin (`reset`).

#[cfg(test)]
mod tests_sources {
    use rencodex::naming::clean_filename;
    use rencodex::naming::regex::{
        custom_source_defs, detect_source, extra_alias_map,
        set_custom_sources,
        set_disabled_sources, set_extra_aliases, strip_sources, 
        SourceDef, 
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

    // ── DCP ───────────────────────────────────────────────────────────────

    #[test]
    fn dcp_is_detected_and_removed_from_title() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        for name in [
            "Film.Title.2024.MULTi.1080p.DCP.x265-GRP.mkv",
            "Film Title (2024) VOSTFR 1080p DCPRip x264.mkv",
            "Film.Title.2024.DCP-Rip.1080p.mkv",
            "Film.Title.2024.DCP.mkv",
            "Film Title (2024) [DCP] [1080p].mkv",
            "Film.Title.2024.1080p.WEB.DCP.x265.mkv",
        ] {
            let (title, source) = cleaned(name);
            assert_eq!(source, "DCP", "source sur : {name}");
            assert_eq!(title.to_lowercase(), "film title", "titre sur : {name}");
        }
        // Pas au milieu d'un mot.
        assert_eq!(detect_source("Film DCPX 1080p"), "");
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

    // ── doublons ──────────────────────────────────────────────────────────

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