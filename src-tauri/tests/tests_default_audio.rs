//! Tests — piste audio « par défaut » (services/default_audio.rs).
//!
//! Fonctions pures : aucun état global, aucun FFmpeg requis.

mod default_audio {
    use rencodex::models::{DefaultAudioRules, EncodingPrefs};
    use rencodex::services::default_audio::{
        audio_disposition_args, is_commentary_or_ad_title, pick_default_audio,
    };

    fn tracks(v: &[(&str, &str)]) -> Vec<(String, String)> {
        v.iter().map(|(l, t)| (l.to_string(), t.to_string())).collect()
    }

    fn langs(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    /// Réglages par défaut de l'application : animé → jpn, série/film → eng, repli fre > eng > jpn.
    fn pick_for(kind: &str, available: &[&str]) -> Option<usize> {
        let rules = DefaultAudioRules::default();
        let t: Vec<(String, String)> = available.iter().map(|l| (l.to_string(), String::new())).collect();
        let preferred = rules.preferred.get(kind).map(|s| s.as_str()).unwrap_or("");
        pick_default_audio(&t, preferred, &rules.fallback)
    }

    // ── Les 4 scénarios demandés ──────────────────────────────────────────────

    #[test]
    fn anime_multi_jpn_fr_defaults_to_japanese() {
        assert_eq!(pick_for("anime", &["fre", "jpn"]), Some(1));
        assert_eq!(pick_for("anime", &["jpn", "fre"]), Some(0));
    }

    #[test]
    fn series_multi_eng_fr_defaults_to_english() {
        assert_eq!(pick_for("series", &["fre", "eng"]), Some(1));
    }

    #[test]
    fn movie_multi_eng_fr_defaults_to_english() {
        assert_eq!(pick_for("movie", &["fre", "eng"]), Some(1));
    }

    #[test]
    fn movie_vf_fr_only_defaults_to_french() {
        // ENG préférée absente → repli → FR
        assert_eq!(pick_for("movie", &["fre"]), Some(0));
    }

    // ── Repli ─────────────────────────────────────────────────────────────────

    #[test]
    fn preferred_missing_uses_fallback_order() {
        let t = tracks(&[("ger", ""), ("jpn", ""), ("fre", "")]);
        // eng absent → fallback [fre, eng, jpn] → fre en premier
        assert_eq!(pick_default_audio(&t, "eng", &langs(&["fre", "eng", "jpn"])), Some(2));
        // fallback [jpn, fre] → jpn
        assert_eq!(pick_default_audio(&t, "eng", &langs(&["jpn", "fre"])), Some(1));
    }

    #[test]
    fn nothing_matches_takes_first_track() {
        let t = tracks(&[("ger", ""), ("spa", "")]);
        assert_eq!(pick_default_audio(&t, "eng", &langs(&["fre", "jpn"])), Some(0));
    }

    #[test]
    fn empty_preferred_only_uses_fallback() {
        let t = tracks(&[("eng", ""), ("fre", "")]);
        assert_eq!(pick_default_audio(&t, "", &langs(&["fre"])), Some(1));
        assert_eq!(pick_default_audio(&t, "  ", &langs(&["fre"])), Some(1));
    }

    #[test]
    fn no_preferred_no_fallback_takes_first_track() {
        let t = tracks(&[("eng", ""), ("fre", "")]);
        assert_eq!(pick_default_audio(&t, "", &[]), Some(0));
    }

    #[test]
    fn no_tracks_gives_none() {
        assert_eq!(pick_default_audio(&[], "eng", &langs(&["fre"])), None);
        assert!(audio_disposition_args(&[], "eng", &langs(&["fre"])).is_empty());
    }

    #[test]
    fn preferred_wins_over_fallback_even_when_listed_later() {
        let t = tracks(&[("fre", ""), ("jpn", "")]);
        assert_eq!(pick_default_audio(&t, "jpn", &langs(&["fre", "jpn"])), Some(1));
    }

    #[test]
    fn language_match_ignores_case_and_spaces() {
        let t = tracks(&[("ENG", "")]);
        assert_eq!(pick_default_audio(&t, " eng ", &[]), Some(0));
    }

    // ── Commentaires / audiodescription ──────────────────────────────────────

    #[test]
    fn commentary_and_ad_titles_are_detected() {
        for t in ["Commentary", "Director's Commentary", "Commentaire du réalisateur", "Audio Description", "AD", "English (AD)", "Audiodescription FR"] {
            assert!(is_commentary_or_ad_title(t), "devrait être détecté : {t}");
        }
    }

    #[test]
    fn regular_titles_are_not_flagged() {
        for t in ["", "English", "Français", "Dolby Digital 5.1", "Download", "Canada VFQ"] {
            assert!(!is_commentary_or_ad_title(t), "faux positif : {t}");
        }
    }

    #[test]
    fn prefers_regular_track_over_commentary_of_same_language() {
        let t = tracks(&[("eng", "Commentary"), ("eng", "AD"), ("eng", "Main")]);
        assert_eq!(pick_default_audio(&t, "eng", &[]), Some(2));
    }

    #[test]
    fn commentary_is_used_when_it_is_the_only_track_of_the_language() {
        let t = tracks(&[("fre", ""), ("eng", "Commentary")]);
        assert_eq!(pick_default_audio(&t, "eng", &langs(&["fre"])), Some(1));
    }

    #[test]
    fn last_resort_skips_leading_commentary_track() {
        let t = tracks(&[("ger", "Commentary"), ("spa", "")]);
        assert_eq!(pick_default_audio(&t, "eng", &[]), Some(1));
    }

    #[test]
    fn last_resort_with_only_commentary_tracks_takes_first() {
        let t = tracks(&[("ger", "Commentary"), ("spa", "AD")]);
        assert_eq!(pick_default_audio(&t, "eng", &[]), Some(0));
    }

    // ── audio_disposition_args ────────────────────────────────────────────────

    #[test]
    fn chosen_track_gets_default_and_others_lose_it() {
        let t = tracks(&[("fre", ""), ("eng", ""), ("jpn", "")]);
        assert_eq!(
            audio_disposition_args(&t, "eng", &[]),
            vec![
                "-disposition:a:0", "-default",
                "-disposition:a:1", "+default",
                "-disposition:a:2", "-default",
            ]
        );
    }

    #[test]
    fn exactly_one_track_is_ever_marked_default() {
        let t = tracks(&[("eng", ""), ("eng", ""), ("eng", "")]);
        let a = audio_disposition_args(&t, "eng", &[]);
        assert_eq!(a.iter().filter(|x| *x == "+default").count(), 1);
        assert_eq!(a.iter().filter(|x| *x == "-default").count(), 2);
    }

    #[test]
    fn single_track_is_marked_default() {
        let t = tracks(&[("fre", "")]);
        assert_eq!(audio_disposition_args(&t, "eng", &langs(&["jpn"])), vec!["-disposition:a:0", "+default"]);
    }

    // ── Modèle de données (sérialisation) ─────────────────────────────────────

    #[test]
    fn default_rules_match_the_requested_behaviour_and_are_disabled() {
        let r = DefaultAudioRules::default();
        assert!(!r.enabled, "désactivé par défaut : ne change rien aux sorties existantes");
        assert_eq!(r.preferred.get("anime").map(String::as_str), Some("jpn"));
        assert_eq!(r.preferred.get("series").map(String::as_str), Some("eng"));
        assert_eq!(r.preferred.get("movie").map(String::as_str), Some("eng"));
        assert_eq!(r.fallback, langs(&["fre", "eng", "jpn"]));
    }

    #[test]
    fn partial_json_fills_missing_fields_with_defaults() {
        let r: DefaultAudioRules = serde_json::from_str(r#"{"enabled": true}"#).unwrap();
        assert!(r.enabled);
        assert_eq!(r.preferred.get("anime").map(String::as_str), Some("jpn"));
        assert_eq!(r.fallback, langs(&["fre", "eng", "jpn"]));
    }

    #[test]
    fn old_encoding_prefs_without_the_field_still_load() {
        // Anciennes configs : pas de `default_audio_rules` → valeur par défaut (désactivée).
        let prefs: EncodingPrefs = serde_json::from_str("{}").unwrap();
        assert_eq!(prefs.default_audio_rules, DefaultAudioRules::default());
    }

    #[test]
    fn rules_round_trip_through_json() {
        let mut r = DefaultAudioRules::default();
        r.enabled = true;
        r.preferred.insert("series".into(), "fre".into());
        r.fallback = langs(&["jpn"]);
        let back: DefaultAudioRules = serde_json::from_str(&serde_json::to_string(&r).unwrap()).unwrap();
        assert_eq!(back, r);
    }
}
