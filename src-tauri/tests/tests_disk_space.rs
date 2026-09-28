//! Tests — vérification de l'espace disque avant un lot d'encodage.

#[cfg(test)]
mod estimate {
    use rencodex::services::disk_space::{estimate_ratio, SessionSample};

    fn s(files: u32, gain_pct: f64) -> SessionSample {
        SessionSample { files, gain_pct }
    }

    #[test]
    fn no_history_gives_none() {
        assert!(estimate_ratio(&[]).is_none());
        // sessions vides / invalides ignorées
        assert!(estimate_ratio(&[s(0, 50.0), s(3, f64::NAN)]).is_none());
    }

    #[test]
    fn single_session_ratio_is_one_minus_gain() {
        let r = estimate_ratio(&[s(4, 60.0)]).unwrap();
        assert!((r.expected - 0.40).abs() < 1e-9);
        assert_eq!(r.sessions_used, 1);
        assert_eq!(r.files_used, 4);
    }

    #[test]
    fn mean_is_weighted_by_file_count() {
        // 1 fichier à 0.2 et 9 fichiers à 0.6 → (0.2 + 5.4) / 10 = 0.56
        let r = estimate_ratio(&[s(1, 80.0), s(9, 40.0)]).unwrap();
        assert!((r.expected - 0.56).abs() < 1e-9, "{}", r.expected);
    }

    #[test]
    fn pessimistic_is_never_below_expected_nor_above_one() {
        let r = estimate_ratio(&[s(5, 55.0), s(5, 50.0), s(5, 45.0)]).unwrap();
        assert!(r.pessimistic >= r.expected);
        assert!(r.pessimistic <= 1.0);
        // au moins +15 % sur l'espérance (ici 0.50 → 0.575)
        assert!(r.pessimistic >= r.expected * 1.15 - 1e-9);
    }

    #[test]
    fn pessimistic_follows_bad_recent_sessions() {
        // une session très peu compressée (gain 5 % → ratio 0.95) pèse lourd
        let r = estimate_ratio(&[s(10, 60.0), s(10, 5.0)]).unwrap();
        assert!((r.pessimistic - 0.95).abs() < 1e-9, "{}", r.pessimistic);
    }

    #[test]
    fn negative_gain_is_clamped_and_capped_at_one_for_pessimistic() {
        // gain -300 % → ratio brut 4.0, borné à 1.5 ; pessimiste plafonné à 1.0
        // mais jamais sous l'espérance.
        let r = estimate_ratio(&[s(2, -300.0)]).unwrap();
        assert!((r.expected - 1.5).abs() < 1e-9);
        assert!((r.pessimistic - 1.5).abs() < 1e-9);
    }

    #[test]
    fn absurd_gain_is_floored() {
        let r = estimate_ratio(&[s(1, 100.0)]).unwrap();
        assert!((r.expected - 0.05).abs() < 1e-9);
    }
}

#[cfg(test)]
mod volumes {
    use rencodex::services::disk_space::volume_key;

    #[test]
    fn drive_letters_are_case_insensitive() {
        assert_eq!(volume_key(r"C:\Videos\a.mkv"), "C:");
        assert_eq!(volume_key(r"c:\Videos\a.mkv"), "C:");
        assert_eq!(volume_key("d:/x/y.mkv"), "D:");
    }

    #[test]
    fn verbatim_paths_map_to_drive() {
        assert_eq!(volume_key(r"\\?\E:\out\a.mkv"), "E:");
    }

    #[test]
    fn unc_paths_map_to_server_share() {
        assert_eq!(volume_key(r"\\NAS\Media\out\a.mkv"), r"\\nas\media");
        assert_eq!(volume_key(r"\\?\UNC\NAS\Media\a.mkv"), r"\\nas\media");
    }

    #[test]
    fn other_paths_share_root_volume() {
        assert_eq!(volume_key("/mnt/data/a.mkv"), "/");
    }
}

#[cfg(test)]
mod same_settings {
    use rencodex::services::disk_space::{
        estimate_ratio, estimate_ratio_same_settings, FileSample, SessionSample,
        MIN_SAME_SETTINGS_FILES,
    };

    fn f(original_mb: f64, encoded_mb: f64) -> FileSample {
        FileSample { original_mb, encoded_mb }
    }

    #[test]
    fn too_few_files_gives_none() {
        let few: Vec<_> = (0..MIN_SAME_SETTINGS_FILES - 1).map(|_| f(1000.0, 400.0)).collect();
        assert!(estimate_ratio_same_settings(&few).is_none());
        assert!(estimate_ratio_same_settings(&[]).is_none());
    }

    #[test]
    fn invalid_files_are_ignored_before_counting() {
        let v = [f(1000.0, 400.0), f(0.0, 10.0), f(500.0, 0.0), f(f64::NAN, 1.0)];
        assert!(estimate_ratio_same_settings(&v).is_none());
    }

    #[test]
    fn mean_is_weighted_by_source_size() {
        // 4 Go → 1 Go (0.25) et 1 Go → 0.75 Go (0.75) ×2 : Σenc/Σsrc = 2.5/6
        let v = [f(4000.0, 1000.0), f(1000.0, 750.0), f(1000.0, 750.0)];
        let r = estimate_ratio_same_settings(&v).unwrap();
        assert!((r.expected - 2500.0 / 6000.0).abs() < 1e-9, "{}", r.expected);
        assert!(r.exact_settings);
        assert_eq!(r.sessions_used, 0);
        assert_eq!(r.files_used, 3);
    }

    #[test]
    fn pessimistic_bounds_hold() {
        let v = [f(1000.0, 400.0), f(1000.0, 450.0), f(1000.0, 500.0)];
        let r = estimate_ratio_same_settings(&v).unwrap();
        assert!(r.pessimistic >= r.expected * 1.15 - 1e-9);
        assert!(r.pessimistic <= 1.0);
    }

    #[test]
    fn session_estimate_is_flagged_as_mixed_settings() {
        let r = estimate_ratio(&[SessionSample { files: 4, gain_pct: 60.0 }]).unwrap();
        assert!(!r.exact_settings);
    }
}

#[cfg(test)]
mod report {
    use rencodex::services::disk_space::{
        build_report, DiskLevel, JobSize, RatioEstimate, SAFETY_MARGIN_BYTES,
    };

    const GIB: u64 = 1024 * 1024 * 1024;

    fn job(out: &str, gib: u64, copy: bool) -> JobSize {
        JobSize { output_path: out.to_string(), source_bytes: gib * GIB, video_copy: copy }
    }

    fn ratio() -> Option<RatioEstimate> {
        Some(RatioEstimate { expected: 0.5, pessimistic: 0.7, sessions_used: 5, files_used: 20, exact_settings: false })
    }

    #[test]
    fn ok_when_worst_case_fits_with_margin() {
        // 2 × 10 GiB → attendu 10, pessimiste 14. Libre 14 + marge → Ok
        let jobs = [job(r"C:\o\a.mkv", 10, false), job(r"C:\o\b.mkv", 10, false)];
        let free = 14 * GIB + SAFETY_MARGIN_BYTES;
        let rep = build_report(&jobs, ratio(), |_| Some(free), 0);
        assert_eq!(rep.level, DiskLevel::Ok);
        assert_eq!(rep.volumes.len(), 1);
        assert_eq!(rep.volumes[0].expected_bytes, 10 * GIB);
        assert_eq!(rep.volumes[0].worst_bytes, 14 * GIB);
    }

    #[test]
    fn tight_when_only_expected_fits() {
        let jobs = [job(r"C:\o\a.mkv", 20, false)];
        // attendu 10, pessimiste 14 ; libre = 12 + marge
        let rep = build_report(&jobs, ratio(), |_| Some(12 * GIB + SAFETY_MARGIN_BYTES), 0);
        assert_eq!(rep.level, DiskLevel::Tight);
    }

    #[test]
    fn insufficient_when_expected_does_not_fit() {
        let jobs = [job(r"C:\o\a.mkv", 20, false)];
        let rep = build_report(&jobs, ratio(), |_| Some(9 * GIB + SAFETY_MARGIN_BYTES), 0);
        assert_eq!(rep.level, DiskLevel::Insufficient);
    }

    #[test]
    fn margin_counts_against_free_space() {
        // libre = exactement l'attendu, sans la marge → Insufficient
        let jobs = [job(r"C:\o\a.mkv", 20, false)];
        let rep = build_report(&jobs, ratio(), |_| Some(10 * GIB), 0);
        assert_eq!(rep.level, DiskLevel::Insufficient);
    }

    #[test]
    fn copy_mode_uses_full_source_size() {
        let jobs = [job(r"C:\o\a.mkv", 10, true)];
        let rep = build_report(&jobs, ratio(), |_| Some(50 * GIB), 0);
        assert_eq!(rep.volumes[0].expected_bytes, 10 * GIB);
        assert_eq!(rep.volumes[0].worst_bytes, 10 * GIB);
    }

    #[test]
    fn unknown_free_space_is_unknown() {
        let jobs = [job(r"C:\o\a.mkv", 10, false)];
        let rep = build_report(&jobs, ratio(), |_| None, 0);
        assert_eq!(rep.level, DiskLevel::Unknown);
        assert_eq!(rep.volumes[0].free_bytes, None);
    }

    #[test]
    fn no_history_is_ok_if_uncompressed_size_fits() {
        let jobs = [job(r"C:\o\a.mkv", 10, false)];
        let rep = build_report(&jobs, None, |_| Some(10 * GIB + SAFETY_MARGIN_BYTES), 0);
        assert_eq!(rep.level, DiskLevel::Ok);
        assert!(rep.ratio.is_none());
    }

    #[test]
    fn no_history_never_blocks() {
        let jobs = [job(r"C:\o\a.mkv", 10, false)];
        let rep = build_report(&jobs, None, |_| Some(GIB), 0);
        assert_eq!(rep.level, DiskLevel::Unknown);
    }

    #[test]
    fn volumes_are_checked_independently_and_worst_wins() {
        let jobs = [
            job(r"C:\o\a.mkv", 20, false),
            job(r"D:\o\b.mkv", 20, false),
            job(r"d:\o\c.mkv", 20, false), // même volume que D:
        ];
        let rep = build_report(
            &jobs,
            ratio(),
            |p| if p.starts_with("C:") { Some(100 * GIB) } else { Some(5 * GIB) },
            0,
        );
        assert_eq!(rep.volumes.len(), 2);
        assert_eq!(rep.volumes[0].volume, "C:");
        assert_eq!(rep.volumes[0].level, DiskLevel::Ok);
        assert_eq!(rep.volumes[1].volume, "D:");
        assert_eq!(rep.volumes[1].jobs, 2);
        assert_eq!(rep.volumes[1].level, DiskLevel::Insufficient);
        assert_eq!(rep.level, DiskLevel::Insufficient);
    }

    #[test]
    fn empty_batch_is_ok_and_keeps_unreadable_count() {
        let rep = build_report(&[], ratio(), |_| Some(GIB), 3);
        assert_eq!(rep.level, DiskLevel::Ok);
        assert!(rep.volumes.is_empty());
        assert_eq!(rep.unreadable_inputs, 3);
    }
}

#[cfg(test)]
mod free_space {
    use rencodex::services::disk_space::free_space_for_output;
    use tempfile::tempdir;

    #[test]
    fn reads_free_space_of_existing_dir() {
        let dir = tempdir().unwrap();
        let out = dir.path().join("film.mkv");
        let free = free_space_for_output(out.to_str().unwrap()).expect("espace lisible");
        assert!(free > 0);
    }

    #[test]
    fn walks_up_to_existing_ancestor_when_output_dir_is_missing() {
        let dir = tempdir().unwrap();
        let out = dir.path().join("pas").join("encore").join("cree").join("film.mkv");
        assert!(free_space_for_output(out.to_str().unwrap()).is_some());
    }
}