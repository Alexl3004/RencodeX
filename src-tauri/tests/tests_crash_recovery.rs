//! Tests — marqueur « encodage en cours » et récupération après crash.

#[cfg(test)]
mod crash_recovery {
    use rencodex::utils::{part_path, recover_from_marker, write_marker_at};
    use tempfile::tempdir;

    #[test]
    fn deletes_partial_file_and_consumes_marker() {
        let dir = tempdir().unwrap();
        let marker = dir.path().join("encoding_in_progress.json");
        let out = std::path::PathBuf::from(part_path(dir.path().join("film.mkv").to_str().unwrap()));
        std::fs::write(&out, b"partial").unwrap();

        write_marker_at(&marker, out.to_str().unwrap());
        let rec = recover_from_marker(&marker).expect("récupération attendue");

        assert!(rec.deleted);
        assert_eq!(rec.name, "film.mkv.part");
        assert!(!out.exists(), "le fichier partiel doit être supprimé");
        assert!(!marker.exists(), "le marqueur doit être consommé");
    }

    #[test]
    fn legacy_marker_on_final_output_never_deletes_it() {
        // Ancienne version : le marqueur visait la sortie finale, que FFmpeg a pu terminer après le crash.
        let dir = tempdir().unwrap();
        let marker = dir.path().join("m.json");
        let out = dir.path().join("film.mkv");
        std::fs::write(&out, b"complete").unwrap();
        write_marker_at(&marker, out.to_str().unwrap());

        assert!(recover_from_marker(&marker).is_none());
        assert!(out.exists(), "une sortie finale ne doit jamais être supprimée à la récupération");
        assert!(!marker.exists());
    }

    #[test]
    fn marker_without_leftover_file_is_cleared_silently() {
        let dir = tempdir().unwrap();
        let marker = dir.path().join("m.json");
        write_marker_at(&marker, dir.path().join("jamais_cree.mkv").to_str().unwrap());

        assert!(recover_from_marker(&marker).is_none());
        assert!(!marker.exists());
    }

    #[test]
    fn corrupted_marker_is_cleared_and_touches_nothing() {
        let dir = tempdir().unwrap();
        let marker = dir.path().join("m.json");
        let bystander = dir.path().join("intact.mkv");
        std::fs::write(&bystander, b"keep").unwrap();
        std::fs::write(&marker, b"{ pas du json").unwrap();

        assert!(recover_from_marker(&marker).is_none());
        assert!(!marker.exists());
        assert!(bystander.exists());
    }
}
