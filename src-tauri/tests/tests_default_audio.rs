//! Tests — piste audio « par défaut » (services/default_audio.rs).
//!
//! Fonctions pures : aucun état global, aucun FFmpeg requis.

mod default_audio {
    use rencodex::models::{
        DefaultAudioPick, DefaultAudioRule, DefaultAudioRules, DefaultAudioWhen, EncodingPrefs,
    };
    use rencodex::services::default_audio::{
        audio_disposition_args, is_commentary_or_ad_title, pick_default_audio, AudioContext,
        OutAudio,
    };

    fn tracks(v: &[(&str, &str)]) -> Vec<OutAudio> {
        v.iter().map(|(l, t)| OutAudio::new(l, t, "")).collect()
    }

    fn strs(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    fn rule(when: DefaultAudioWhen, lang: &str) -> DefaultAudioRule {
        DefaultAudioRule {
            id: lang.to_string(),
            enabled: true,
            when,
            pick: DefaultAudioPick { lang: lang.to_string(), region: None },
        }
    }

    fn rules_of(list: Vec<DefaultAudioRule>, if_none: &str) -> DefaultAudioRules {
        DefaultAudioRules {
            enabled: true,
            rules: Some(list),
            if_none: if_none.to_string(),
            preferred: None,
            fallback: None,
        }
    }

    fn ctx<'a>(kind: &'a str, subs: &'a [String]) -> AudioContext<'a> {
        AudioContext { kind, subs }
    }

    /// Réglages d'usine : animé → jpn, série/film → eng, repli fre > eng > jpn.
    fn pick_for(kind: &str, available: &[&str]) -> Option<usize> {
        let t: Vec<OutAudio> = available.iter().map(|l| OutAudio::new(l, "", "")).collect();
        pick_default_audio(&t, &DefaultAudioRules::default(), &ctx(kind, &[]))
    }

    // ── Les 4 scénarios historiques (réglages d'usine) ───────────────────────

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
        assert_eq!(pick_for("movie", &["fre"]), Some(0));
    }

    // ── Règles ordonnées ─────────────────────────────────────────────────────

    #[test]
    fn first_matching_rule_wins() {
        let r = rules_of(vec![
            rule(DefaultAudioWhen::default(), "fre"),
            rule(DefaultAudioWhen::default(), "eng"),
        ], "first");
        let t = tracks(&[("eng", ""), ("fre", "")]);
        assert_eq!(pick_default_audio(&t, &r, &ctx("movie", &[])), Some(1));
    }

    #[test]
    fn rule_whose_target_track_is_missing_falls_through_to_next() {
        let r = rules_of(vec![
            rule(DefaultAudioWhen::default(), "jpn"),
            rule(DefaultAudioWhen::default(), "eng"),
        ], "first");
        let t = tracks(&[("fre", ""), ("eng", "")]);
        assert_eq!(pick_default_audio(&t, &r, &ctx("movie", &[])), Some(1));
    }

    #[test]
    fn disabled_rule_is_skipped() {
        let mut off = rule(DefaultAudioWhen::default(), "fre");
        off.enabled = false;
        let r = rules_of(vec![off, rule(DefaultAudioWhen::default(), "eng")], "first");
        let t = tracks(&[("fre", ""), ("eng", "")]);
        assert_eq!(pick_default_audio(&t, &r, &ctx("movie", &[])), Some(1));
    }

    #[test]
    fn kind_condition_only_applies_to_that_kind() {
        let when = DefaultAudioWhen { kind: Some("anime".into()), ..Default::default() };
        let r = rules_of(vec![rule(when, "jpn"), rule(DefaultAudioWhen::default(), "fre")], "first");
        let t = tracks(&[("fre", ""), ("jpn", "")]);
        assert_eq!(pick_default_audio(&t, &r, &ctx("anime", &[])), Some(1));
        assert_eq!(pick_default_audio(&t, &r, &ctx("series", &[])), Some(0));
    }

    #[test]
    fn audio_count_condition() {
        let many = DefaultAudioWhen { audio_count: Some("many".into()), ..Default::default() };
        let r = rules_of(vec![rule(many, "eng"), rule(DefaultAudioWhen::default(), "fre")], "first");
        assert_eq!(pick_default_audio(&tracks(&[("fre", ""), ("eng", "")]), &r, &ctx("movie", &[])), Some(1));
        assert_eq!(pick_default_audio(&tracks(&[("fre", "")]), &r, &ctx("movie", &[])), Some(0));
    }

    #[test]
    fn audio_include_matches_when_any_listed_language_is_present() {
        let when = DefaultAudioWhen { audio_include: Some(strs(&["jpn", "kor"])), ..Default::default() };
        let r = rules_of(vec![rule(when, "fre"), rule(DefaultAudioWhen::default(), "eng")], "first");
        let with_kor = tracks(&[("eng", ""), ("kor", ""), ("fre", "")]);
        let without = tracks(&[("eng", ""), ("fre", "")]);
        assert_eq!(pick_default_audio(&with_kor, &r, &ctx("movie", &[])), Some(2));
        assert_eq!(pick_default_audio(&without, &r, &ctx("movie", &[])), Some(0));
    }

    #[test]
    fn subs_conditions() {
        let with_fre = DefaultAudioWhen { subs_include: Some(strs(&["fre"])), ..Default::default() };
        let no_subs = DefaultAudioWhen { subs_count: Some("none".into()), ..Default::default() };
        let r = rules_of(vec![
            rule(with_fre, "jpn"),   // ST français présents → VO
            rule(no_subs, "fre"),    // aucun ST → VF
            rule(DefaultAudioWhen::default(), "eng"),
        ], "first");
        let t = tracks(&[("fre", ""), ("eng", ""), ("jpn", "")]);
        let fre_sub = strs(&["fre"]);
        let eng_sub = strs(&["eng"]);
        assert_eq!(pick_default_audio(&t, &r, &ctx("movie", &fre_sub)), Some(2));
        assert_eq!(pick_default_audio(&t, &r, &ctx("movie", &[])), Some(0));
        assert_eq!(pick_default_audio(&t, &r, &ctx("movie", &eng_sub)), Some(1));
    }

    #[test]
    fn conditions_are_anded() {
        let when = DefaultAudioWhen {
            kind: Some("anime".into()),
            subs_include: Some(strs(&["fre"])),
            ..Default::default()
        };
        let r = rules_of(vec![rule(when, "jpn"), rule(DefaultAudioWhen::default(), "fre")], "first");
        let t = tracks(&[("fre", ""), ("jpn", "")]);
        let fre_sub = strs(&["fre"]);
        assert_eq!(pick_default_audio(&t, &r, &ctx("anime", &fre_sub)), Some(1));
        assert_eq!(pick_default_audio(&t, &r, &ctx("anime", &[])), Some(0)); // pas de ST → règle suivante
        assert_eq!(pick_default_audio(&t, &r, &ctx("movie", &fre_sub)), Some(0)); // pas animé
    }

    #[test]
    fn region_in_pick_selects_the_right_track() {
        let mut vfq = rule(DefaultAudioWhen::default(), "fre");
        vfq.pick.region = Some("CA".into());
        let r = rules_of(vec![vfq, rule(DefaultAudioWhen::default(), "fre")], "first");
        let t = vec![OutAudio::new("fre", "", "FR"), OutAudio::new("fre", "", "CA")];
        assert_eq!(pick_default_audio(&t, &r, &ctx("movie", &[])), Some(1));
        // Pas de piste CA → la règle suivante (sans région) prend la 1re piste française.
        let t2 = vec![OutAudio::new("fre", "", "FR"), OutAudio::new("fre", "", "")];
        assert_eq!(pick_default_audio(&t2, &r, &ctx("movie", &[])), Some(0));
    }

    // ── Si aucune règle ne désigne de piste ──────────────────────────────────

    #[test]
    fn if_none_first_takes_first_non_commentary_track() {
        let r = rules_of(vec![rule(DefaultAudioWhen::default(), "eng")], "first");
        let t = tracks(&[("ger", "Commentary"), ("spa", "")]);
        assert_eq!(pick_default_audio(&t, &r, &ctx("movie", &[])), Some(1));
    }

    #[test]
    fn if_none_first_with_only_commentary_tracks_takes_first() {
        let r = rules_of(vec![], "first");
        let t = tracks(&[("ger", "Commentary"), ("spa", "AD")]);
        assert_eq!(pick_default_audio(&t, &r, &ctx("movie", &[])), Some(0));
    }

    #[test]
    fn if_none_keep_leaves_the_source_untouched() {
        let r = rules_of(vec![rule(DefaultAudioWhen::default(), "eng")], "keep");
        let t = tracks(&[("ger", ""), ("spa", "")]);
        assert_eq!(pick_default_audio(&t, &r, &ctx("movie", &[])), None);
        assert!(audio_disposition_args(&t, &r, &ctx("movie", &[])).is_empty());
    }

    #[test]
    fn rule_with_empty_language_is_ignored() {
        let r = rules_of(vec![rule(DefaultAudioWhen::default(), "  ")], "first");
        let t = tracks(&[("fre", ""), ("eng", "")]);
        assert_eq!(pick_default_audio(&t, &r, &ctx("movie", &[])), Some(0));
    }

    #[test]
    fn no_tracks_gives_none() {
        let r = DefaultAudioRules::default();
        assert_eq!(pick_default_audio(&[], &r, &ctx("movie", &[])), None);
        assert!(audio_disposition_args(&[], &r, &ctx("movie", &[])).is_empty());
    }

    #[test]
    fn language_match_ignores_case_and_spaces() {
        let r = rules_of(vec![rule(DefaultAudioWhen::default(), " eng ")], "first");
        assert_eq!(pick_default_audio(&tracks(&[("ENG", "")]), &r, &ctx("movie", &[])), Some(0));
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
        let r = rules_of(vec![rule(DefaultAudioWhen::default(), "eng")], "first");
        let t = tracks(&[("eng", "Commentary"), ("eng", "AD"), ("eng", "Main")]);
        assert_eq!(pick_default_audio(&t, &r, &ctx("movie", &[])), Some(2));
    }

    #[test]
    fn commentary_is_used_when_it_is_the_only_track_of_the_language() {
        let r = rules_of(vec![rule(DefaultAudioWhen::default(), "eng")], "first");
        let t = tracks(&[("fre", ""), ("eng", "Commentary")]);
        assert_eq!(pick_default_audio(&t, &r, &ctx("movie", &[])), Some(1));
    }

    // ── audio_disposition_args ────────────────────────────────────────────────

    #[test]
    fn chosen_track_gets_default_and_others_lose_it() {
        let r = rules_of(vec![rule(DefaultAudioWhen::default(), "eng")], "first");
        let t = tracks(&[("fre", ""), ("eng", ""), ("jpn", "")]);
        assert_eq!(
            audio_disposition_args(&t, &r, &ctx("movie", &[])),
            vec![
                "-disposition:a:0", "-default",
                "-disposition:a:1", "+default",
                "-disposition:a:2", "-default",
            ]
        );
    }

    #[test]
    fn exactly_one_track_is_ever_marked_default() {
        let r = rules_of(vec![rule(DefaultAudioWhen::default(), "eng")], "first");
        let t = tracks(&[("eng", ""), ("eng", ""), ("eng", "")]);
        let a = audio_disposition_args(&t, &r, &ctx("movie", &[]));
        assert_eq!(a.iter().filter(|x| *x == "+default").count(), 1);
        assert_eq!(a.iter().filter(|x| *x == "-default").count(), 2);
    }

    // ── Modèle de données (sérialisation / migration) ────────────────────────

    #[test]
    fn factory_rules_match_the_historical_behaviour_and_are_disabled() {
        let r = DefaultAudioRules::default();
        assert!(!r.enabled, "désactivé par défaut : ne change rien aux sorties existantes");
        let eff = r.effective_rules();
        let summary: Vec<(Option<&str>, &str)> =
            eff.iter().map(|x| (x.when.kind.as_deref(), x.pick.lang.as_str())).collect();
        assert_eq!(summary, vec![
            (Some("anime"), "jpn"), (Some("series"), "eng"), (Some("movie"), "eng"),
            (None, "fre"), (None, "eng"), (None, "jpn"),
        ]);
        assert_eq!(r.if_none, "first");
    }

    #[test]
    fn partial_json_without_rules_uses_factory_rules() {
        let r: DefaultAudioRules = serde_json::from_str(r#"{"enabled": true}"#).unwrap();
        assert!(r.enabled);
        assert_eq!(r.effective_rules(), DefaultAudioRules::factory_rules());
        assert_eq!(r.if_none, "first");
    }

    #[test]
    fn legacy_format_is_migrated_to_equivalent_rules() {
        let r: DefaultAudioRules = serde_json::from_str(
            r#"{"enabled": true,
                "preferred": {"movie":"fre","series":"jpn","anime":"eng"},
                "fallback": ["eng","fre"]}"#,
        ).unwrap();
        let eff = r.effective_rules();
        let summary: Vec<(Option<&str>, &str)> =
            eff.iter().map(|x| (x.when.kind.as_deref(), x.pick.lang.as_str())).collect();
        assert_eq!(summary, vec![
            (Some("anime"), "eng"), (Some("series"), "jpn"), (Some("movie"), "fre"),
            (None, "eng"), (None, "fre"),
        ]);
        // Et le comportement est identique à l'ancien algorithme : préférée du type, puis repli.
        let t = tracks(&[("fre", ""), ("eng", "")]);
        assert_eq!(pick_default_audio(&t, &r, &ctx("anime", &[])), Some(1)); // anime → eng
        assert_eq!(pick_default_audio(&t, &r, &ctx("movie", &[])), Some(0)); // movie → fre
    }

    #[test]
    fn old_encoding_prefs_without_the_field_still_load() {
        let prefs: EncodingPrefs = serde_json::from_str("{}").unwrap();
        assert_eq!(prefs.default_audio_rules, DefaultAudioRules::default());
    }

    #[test]
    fn rules_round_trip_through_json_with_camel_case_conditions() {
        let when = DefaultAudioWhen {
            kind: Some("movie".into()),
            audio_count: Some("many".into()),
            subs_include: Some(strs(&["fre"])),
            ..Default::default()
        };
        let r = rules_of(vec![rule(when, "eng")], "keep");
        let json = serde_json::to_string(&r).unwrap();
        assert!(json.contains("\"audioCount\"") && json.contains("\"subsInclude\"") && json.contains("\"ifNone\""));
        let back: DefaultAudioRules = serde_json::from_str(&json).unwrap();
        assert_eq!(back, r);
    }
}
