//! Tests — piste de sous-titres « par défaut » (services/media/ffmpeg_args.rs).
//!
//! Fonctions pures : aucun état global, aucun FFmpeg requis.

mod default_sub {
    use rencodex::services::media::{
        pick_default_subtitle, subtitle_disposition_args, 
    };

    fn tracks(v: &[(&str, &str)]) -> Vec<(String, String)> {
        v.iter().map(|(l, t)| (l.to_string(), t.to_string())).collect()
    }

    fn args(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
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

    // ── subtitle_disposition_args ─────────────────────────────────────────────

    #[test]
    fn empty_setting_leaves_source_flags_untouched() {
        let t = tracks(&[("fre", ""), ("eng", "")]);
        assert!(subtitle_disposition_args(&t, "").is_empty());
        assert!(subtitle_disposition_args(&t, "   ").is_empty());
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
    fn language_missing_from_output_changes_nothing() {
        let t = tracks(&[("eng", ""), ("spa", "")]);
        assert!(subtitle_disposition_args(&t, "fre").is_empty());
    }

}
