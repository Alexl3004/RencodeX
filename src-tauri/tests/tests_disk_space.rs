//! Tests — vérification de l'espace disque avant un lot d'encodage.

#[cfg(test)]
mod estimate {
    use rencodex::services::disk_space::{estimate_ratio, SessionSample};

    fn s(files: u32, gain_pct: f64) -> SessionSample {
        SessionSample { files, gain_pct }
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
    fn unc_paths_map_to_server_share() {
        assert_eq!(volume_key(r"\\NAS\Media\out\a.mkv"), r"\\nas\media");
        assert_eq!(volume_key(r"\\?\UNC\NAS\Media\a.mkv"), r"\\nas\media");
    }

}

#[cfg(test)]
mod same_settings {
    use rencodex::services::disk_space::{
        estimate_ratio_same_settings, FileSample, 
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

}

#[cfg(test)]
mod time_estimate {
    use rencodex::services::disk_space::{
        estimate_time, TimeSample, MIN_SAME_SETTINGS_FILES,
    };

    fn t(duration_s: f64, encode_secs: f64) -> TimeSample {
        TimeSample { duration_s, encode_secs }
    }

    #[test]
    fn too_few_files_gives_none() {
        let few: Vec<_> = (0..MIN_SAME_SETTINGS_FILES - 1).map(|_| t(3600.0, 1800.0)).collect();
        assert!(estimate_time(&few, 7200.0, true, 2, 0).is_none());
        assert!(estimate_time(&[], 7200.0, true, 2, 0).is_none());
    }

    #[test]
    fn invalid_samples_are_ignored_before_counting() {
        let v = [t(3600.0, 1800.0), t(0.0, 10.0), t(100.0, 0.0), t(f64::NAN, 5.0)];
        assert!(estimate_time(&v, 3600.0, true, 1, 0).is_none());
    }

    #[test]
    fn expected_is_sum_of_times_over_sum_of_durations() {
        // 2 h en 1 h (0.5) + 1 h en 1 h (1.0) : Σ 7200 / Σ 10800... = 3 h de vidéo, 2 h d'encodage
        let v = [t(7200.0, 3600.0), t(3600.0, 3600.0), t(3600.0, 1800.0)];
        // Σ enc = 9000, Σ dur = 14400 → facteur 0.625 ; lot de 4 h = 14400 s → 9000 s
        let e = estimate_time(&v, 14400.0, true, 3, 0).unwrap();
        assert!((e.expected_secs - 9000.0).abs() < 1e-6, "{}", e.expected_secs);
        assert!(e.exact_settings);
        assert_eq!(e.files_used, 3);
        assert_eq!(e.jobs_counted, 3);
    }

}

#[cfg(test)]
mod batch_preview {
    use rencodex::services::disk_space::{size_totals, EstimateJob, RatioEstimate};

    const MB: f64 = 1_048_576.0;

    fn job(size_mb: f64, mode: &str) -> EstimateJob {
        EstimateJob { size_mb, video_mode: mode.to_string(), ..Default::default() }
    }

    fn ratio() -> RatioEstimate {
        RatioEstimate { expected: 0.5, pessimistic: 0.7, sessions_used: 0, files_used: 5, exact_settings: true, from_defaults: false }
    }

    #[test]
    fn scales_encoded_jobs_by_expected_and_pessimistic_ratio() {
        let (src, exp, worst) = size_totals(&[job(1000.0, "encode"), job(1000.0, "encode")], Some(&ratio()));
        assert_eq!(src, (2000.0 * MB) as u64);
        assert_eq!(exp, Some((1000.0 * MB) as u64));
        assert_eq!(worst, Some((1400.0 * MB) as u64));
    }

    #[test]
    fn copy_jobs_count_for_their_full_size() {
        let (_, exp, worst) = size_totals(&[job(1000.0, "encode"), job(500.0, "copy")], Some(&ratio()));
        assert_eq!(exp, Some((1000.0 * MB) as u64)); // 500 + 500
        assert_eq!(worst, Some((1200.0 * MB) as u64)); // 700 + 500
    }

    #[test]
    fn no_history_gives_unknown_for_encoded_jobs() {
        let (src, exp, worst) = size_totals(&[job(1000.0, "encode")], None);
        assert_eq!(src, (1000.0 * MB) as u64);
        assert_eq!(exp, None);
        assert_eq!(worst, None);
    }

}

#[cfg(test)]
mod report {
    use rencodex::services::disk_space::{
        build_report, default_ratio, DiskLevel, JobSize, RatioEstimate, SAFETY_MARGIN_BYTES,
    };

    const GIB: u64 = 1024 * 1024 * 1024;

    fn job(out: &str, gib: u64, copy: bool) -> JobSize {
        JobSize { output_path: out.to_string(), source_bytes: gib * GIB, video_copy: copy }
    }

    fn ratio() -> Option<RatioEstimate> {
        Some(RatioEstimate { expected: 0.5, pessimistic: 0.7, sessions_used: 5, files_used: 20, exact_settings: false, from_defaults: false })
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
    fn unknown_free_space_is_unknown() {
        let jobs = [job(r"C:\o\a.mkv", 10, false)];
        let rep = build_report(&jobs, ratio(), |_| None, 0);
        assert_eq!(rep.level, DiskLevel::Unknown);
        assert_eq!(rep.volumes[0].free_bytes, None);
    }

    #[test]
    fn no_history_never_blocks() {
        let jobs = [job(r"C:\o\a.mkv", 10, false)];
        let rep = build_report(&jobs, None, |_| Some(GIB), 0);
        assert_eq!(rep.level, DiskLevel::Unknown);
    }

    #[test]
    fn default_ratio_never_changes_the_disk_verdict() {
        // Même cas que `no_history_never_blocks` : une valeur par défaut n'est qu'un affichage.
        let jobs = [job(r"C:\o\a.mkv", 10, false)];
        let rep = build_report(&jobs, Some(default_ratio("hevc", 24)), |_| Some(GIB), 0);
        assert_eq!(rep.level, DiskLevel::Unknown);
        assert_eq!(rep.volumes[0].expected_bytes, 10 * GIB); // 1.0, pas le ratio par défaut
        assert!(rep.ratio.is_some_and(|r| r.from_defaults));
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

}

#[cfg(test)]
mod default_estimate {
    use rencodex::services::disk_space::{default_ratio, size_totals, EstimateJob};

    #[test]
    fn is_flagged_as_default_with_no_history_behind_it() {
        let r = default_ratio("hevc", 24);
        assert!(r.from_defaults);
        assert!(!r.exact_settings);
        assert_eq!((r.sessions_used, r.files_used), (0, 0));
    }

    #[test]
    fn reference_point_is_40_percent_for_hevc_cq24() {
        assert!((default_ratio("hevc", 24).expected - 0.40).abs() < 1e-9);
    }

    #[test]
    fn higher_crf_gives_a_smaller_file() {
        let sizes: Vec<f64> = [18u32, 21, 24, 27, 30, 35].iter().map(|c| default_ratio("hevc", *c).expected).collect();
        assert!(sizes.windows(2).all(|w| w[0] > w[1]), "{sizes:?}");
        // ×½ tous les 6 points (hors bornes)
        assert!((default_ratio("hevc", 30).expected - 0.20).abs() < 1e-9);
    }

    #[test]
    fn h264_is_bigger_than_hevc_at_the_same_crf() {
        let (h, a) = (default_ratio("hevc", 24).expected, default_ratio("h264", 24).expected);
        assert!((a / h - 1.3).abs() < 1e-9);
    }

    #[test]
    fn unknown_or_empty_codec_is_hevc_like_the_history() {
        assert_eq!(default_ratio("", 24), default_ratio("hevc", 24));
        assert_eq!(default_ratio("av1", 24), default_ratio("hevc", 24));
    }

    #[test]
    fn absent_crf_uses_the_reference_point() {
        assert_eq!(default_ratio("hevc", 0), default_ratio("hevc", 24));
    }

    #[test]
    fn values_stay_bounded_and_pessimistic_never_below_expected() {
        for codec in ["hevc", "h264"] {
            for crf in [0u32, 1, 10, 18, 24, 35, 51, 255, u32::MAX] {
                let r = default_ratio(codec, crf);
                assert!(r.expected >= 0.08 && r.expected <= 0.90, "{codec} {crf} {}", r.expected);
                assert!(r.pessimistic >= r.expected && r.pessimistic <= 1.0, "{codec} {crf}");
                assert!(r.expected.is_finite() && r.pessimistic.is_finite());
            }
        }
    }

    #[test]
    fn feeds_the_batch_size_preview() {
        let job = EstimateJob { size_mb: 1000.0, video_mode: "encode".into(), crf: 24, ..Default::default() };
        let r = default_ratio("hevc", 24);
        let (_, exp, worst) = size_totals(&[job], Some(&r));
        assert_eq!(exp, Some((1000.0 * 1_048_576.0 * 0.40_f64).ceil() as u64));
        assert!(worst.unwrap() > exp.unwrap());
    }
}

#[cfg(test)]
mod free_space {
    use rencodex::services::disk_space::free_space_for_output;
    use tempfile::tempdir;

    #[test]
    fn walks_up_to_existing_ancestor_when_output_dir_is_missing() {
        let dir = tempdir().unwrap();
        let out = dir.path().join("pas").join("encore").join("cree").join("film.mkv");
        assert!(free_space_for_output(out.to_str().unwrap()).is_some());
    }
}
#[cfg(test)]
mod live_remaining {
    use rencodex::services::disk_space::{remaining_source_bytes, DiskCheckJob};

    #[test]
    fn only_the_unwritten_part_counts() {
        assert_eq!(remaining_source_bytes(1000, 0.0), 1000);
        assert_eq!(remaining_source_bytes(1000, 0.25), 750);
        assert_eq!(remaining_source_bytes(1000, 1.0), 0);
    }

    #[test]
    fn out_of_range_or_invalid_fraction_is_clamped() {
        assert_eq!(remaining_source_bytes(1000, -0.5), 1000);
        assert_eq!(remaining_source_bytes(1000, 1.7), 0);
        assert_eq!(remaining_source_bytes(1000, f64::NAN), 1000);
    }

    #[test]
    fn written_fraction_defaults_to_zero_for_the_pre_batch_check() {
        let j: DiskCheckJob = serde_json::from_value(serde_json::json!({
            "input_path": r"D:\in\a.mkv", "output_path": r"D:\out\a.mkv"
        })).unwrap();
        assert_eq!(j.written_fraction, 0.0);
    }
}
