//! Tests — fonctions pures de `utils` : `normalize_resolution`, `is_windows_reserved`, `filename_of`, `format_size_fr`.
//!
//! Aucun global, aucun disque, aucun FFmpeg : sûr dans le binaire `isolated`.

use rencodex::utils::{filename_of, format_size_fr, is_windows_reserved, normalize_resolution};

#[test]
fn normalize_resolution_maps_aliases_to_canonical_form() {
    for alias in ["2160p", "4k", "4K", "UHD", "uhd"] {
        assert_eq!(normalize_resolution(alias), "2160P", "alias {alias}");
    }
    for alias in ["1080p", "FHD", "fhd"] {
        assert_eq!(normalize_resolution(alias), "1080P", "alias {alias}");
    }
    for alias in ["720p", "HD", "hd"] {
        assert_eq!(normalize_resolution(alias), "720P", "alias {alias}");
    }
    for alias in ["480p", "SD", "sd"] {
        assert_eq!(normalize_resolution(alias), "480P", "alias {alias}");
    }
}

#[test]
fn normalize_resolution_keeps_unknown_values_uppercased() {
    assert_eq!(normalize_resolution("576p"), "576P");
    assert_eq!(normalize_resolution("whatever"), "WHATEVER");
    assert_eq!(normalize_resolution(""), "");
}

#[test]
fn windows_reserved_names_are_detected_with_or_without_extension() {
    for name in ["CON", "con", "PRN", "aux", "NUL", "COM1", "com9", "LPT1", "Lpt9"] {
        assert!(is_windows_reserved(name), "{name} doit être réservé");
    }
    // L'extension est ignorée : « con.txt » reste réservé sous Windows.
    assert!(is_windows_reserved("con.txt"));
    assert!(is_windows_reserved("Com3.mkv"));
}

#[test]
fn windows_reserved_ignores_lookalike_names() {
    for name in ["CONSOLE", "COM0", "COM10", "LPT0", "my.con", "Film", ""] {
        assert!(!is_windows_reserved(name), "{name} ne doit pas être réservé");
    }
}

#[test]
fn filename_of_returns_the_last_path_component() {
    assert_eq!(filename_of("/videos/saison 1/episode.mkv"), "episode.mkv");
    assert_eq!(filename_of("episode.mkv"), "episode.mkv");
    // Pas de composant exploitable : on rend l'entrée telle quelle plutôt que de paniquer.
    assert_eq!(filename_of(""), "");
}

#[test]
fn format_size_fr_switches_from_mo_to_go_at_1024() {
    assert_eq!(format_size_fr(0.0), "0\u{a0}Mo");
    assert_eq!(format_size_fr(850.0), "850\u{a0}Mo");
    assert_eq!(format_size_fr(1024.0), "1,0\u{a0}Go");
    assert_eq!(format_size_fr(4300.8), "4,2\u{a0}Go");
}
