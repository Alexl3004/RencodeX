//! Tests — groupes de release personnalisés (ajoutés depuis l'UI).
//!
//! Les groupes personnalisés sont un état global : tous les tests de ce
//! fichier prennent `LOCK` pour ne pas se marcher dessus, et remettent la
//! liste à zéro à la fin.

#[cfg(test)]
mod tests_custom_groups {
    use rencodex::naming::clean_filename;
    use rencodex::naming::regex::{
        custom_group_names, is_group_known, normalize_group_name, set_custom_groups,
        strip_known_groups, BUILTIN_GROUP_NAMES, KNOWN_GROUPS,
    };
    use std::sync::Mutex;

    static LOCK: Mutex<()> = Mutex::new(());

    fn title_of(raw: &str) -> String {
        clean_filename(raw.to_string(), vec![], vec![]).title
    }

    // ── normalize_group_name ──────────────────────────────────────────────

    #[test]
    fn normalize_trims_and_collapses_spaces() {
        assert_eq!(normalize_group_name("  My   Group ").unwrap(), "My Group");
    }

    #[test]
    fn normalize_strips_surrounding_brackets() {
        assert_eq!(normalize_group_name("[MyGroup]").unwrap(), "MyGroup");
        assert_eq!(normalize_group_name("(MyGroup)").unwrap(), "MyGroup");
    }

    #[test]
    fn normalize_rejects_invalid() {
        assert!(normalize_group_name("").is_err());
        assert!(normalize_group_name("   ").is_err());
        assert!(normalize_group_name("[]").is_err());
        assert!(normalize_group_name("---").is_err());
        assert!(normalize_group_name("a/b").is_err());
        assert!(normalize_group_name("a\\b").is_err());
        assert!(normalize_group_name("bad\u{0007}name").is_err());
        assert!(normalize_group_name(&"x".repeat(41)).is_err());
        assert!(normalize_group_name(&"x".repeat(40)).is_ok());
    }

    // ── liste intégrée ────────────────────────────────────────────────────

    #[test]
    fn builtin_list_is_exposed() {
        assert!(BUILTIN_GROUP_NAMES.contains(&"SubsPlease"));
        assert!(BUILTIN_GROUP_NAMES.len() > 100);
    }

    #[test]
    fn duplicates_are_detected_case_insensitively() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        set_custom_groups(&[]);
        assert!(is_group_known("subsplease"), "doublon avec la liste intégrée");
        assert!(!is_group_known("TotallyNewGroup"));
        set_custom_groups(&["TotallyNewGroup".to_string()]);
        assert!(is_group_known("totallynewgroup"), "doublon avec un groupe perso");
        set_custom_groups(&[]);
    }

    #[test]
    fn set_custom_groups_drops_invalid_and_duplicates() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        set_custom_groups(&[
            "Alpha".into(),
            "alpha".into(),      // doublon perso
            "SubsPlease".into(), // doublon intégré
            "".into(),           // invalide
            "[Beta]".into(),     // crochets retirés
        ]);
        assert_eq!(custom_group_names(), vec!["Alpha".to_string(), "Beta".to_string()]);
        set_custom_groups(&[]);
    }

    // ── effet sur clean_filename ──────────────────────────────────────────

    #[test]
    fn custom_group_is_stripped_from_title() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        // « Zorglub » (Majuscule + minuscules, ≤ 8 car.) ressemble à un mot
        // courant : le nettoyage générique `TRAIL_GROUP` le laisse volontairement
        // dans le titre. Seule la liste de groupes peut le retirer.
        let raw = "Film.Title.2022.1080p.BluRay-Zorglub.mkv";

        set_custom_groups(&[]);
        let before = title_of(raw);
        assert!(before.to_lowercase().contains("zorglub"),
            "sanity : groupe inconnu → reste dans le titre, reçu : {before}");

        set_custom_groups(&["Zorglub".to_string()]);
        let after = title_of(raw);
        assert!(!after.to_lowercase().contains("zorglub"),
            "groupe perso doit être retiré, reçu : {after}");
        assert!(after.contains("Film Title"), "titre préservé, reçu : {after}");
        set_custom_groups(&[]);
    }

    #[test]
    fn custom_group_stuck_after_codec_is_stripped() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        set_custom_groups(&[]);
        assert!(strip_known_groups("Anime Show x264-Zorglub").contains("Zorglub"));
        set_custom_groups(&["Zorglub".to_string()]);
        assert!(!strip_known_groups("Anime Show x264-Zorglub").contains("Zorglub"));
        set_custom_groups(&[]);
    }

    #[test]
    fn custom_group_with_dot_matches_spaced_name() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        // L'utilisateur tape « Zorglub.Team » ; le nom de fichier contient « Zorglub Team ».
        set_custom_groups(&["Zorglub.Team".to_string()]);
        assert_eq!(strip_known_groups("Show Title - Zorglub Team").trim(), "Show Title");
        assert_eq!(strip_known_groups("Show Title - Zorglub_Team").trim(), "Show Title");
        set_custom_groups(&[]);
    }

    #[test]
    fn short_custom_group_does_not_eat_end_of_a_word() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        set_custom_groups(&["QZ".to_string()]);
        // « …Quiz » se termine par « uiz », pas par un token « QZ » isolé.
        assert_eq!(strip_known_groups("Big Quiz").trim(), "Big Quiz");
        assert_eq!(strip_known_groups("Big Fizz").trim(), "Big Fizz");
        // Mais le vrai groupe isolé est bien retiré.
        assert_eq!(strip_known_groups("Big Movie - QZ").trim(), "Big Movie");
        assert_eq!(strip_known_groups("Big Movie QZ").trim(), "Big Movie");
        set_custom_groups(&[]);
    }

    #[test]
    fn builtin_behaviour_is_unchanged_without_custom_groups() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        set_custom_groups(&[]);
        // Référence : l'ancienne boucle directe sur KNOWN_GROUPS.
        for input in [
            "Anime Title - SubsPlease",
            "Anime.x264-Tsundere-Raws",
            "Film Title 1080p BluRay -YIFY",
            "Spectre 2015 1080p BluRay",
            "Finish Line",
        ] {
            let mut legacy = input.to_string();
            for re in KNOWN_GROUPS.iter() {
                legacy = re.replace_all(&legacy, " ").to_string();
            }
            assert_eq!(strip_known_groups(input), legacy, "divergence sur : {input}");
        }
    }

    #[test]
    fn removing_all_custom_groups_restores_default_behaviour() {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        set_custom_groups(&["ZorglubTeam".to_string()]);
        set_custom_groups(&[]);
        assert!(custom_group_names().is_empty());
        assert!(strip_known_groups("Film - ZorglubTeam").contains("ZorglubTeam"));
    }
}