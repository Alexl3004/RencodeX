//! Tests unitaires — formatage des noms de fichiers

#[cfg(test)]
mod tests {
    use rencodex::naming::clean_filename;
    use rencodex::utils::{normalize_lang, format_title_case, sanitize_filename, };

    // ── normalize_lang ────────────────────────────────────────────────────

    #[test]
    fn test_normalize_lang_basic() {
        assert_eq!(normalize_lang("fr"),      "fre");
        assert_eq!(normalize_lang("French"),  "fre");
        assert_eq!(normalize_lang("fre"),     "fre");
        assert_eq!(normalize_lang("en"),      "eng");
        assert_eq!(normalize_lang("jpn"),     "jpn");
        assert_eq!(normalize_lang("ja"),      "jpn");
        assert_eq!(normalize_lang("ko"),      "kor");
        assert_eq!(normalize_lang("zh"),      "chi");
        assert_eq!(normalize_lang(""),        "und");
        assert_eq!(normalize_lang("und"),     "und");
    }

    // ── format_title_case ─────────────────────────────────────────────────

    #[test]
    fn test_title_case_basic() {
        assert_eq!(format_title_case("the dark knight"), "The Dark Knight");
    }

    // ── sanitize_filename ─────────────────────────────────────────────────

    #[test]
    fn test_sanitize_removes_invalid_chars() {
        assert_eq!(sanitize_filename("Movie: The Sequel"), "Movie The Sequel");
        assert_eq!(sanitize_filename("File/Name"), "FileName");
        assert_eq!(sanitize_filename("Test<>:\"/\\|?*Name"), "TestName");
    }

    #[test]
    fn test_sanitize_windows_reserved() {
        assert_eq!(sanitize_filename("CON"), "output");
        assert_eq!(sanitize_filename("NUL"), "output");
        assert_eq!(sanitize_filename("COM1"), "output");
    }

    // ── clean_filename — séries ───────────────────────────────────────────

    #[test]
    fn test_clean_series_standard() {
        let r = clean_filename(
            "Show.S01E01.Episode.Title.1080p.WEB-DL.x264.mkv".to_string(),
            vec!["eng".to_string()],
            vec![],
        );
        assert_eq!(r.title, "Show");
        assert_eq!(r.season_episode, "S01E01");
        assert_eq!(r.resolution, "1080P");
        assert_eq!(r.source, "WEB-DL");
        assert!(r.suggested.contains("H265"));
    }

    #[test]
    fn test_clean_series_multi_episode() {
        let r = clean_filename(
            "My.Show.S02E03E04.1080p.BluRay.mkv".to_string(),
            vec!["fre".to_string()],
            vec![],
        );
        assert_eq!(r.season_episode, "S02E03-E04");
        assert_eq!(r.source, "BluRay");
    }

    // ── clean_filename — films ────────────────────────────────────────────

    #[test]
    fn test_clean_movie_standard() {
        let r = clean_filename(
            "Movie.Title.2022.1080p.BluRay.x264.mkv".to_string(),
            vec!["eng".to_string()],
            vec![],
        );
        assert_eq!(r.title, "Movie Title");
        assert_eq!(r.year, "2022");
        assert_eq!(r.resolution, "1080P");
        assert_eq!(r.source, "BluRay");
        assert!(r.suggested.contains("H265"));
        assert!(r.suggested.contains("(2022)"));
    }

    #[test]
    fn test_clean_movie_4k_hdr() {
        let r = clean_filename(
            "Dune.Part.Two.2024.2160p.UHD.BluRay.HDR10.x265.mkv".to_string(),
            vec!["eng".to_string()],
            vec!["fre".to_string()],
        );
        assert_eq!(r.title, "Dune Part Two");
        assert_eq!(r.year, "2024");
        assert_eq!(r.resolution, "2160P");
        assert_eq!(r.hdr, "HDR10");
        // Sous-titres FR avec audio EN → pas de VOSTFR
        assert_ne!(r.audio_tags, "VOSTFR");
    }

    // ── clean_filename — langues / audio ─────────────────────────────────

    #[test]
    fn test_audio_tag_vostfr_correct() {
        // VOSTFR : audio japonais + sous-titres français
        let r = clean_filename(
            "Anime.Show.S01E01.1080p.WEB-DL.mkv".to_string(),
            vec!["jpn".to_string()],
            vec!["fre".to_string()],
        );
        assert_eq!(r.audio_tags, "VOSTFR");
        assert!(r.suggested.contains("VOSTFR"));
    }

    #[test]
    fn test_audio_tag_multi() {
        // MULTI : plusieurs pistes audio
        let r = clean_filename(
            "Movie.2022.1080p.mkv".to_string(),
            vec!["fre".to_string(), "eng".to_string()],
            vec![],
        );
        assert_eq!(r.audio_tags, "MULTI");
    }

    #[test]
    fn test_audio_tag_vf() {
        let r = clean_filename(
            "Film.2021.1080p.WEB-DL.mkv".to_string(),
            vec!["fre".to_string()],
            vec![],
        );
        assert_eq!(r.audio_tags, "VF");
    }

    // ── clean_filename — cas particuliers ────────────────────────────────

    #[test]
    fn test_web_not_stripped_in_title() {
        // "WEB" seul ne doit pas supprimer "Web" dans un titre
        let r = clean_filename(
            "The.WebMaster.2021.1080p.WEB-DL.mkv".to_string(),
            vec!["eng".to_string()],
            vec![],
        );
        // La source doit être WEB-DL, pas WEB
        assert_eq!(r.source, "WEB-DL");
        // Le titre ne doit pas contenir "DL" ou être vide
        assert!(!r.title.is_empty());
    }

    #[test]
    fn test_release_group_stripped() {
        let r = clean_filename(
            "Movie.Title.2022.1080p.BluRay-YIFY.mkv".to_string(),
            vec!["eng".to_string()],
            vec![],
        );
        // Le groupe YIFY ne doit pas se retrouver dans le titre
        assert!(!r.title.contains("YIFY"));
        assert_eq!(r.title, "Movie Title");
    }

    #[test]
    fn test_suggested_sanitized() {
        // Les caractères interdits Windows ne doivent pas apparaître
        let r = clean_filename(
            "Movie: The Sequel.2022.1080p.mkv".to_string(),
            vec!["eng".to_string()],
            vec![],
        );
        assert!(!r.suggested.contains(':'));
    }

    // ── Régressions bugs regex ────────────────────────────────────────────

    #[test]
    fn test_trail_group_stuck_preserves_hyphenated_title() {
        let r = clean_filename(
            "The.Amazing.Spider-Man.2012.1080p.BluRay.x264.mkv".to_string(),
            vec!["eng".to_string()],
            vec![],
        );
        assert!(r.title.contains("Spider-Man"),
            "Spider-Man ne doit pas être supprimé du titre, reçu: {}", r.title);
    }

    #[test]
    fn test_tech_tags_end_preserved_in_title() {
        let r = clean_filename(
            "The.End.2024.1080p.BluRay.mkv".to_string(),
            vec!["eng".to_string()],
            vec![],
        );
        assert_eq!(r.title, "The End");
    }

}
