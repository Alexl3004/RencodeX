//! Tests — piste de sous-titres « par défaut » (services/media/ffmpeg_args.rs).
//!
//! Fonctions pures : aucun état global, aucun FFmpeg requis.

mod default_sub {
    use rencodex::services::media::{
        is_forced_or_sdh_title, pick_default_subtitle, subtitle_disposition_args, DEFAULT_SUB_NONE,
    };

    fn tracks(v: &[(&str, &str)]) -> Vec<(String, String)> {
        v.iter().map(|(l, t)| (l.to_string(), t.to_string())).collect()
    }

    fn args(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    // ── is_forced_or_sdh_title ────────────────────────────────────────────────

    #[test]
    fn forced_and_sdh_titles_are_detected() {
        for t in ["Forced", "Français (Forcé)", "Sous-titres forcés", "English SDH", "Sourds et malentendants", "CC", "Hearing impaired"] {
            assert!(is_forced_or_sdh_title(t), "devrait être détecté : {t}");
        }
    }

    #[test]
    fn regular_titles_are_not_flagged() {
        for t in ["", "Français", "English", "Full", "Accord parfait", "Enforcement"] {
            assert!(!is_forced_or_sdh_title(t), "faux positif : {t}");
        }
    }

    // ── pick_default_subtitle ─────────────────────────────────────────────────

    #[test]
    fn picks_first_track_of_the_wanted_language() {
        let t = tracks(&[("eng", ""), ("fre", ""), ("fre", "")]);
        assert_eq!(pick_default_subtitle(&t, "fre"), Some(1));
    }

    #[test]
    fn prefers_full_track_over_forced_or_sdh() {
        let t = tracks(&[("fre", "Forced"), ("fre", "SDH"), ("fre", "Complet")]);
        assert_eq!(pick_default_subtitle(&t, "fre"), Some(2));
    }

    #[test]
    fn falls_back_to_forced_when_it_is_the_only_one() {
        let t = tracks(&[("eng", ""), ("fre", "Forced")]);
        assert_eq!(pick_default_subtitle(&t, "fre"), Some(1));
    }

    #[test]
    fn language_match_ignores_case_and_spaces() {
        let t = tracks(&[("FRE", "")]);
        assert_eq!(pick_default_subtitle(&t, " fre "), Some(0));
    }

    #[test]
    fn unknown_language_none_and_empty_give_no_pick() {
        let t = tracks(&[("eng", "")]);
        assert_eq!(pick_default_subtitle(&t, "fre"), None);
        assert_eq!(pick_default_subtitle(&t, ""), None);
        assert_eq!(pick_default_subtitle(&t, DEFAULT_SUB_NONE), None);
    }

    // ── subtitle_disposition_args ─────────────────────────────────────────────

    #[test]
    fn empty_setting_leaves_source_flags_untouched() {
        let t = tracks(&[("fre", ""), ("eng", "")]);
        assert!(subtitle_disposition_args(&t, "").is_empty());
        assert!(subtitle_disposition_args(&t, "   ").is_empty());
    }

    #[test]
    fn no_tracks_gives_no_args() {
        assert!(subtitle_disposition_args(&[], "fre").is_empty());
        assert!(subtitle_disposition_args(&[], DEFAULT_SUB_NONE).is_empty());
    }

    #[test]
    fn chosen_track_gets_default_and_others_lose_it() {
        let t = tracks(&[("eng", ""), ("fre", ""), ("spa", "")]);
        assert_eq!(
            subtitle_disposition_args(&t, "fre"),
            args(&[
                "-disposition:s:0", "-default",
                "-disposition:s:1", "+default",
                "-disposition:s:2", "-default",
            ])
        );
    }

    #[test]
    fn only_one_track_is_ever_marked_default() {
        let t = tracks(&[("fre", ""), ("fre", ""), ("fre", "")]);
        let a = subtitle_disposition_args(&t, "fre");
        assert_eq!(a.iter().filter(|x| *x == "+default").count(), 1);
        assert_eq!(a.iter().filter(|x| *x == "-default").count(), 2);
    }

    #[test]
    fn none_removes_default_from_every_track() {
        let t = tracks(&[("fre", ""), ("eng", "")]);
        assert_eq!(
            subtitle_disposition_args(&t, DEFAULT_SUB_NONE),
            args(&["-disposition:s:0", "-default", "-disposition:s:1", "-default"])
        );
    }

    #[test]
    fn language_missing_from_output_changes_nothing() {
        let t = tracks(&[("eng", ""), ("spa", "")]);
        assert!(subtitle_disposition_args(&t, "fre").is_empty());
    }

    #[test]
    fn flags_are_added_or_removed_never_replaced() {
        // « +default » / « -default » ne touchent pas au flag « forced » de la source
        // (contrairement à « -disposition:s:N default » qui écraserait tous les flags).
        let t = tracks(&[("fre", "Forced"), ("fre", "")]);
        let a = subtitle_disposition_args(&t, "fre");
        assert!(a.iter().all(|x| x.starts_with("-disposition") || x == "+default" || x == "-default"));
    }
}
