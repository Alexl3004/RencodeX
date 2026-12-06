//! Tests de la vérification (contrat partagé `shared/encode_job_contract.json`).

use super::*;

/// La fixture partagée du contrat : 1 vidéo, 2 audio (jpn, fre), 2 sous-titres internes
/// (fre, eng) + 2 externes = 4 sous-titres. Durée source 7200.5 s, tolérance 5 s / 0.5 %.
fn job() -> EncodeJob {
    serde_json::from_str(include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../shared/encode_job_contract.json"
    )))
    .expect("fixture EncodeJob")
}

fn track(lang: &str, title: &str, default: bool) -> TrackProbe {
    TrackProbe { language: lang.into(), title: title.into(), default, forced: false, bit_rate: None, ..Default::default() }
}

/// Le fichier PARFAIT que produit la fixture : HEVC Main 10 4K HDR10, audio jpn (2.0) puis
/// fre (5.1, par défaut) aux titres normalisés, sous-titres fre (par défaut), eng, puis les
/// externes eng et ger, aucun chapitre, titre « Film (2020) ».
fn good() -> ProbeData {
    ProbeData {
        duration_secs: Some(7200.5),
        video: 1,
        audio: 2,
        subtitle: 4,
        stderr: String::new(),
        video_stream: Some(VideoProbe {
            codec_name: "hevc".into(),
            profile: "Main 10".into(),
            pix_fmt: "yuv420p10le".into(),
            width: 3840,
            height: 2160,
            fps: Some(24000.0 / 1001.0),
            color_primaries: "bt2020".into(),
            color_transfer: "smpte2084".into(),
            color_space: "bt2020nc".into(),
            bit_rate: Some(22_000_000),
            has_dovi: false,
            ..Default::default()
        }),
        audio_streams: vec![track("jpn", "Japonais 2.0", false), track("fre", "Français 5.1", true)],
        subtitle_streams: vec![
            track("fre", "Forced", true),
            track("eng", "", false),
            track("eng", "English", false),
            track("ger", "", false),
        ],
        chapters: 0,
        format_title: Some("Film (2020)".into()),
        format_bit_rate: Some(22_400_000),
    }
}

/// `good()` après modification d'un seul flux vidéo.
fn with_video(f: impl FnOnce(&mut VideoProbe)) -> ProbeData {
    let mut p = good();
    f(p.video_stream.as_mut().unwrap());
    p
}

fn report_of(j: &EncodeJob, p: ProbeData, id: &str) -> VerifyCheck {
    evaluate(j, Ok(p)).checks.into_iter().find(|c| c.id == id).unwrap_or_else(|| panic!("critère {id} absent"))
}

fn status_of(r: &VerifyReport, id: &str) -> VerifyStatus {
    r.checks.iter().find(|c| c.id == id).unwrap_or_else(|| panic!("critère {id}")).status
}

#[test]
fn overrides_off_removes_check_and_recomputes_status() {
    let mut r = VerifyReport {
        status: VerifyStatus::Failed,
        checks: vec![
            check("duration", VerifyStatus::Failed, "a".into(), "b".into(), "x".into()),
            check("probe", VerifyStatus::Ok, "".into(), "".into(), "ok".into()),
        ],
    };
    let o = std::collections::HashMap::from([("duration".to_string(), "off".to_string())]);
    apply_overrides(&mut r, &o);
    assert_eq!(r.checks.len(), 1);
    assert_eq!(r.status, VerifyStatus::Ok);
}

#[test]
fn overrides_cap_and_raise_severity_but_never_touch_ok_checks() {
    let mk = || VerifyReport {
        status: VerifyStatus::Failed,
        checks: vec![
            check("duration", VerifyStatus::Failed, "".into(), "".into(), "".into()),
            check("video_bitrate", VerifyStatus::Warning, "".into(), "".into(), "".into()),
            check("chapters", VerifyStatus::Ok, "".into(), "".into(), "".into()),
        ],
    };
    let mut r = mk();
    let o = std::collections::HashMap::from([
        ("duration".to_string(), "warning".to_string()),
        ("video_bitrate".to_string(), "failed".to_string()),
        ("chapters".to_string(), "failed".to_string()),
    ]);
    apply_overrides(&mut r, &o);
    let st = |id: &str| r.checks.iter().find(|c| c.id == id).unwrap().status;
    assert_eq!(st("duration"), VerifyStatus::Warning);
    assert_eq!(st("video_bitrate"), VerifyStatus::Failed);
    assert_eq!(st("chapters"), VerifyStatus::Ok);
    assert_eq!(r.status, VerifyStatus::Failed);

    // Plus aucun échec une fois la durée ramenée et le débit ignoré : avertissement seulement.
    let mut r2 = mk();
    let o2 = std::collections::HashMap::from([
        ("duration".to_string(), "warning".to_string()),
        ("video_bitrate".to_string(), "off".to_string()),
    ]);
    apply_overrides(&mut r2, &o2);
    assert_eq!(r2.status, VerifyStatus::Warning);
}

#[test]
fn overrides_ignore_unknown_values_and_ids() {
    let mut r = VerifyReport {
        status: VerifyStatus::Failed,
        checks: vec![check("duration", VerifyStatus::Failed, "".into(), "".into(), "".into())],
    };
    let o = std::collections::HashMap::from([
        ("duration".to_string(), "banana".to_string()),
        ("nope".to_string(), "off".to_string()),
    ]);
    apply_overrides(&mut r, &o);
    assert_eq!(r.status, VerifyStatus::Failed);
    assert_eq!(r.checks.len(), 1);
}

#[test]
fn expected_tracks_from_fixture() {
    assert_eq!(expected_tracks(&job()), ExpectedTracks { video: 1, audio: 2, subtitle: 4 });
}

#[test]
fn expected_tracks_filters_unselected_languages() {
    let mut j = job();
    j.audio_langs = vec!["fre".into()];
    j.sub_langs = vec![];
    j.external_subs.clear();
    assert_eq!(expected_tracks(&j), ExpectedTracks { video: 1, audio: 1, subtitle: 0 });
}

#[test]
fn expected_tracks_audio_falls_back_to_all_when_none_match() {
    // Même repli que build_ffmpeg_args (`-map 0:a`) : aucune langue ne correspond → tout est gardé.
    let mut j = job();
    j.audio_langs = vec!["ita".into()];
    assert_eq!(expected_tracks(&j).audio, 2);
}

#[test]
fn expected_tracks_respects_manual_audio_choice() {
    // Pistes décochées à la main : seules les pistes cochées sont attendues,
    // et décocher tout donne 0 audio (pas de repli « toutes les pistes »).
    let mut j = job();
    let audio_idx: Vec<u32> =
        j.streams.iter().filter(|s| s.codec_type == "audio").map(|s| s.index).collect();
    for (n, idx) in audio_idx.iter().enumerate() {
        let e = j.track_edits.entry(idx.to_string()).or_default();
        e.included = Some(n == 0);
    }
    assert_eq!(expected_tracks(&j).audio, 1);
    for idx in &audio_idx {
        j.track_edits.entry(idx.to_string()).or_default().included = Some(false);
    }
    assert_eq!(expected_tracks(&j).audio, 0);
}

#[test]
fn expected_tracks_subtitles_have_no_fallback() {
    let mut j = job();
    j.sub_langs = vec!["ita".into()];
    assert_eq!(expected_tracks(&j).subtitle, 2); // seulement les 2 externes
}

#[test]
fn expected_tracks_uses_overrides() {
    let mut j = job();
    j.audio_langs = vec!["eng".into()];
    j.audio_overrides.insert("1".into(), "eng".into());
    assert_eq!(expected_tracks(&j).audio, 1);
}

#[test]
fn expected_tracks_video_is_single_stream() {
    let mut j = job();
    let mut extra = j.streams[0].clone();
    extra.index = 9;
    j.streams.push(extra);
    assert_eq!(expected_tracks(&j).video, 1);
    j.streams.retain(|s| s.codec_type != "video");
    assert_eq!(expected_tracks(&j).video, 0);
}

#[test]
fn perfect_file_is_ok() {
    let r = evaluate(&job(), Ok(good()));
    let bad: Vec<_> = r.checks.iter().filter(|c| c.status != VerifyStatus::Ok).collect();
    assert!(bad.is_empty(), "critères non OK sur le fichier parfait : {bad:#?}");
    assert_eq!(r.status, VerifyStatus::Ok);
    let ids: Vec<&str> = r.checks.iter().map(|c| c.id.as_str()).collect();
    assert_eq!(
        ids,
        [
            "probe", "duration", "video_tracks", "audio_tracks", "subtitle_tracks", "video_codec",
            "video_pixfmt", "video_resolution", "video_fps", "hdr", "video_bitrate", "audio_languages",
            "sub_languages", "audio_default", "sub_default", "track_titles", "title", "chapters",
        ]
    );
}

#[test]
fn duration_within_tolerance_uses_the_widest_of_secs_and_pct() {
    let mut j = job(); // 5 s ou 0.5 % de 7200.5 = 36.0 s → tolérance effective 36.0 s
    let mut p = good();
    p.duration_secs = Some(7200.5 - 30.0);
    assert_eq!(status_of(&evaluate(&j, Ok(p.clone())), "duration"), VerifyStatus::Ok);
    p.duration_secs = Some(7200.5 - 40.0);
    assert_eq!(status_of(&evaluate(&j, Ok(p.clone())), "duration"), VerifyStatus::Failed);
    // pct à 0 → seule la tolérance en secondes compte
    j.verify_duration_tol_pct = 0.0;
    p.duration_secs = Some(7200.5 + 4.0);
    assert_eq!(status_of(&evaluate(&j, Ok(p.clone())), "duration"), VerifyStatus::Ok);
    p.duration_secs = Some(7200.5 + 6.0);
    assert_eq!(status_of(&evaluate(&j, Ok(p)), "duration"), VerifyStatus::Failed);
}

#[test]
fn truncated_output_fails_overall() {
    let mut p = good();
    p.duration_secs = Some(3000.0);
    let r = evaluate(&job(), Ok(p));
    assert_eq!(r.status, VerifyStatus::Failed);
    assert!(r.checks.iter().find(|c| c.id == "duration").unwrap().message.contains("plus court"));
}

#[test]
fn missing_duration_fails_and_unknown_source_duration_warns() {
    let mut p = good();
    p.duration_secs = None;
    assert_eq!(status_of(&evaluate(&job(), Ok(p)), "duration"), VerifyStatus::Failed);
    let mut j = job();
    j.duration_secs = 0.0;
    assert_eq!(status_of(&evaluate(&j, Ok(good())), "duration"), VerifyStatus::Warning);
}

#[test]
fn missing_track_fails_extra_track_warns() {
    let mut p = good();
    p.audio = 1;
    let r = evaluate(&job(), Ok(p));
    assert_eq!(status_of(&r, "audio_tracks"), VerifyStatus::Failed);
    assert_eq!(r.status, VerifyStatus::Failed);

    let mut p = good();
    p.subtitle = 5;
    let r = evaluate(&job(), Ok(p));
    assert_eq!(status_of(&r, "subtitle_tracks"), VerifyStatus::Warning);
    assert_eq!(r.status, VerifyStatus::Warning);
}

#[test]
fn probe_error_fails_with_single_check() {
    let r = evaluate(&job(), Err("moov atom not found".into()));
    assert_eq!(r.status, VerifyStatus::Failed);
    assert_eq!(r.checks.len(), 1);
    assert_eq!(r.checks[0].id, "probe");
    assert!(r.checks[0].message.contains("moov atom"));
}

#[test]
fn probe_stderr_on_success_is_a_warning() {
    let mut p = good();
    p.stderr = "[matroska] Cues missing\nsecond line".into();
    let r = evaluate(&job(), Ok(p));
    assert_eq!(status_of(&r, "probe"), VerifyStatus::Warning);
    assert_eq!(r.status, VerifyStatus::Warning);
    assert!(!r.checks[0].message.contains("second line"));
}

#[test]
fn insane_tolerances_fall_back_to_defaults() {
    let mut j = job();
    j.verify_duration_tol_secs = f64::NAN;
    j.verify_duration_tol_pct = -3.0;
    let mut p = good();
    p.duration_secs = Some(7200.5 + 1.0);
    assert_eq!(status_of(&evaluate(&j, Ok(p)), "duration"), VerifyStatus::Ok);
}

#[test]
fn parse_probe_counts_streams_and_skips_attached_pics() {
    let json = br#"{
      "streams": [
        {"codec_type":"video","disposition":{"attached_pic":0}},
        {"codec_type":"video","disposition":{"attached_pic":1}},
        {"codec_type":"audio"},{"codec_type":"audio"},
        {"codec_type":"subtitle"},
        {"codec_type":"attachment"}
      ],
      "format": {"duration":"7200.480000"}
    }"#;
    let p = parse_probe(json, String::new()).unwrap();
    assert_eq!((p.video, p.audio, p.subtitle), (1, 2, 1));
    assert!((p.duration_secs.unwrap() - 7200.48).abs() < 1e-9);
}

#[test]
fn parse_probe_rejects_garbage_and_empty_streams() {
    assert!(parse_probe(b"not json", String::new()).is_err());
    assert!(parse_probe(br#"{"streams":[],"format":{}}"#, String::new()).is_err());
    assert!(parse_probe(br#"{"format":{}}"#, String::new()).is_err());
}

#[test]
fn missing_output_file_is_reported() {
    let e = probe_file(Path::new("ffprobe"), Path::new("/definitely/not/here.mkv")).unwrap_err();
    assert!(e.contains("introuvable"));
}

#[test]
fn report_roundtrips_through_json_with_lowercase_status() {
    let r = evaluate(&job(), Ok(good()));
    let s = serde_json::to_string(&r).unwrap();
    assert!(s.contains(r#""status":"ok""#));
    assert_eq!(serde_json::from_str::<VerifyReport>(&s).unwrap(), r);
}

// ── Vidéo : codec, profil, espace pixel, résolution, fps ────────────────

#[test]
fn encode_mode_requires_hevc_main10() {
    let j = job();
    assert_eq!(report_of(&j, good(), "video_codec").status, VerifyStatus::Ok);

    // repli silencieux : le fichier est resté en H.264 (ou copié d'une source H.264)
    let c = report_of(&j, with_video(|v| { v.codec_name = "h264".into(); v.profile = "High".into(); }), "video_codec");
    assert_eq!(c.status, VerifyStatus::Failed);
    assert!(c.message.contains("repli") || c.message.contains("copie"));

    // HEVC mais 8 bits
    let c = report_of(&j, with_video(|v| v.profile = "Main".into()), "video_codec");
    assert_eq!(c.status, VerifyStatus::Failed);
    assert!(c.message.contains("Main 10"));

    // profil illisible : avertissement, pas un échec
    assert_eq!(report_of(&j, with_video(|v| v.profile.clear()), "video_codec").status, VerifyStatus::Warning);
    // « Main10 » sans espace (autres builds ffprobe)
    assert_eq!(report_of(&j, with_video(|v| v.profile = "Main10".into()), "video_codec").status, VerifyStatus::Ok);
}

// ── H.264 (`h264_nvenc`) ────────────────────────────────────────────────

/// La fixture, mais en encodage H.264.
fn h264_job() -> EncodeJob {
    let mut j = job();
    j.video_codec = "h264".into();
    j
}

/// `good()` tel que `h264_nvenc` le produit : H.264 High, 4:2:0 8 bits.
fn with_h264(f: impl FnOnce(&mut VideoProbe)) -> ProbeData {
    with_video(|v| {
        v.codec_name = "h264".into();
        v.profile = "High".into();
        v.pix_fmt = "yuv420p".into();
        f(v);
    })
}

#[test]
fn encode_mode_h264_requires_h264_high() {
    let j = h264_job();
    // cas nominal
    let c = report_of(&j, with_h264(|_| {}), "video_codec");
    assert_eq!(c.status, VerifyStatus::Ok);
    assert_eq!((c.expected.as_str(), c.actual.as_str()), ("h264 · High", "h264 · High"));
    // « high » en minuscules (autres builds ffprobe)
    assert_eq!(report_of(&j, with_h264(|v| v.profile = "high".into()), "video_codec").status, VerifyStatus::Ok);

    // le fichier est resté en HEVC : repli silencieux
    let c = report_of(&j, good(), "video_codec");
    assert_eq!(c.status, VerifyStatus::Failed);
    assert!(c.message.contains("H.264") && c.message.contains("repli"));

    // autres profils H.264 : échec (« High 10 » = 10 bits, impossible avec NVENC)
    for p in ["Main", "Baseline", "Constrained Baseline", "High 10"] {
        let c = report_of(&j, with_h264(|v| v.profile = p.into()), "video_codec");
        assert_eq!(c.status, VerifyStatus::Failed, "profil {p}");
        assert!(c.message.contains("High"), "{}", c.message);
    }
    // profil illisible : avertissement, pas un échec
    assert_eq!(report_of(&j, with_h264(|v| v.profile.clear()), "video_codec").status, VerifyStatus::Warning);
}

#[test]
fn encode_mode_hevc_is_unchanged_by_the_h264_branch() {
    // `video_codec` vide ou inconnu : comportement historique (HEVC Main 10).
    for codec in ["hevc", "", "av1"] {
        let mut j = job();
        j.video_codec = codec.into();
        assert_eq!(report_of(&j, good(), "video_codec").status, VerifyStatus::Ok, "codec {codec:?}");
        assert_eq!(report_of(&j, with_h264(|_| {}), "video_codec").status, VerifyStatus::Failed, "codec {codec:?}");
    }
}

#[test]
fn pixel_format_must_be_8_bit_420_when_encoding_h264() {
    let j = h264_job();
    let c = report_of(&j, with_h264(|_| {}), "video_pixfmt");
    assert_eq!(c.status, VerifyStatus::Ok);
    assert_eq!(c.expected, "yuv420p");
    // sortie 10 bits (p010le non appliqué) ou 4:4:4 : échec
    let c = report_of(&j, with_h264(|v| v.pix_fmt = "yuv420p10le".into()), "video_pixfmt");
    assert_eq!(c.status, VerifyStatus::Failed);
    assert!(c.message.contains("yuv420p"));
    assert_eq!(report_of(&j, with_h264(|v| v.pix_fmt = "yuv444p".into()), "video_pixfmt").status, VerifyStatus::Failed);
    assert_eq!(report_of(&j, with_h264(|v| v.pix_fmt.clear()), "video_pixfmt").status, VerifyStatus::Warning);
}

#[test]
fn perfect_h264_file_has_the_same_checks_as_hevc_and_all_ok() {
    let r = evaluate(&h264_job(), Ok(with_h264(|_| {})));
    let bad: Vec<_> = r.checks.iter().filter(|c| c.status != VerifyStatus::Ok).collect();
    assert!(bad.is_empty(), "critères non OK sur le fichier H.264 parfait : {bad:#?}");
    let ids = |r: &VerifyReport| r.checks.iter().map(|c| c.id.clone()).collect::<Vec<_>>();
    assert_eq!(ids(&r), ids(&evaluate(&job(), Ok(good()))));
}

#[test]
fn dolby_vision_is_not_applicable_when_encoding_h264() {
    // Source DV + preserve_dv, mais sortie H.264 : ni critère, ni échec, même sans RPU.
    let mut dv = h264_job();
    dv.hdr_tag = "DV HDR10".into();
    assert!(dv.preserve_dv);
    let r = evaluate(&dv, Ok(with_h264(|v| v.has_dovi = false)));
    assert!(!r.checks.iter().any(|c| c.id == "dolby_vision"));
    assert_eq!(r.status, VerifyStatus::Ok);
    // en HEVC, le même fichier sans RPU reste un avertissement (inchangé)
    dv.video_codec = "hevc".into();
    assert_eq!(report_of(&dv, good(), "dolby_vision").status, VerifyStatus::Warning);
    // en copie, `video_codec` est ignoré : le RPU de la source reste contrôlé
    dv.video_mode = "copy".into();
    dv.video_codec = "h264".into();
    assert_eq!(report_of(&dv, good(), "dolby_vision").status, VerifyStatus::Warning);
}

#[test]
fn copy_mode_requires_the_source_codec() {
    let mut j = job();
    j.video_mode = "copy".into(); // source hevc
    assert_eq!(report_of(&j, good(), "video_codec").status, VerifyStatus::Ok);
    let c = report_of(&j, with_video(|v| v.codec_name = "h264".into()), "video_codec");
    assert_eq!(c.status, VerifyStatus::Failed);
    // pas de contrôle d'espace pixel ni de débit en copie
    let r = evaluate(&j, Ok(good()));
    assert!(!r.checks.iter().any(|c| c.id == "video_pixfmt" || c.id == "video_bitrate"));
}

#[test]
fn pixel_format_must_be_10_bit_420_when_encoding() {
    let j = job();
    assert_eq!(report_of(&j, good(), "video_pixfmt").status, VerifyStatus::Ok);
    assert_eq!(report_of(&j, with_video(|v| v.pix_fmt = "yuv420p".into()), "video_pixfmt").status, VerifyStatus::Failed);
    assert_eq!(report_of(&j, with_video(|v| v.pix_fmt = "yuv444p10le".into()), "video_pixfmt").status, VerifyStatus::Failed);
    assert_eq!(report_of(&j, with_video(|v| v.pix_fmt.clear()), "video_pixfmt").status, VerifyStatus::Warning);
}

#[test]
fn resolution_must_match_the_source() {
    let j = job();
    assert_eq!(report_of(&j, good(), "video_resolution").status, VerifyStatus::Ok);
    let c = report_of(&j, with_video(|v| { v.width = 1920; v.height = 1080; }), "video_resolution");
    assert_eq!(c.status, VerifyStatus::Failed);
    assert_eq!((c.expected.as_str(), c.actual.as_str()), ("3840×2160", "1920×1080"));

    let mut unknown = job();
    unknown.streams[0].width = None;
    assert_eq!(report_of(&unknown, good(), "video_resolution").status, VerifyStatus::Warning);
}

#[test]
fn frame_rate_must_match_the_source_within_one_percent() {
    let j = job(); // 23.976
    assert_eq!(report_of(&j, good(), "video_fps").status, VerifyStatus::Ok);
    assert_eq!(report_of(&j, with_video(|v| v.fps = Some(24.0)), "video_fps").status, VerifyStatus::Ok);
    assert_eq!(report_of(&j, with_video(|v| v.fps = Some(25.0)), "video_fps").status, VerifyStatus::Failed);
    assert_eq!(report_of(&j, with_video(|v| v.fps = Some(47.952)), "video_fps").status, VerifyStatus::Failed);
    assert_eq!(report_of(&j, with_video(|v| v.fps = None), "video_fps").status, VerifyStatus::Warning);
    let mut unknown = job();
    unknown.fps = 0.0;
    assert_eq!(report_of(&unknown, good(), "video_fps").status, VerifyStatus::Warning);
}

// ── HDR / Dolby Vision ──────────────────────────────────────────────────

#[test]
fn hdr_metadata_must_be_preserved_when_the_source_is_hdr() {
    let j = job();
    assert_eq!(report_of(&j, good(), "hdr").status, VerifyStatus::Ok);
    // transfert PQ perdu (cas classique de régression)
    let c = report_of(&j, with_video(|v| v.color_transfer.clear()), "hdr");
    assert_eq!(c.status, VerifyStatus::Failed);
    assert!(c.message.contains("color_transfer"));
    assert!(c.message.contains("absent"));
    // primaires ou espace modifiés
    assert_eq!(report_of(&j, with_video(|v| v.color_primaries = "bt709".into()), "hdr").status, VerifyStatus::Failed);
    assert_eq!(report_of(&j, with_video(|v| v.color_space = "bt709".into()), "hdr").status, VerifyStatus::Failed);
    // la casse ne compte pas
    assert_eq!(report_of(&j, with_video(|v| v.color_transfer = "SMPTE2084".into()), "hdr").status, VerifyStatus::Ok);
}

#[test]
fn hdr_check_is_skipped_for_an_sdr_source() {
    let mut j = job();
    j.hdr_tag.clear();
    j.color_primaries = "bt709".into();
    j.color_transfer = "bt709".into();
    j.color_space = "bt709".into();
    assert!(!evaluate(&j, Ok(good())).checks.iter().any(|c| c.id == "hdr"));
    // source sans aucune métadonnée de couleur : rien à comparer non plus
    j.color_primaries.clear();
    j.color_transfer.clear();
    j.color_space.clear();
    assert!(!evaluate(&j, Ok(good())).checks.iter().any(|c| c.id == "hdr"));
}

#[test]
fn hlg_source_is_hdr_even_without_a_tag() {
    let mut j = job();
    j.hdr_tag.clear();
    j.color_primaries = "bt2020".into();
    j.color_transfer = "arib-std-b67".into();
    let mut p = good();
    p.video_stream.as_mut().unwrap().color_transfer = "arib-std-b67".into();
    assert_eq!(report_of(&j, p, "hdr").status, VerifyStatus::Ok);
    assert_eq!(report_of(&j, good(), "hdr").status, VerifyStatus::Failed);
}

#[test]
fn dolby_vision_rpu_is_checked_only_when_preserve_dv_and_a_dv_source() {
    let j = job(); // HDR10 + preserve_dv : pas une source DV
    assert!(!evaluate(&j, Ok(good())).checks.iter().any(|c| c.id == "dolby_vision"));

    let mut dv = job();
    dv.hdr_tag = "DV HDR10".into();
    assert_eq!(report_of(&dv, with_video(|v| v.has_dovi = true), "dolby_vision").status, VerifyStatus::Ok);
    assert_eq!(report_of(&dv, good(), "dolby_vision").status, VerifyStatus::Warning);
    dv.preserve_dv = false;
    assert!(!evaluate(&dv, Ok(good())).checks.iter().any(|c| c.id == "dolby_vision"));
}

// ── Débit vidéo ─────────────────────────────────────────────────────────

#[test]
fn bitrate_is_flagged_when_far_from_what_the_crf_implies() {
    let j = job(); // CRF 19, 3840×2160 @ 23.976 → ≈ 19.9 Mb/s attendus, plage ≈ 2.5 – 120 Mb/s
    assert_eq!(report_of(&j, good(), "video_bitrate").status, VerifyStatus::Ok);
    let low = report_of(&j, with_video(|v| v.bit_rate = Some(800_000)), "video_bitrate");
    assert_eq!(low.status, VerifyStatus::Warning);
    assert!(low.message.contains("très bas"));
    let high = report_of(&j, with_video(|v| v.bit_rate = Some(200_000_000)), "video_bitrate");
    assert_eq!(high.status, VerifyStatus::Warning);
    assert!(high.message.contains("très haut"));
}

#[test]
fn bitrate_expectation_scales_with_crf_and_resolution() {
    let mut j = job();
    let p = with_video(|v| v.bit_rate = Some(3_000_000));
    assert_eq!(report_of(&j, p.clone(), "video_bitrate").status, VerifyStatus::Ok);
    j.crf = 35; // plage attendue décalée vers le bas (≈ 0.3 – 15 Mb/s) : 3 Mb/s reste cohérent
    assert_eq!(report_of(&j, p, "video_bitrate").status, VerifyStatus::Ok);
    j.crf = 19;
    let p = with_video(|v| { v.width = 1280; v.height = 720; v.bit_rate = Some(8_000_000); });
    let mut hd = job();
    hd.streams[0].width = Some(1280);
    hd.streams[0].height = Some(720);
    assert_eq!(report_of(&hd, p, "video_bitrate").status, VerifyStatus::Ok); // plage ≈ 0.28 – 13 Mb/s
}

#[test]
fn bitrate_falls_back_to_the_overall_rate_minus_known_audio() {
    let j = job();
    let mut p = with_video(|v| v.bit_rate = None);
    p.format_bit_rate = Some(2_100_000);
    p.audio_streams[0].bit_rate = Some(160_000);
    p.audio_streams[1].bit_rate = Some(160_000);
    let c = report_of(&j, p, "video_bitrate"); // ≈ 1.78 Mb/s → bas pour de la 4K CRF 19
    assert_eq!(c.status, VerifyStatus::Warning);
    assert!(c.actual.contains("estimé"));
    // aucun débit connu → pas de critère (on ne devine pas)
    let mut none = with_video(|v| v.bit_rate = None);
    none.format_bit_rate = None;
    assert!(!evaluate(&j, Ok(none)).checks.iter().any(|c| c.id == "video_bitrate"));
}

// ── Plan de sortie lu dans la commande FFmpeg ───────────────────────────

fn names(t: &[PlannedTrack]) -> Vec<&str> {
    t.iter().map(|x| x.lang.as_str()).collect()
}

#[test]
fn output_plan_follows_the_real_command() {
    let plan = output_plan(&job());
    assert_eq!(names(&plan.audio), ["jpn", "fre"]);
    assert_eq!(names(&plan.subs), ["fre", "eng", "eng", "ger"]);
    // règles « audio par défaut » : la piste française (région FR) l'emporte
    assert_eq!(plan.audio.iter().map(|t| t.default).collect::<Vec<_>>(), [Some(false), Some(true)]);
    // titres normalisés « <Langue> <canaux> »
    assert_eq!(plan.audio[0].title.as_deref(), Some("Japonais 2.0"));
    assert_eq!(plan.audio[1].title.as_deref(), Some("Français 5.1"));
    // `default_sub_lang = fre` : une seule piste par défaut parmi les sous-titres
    assert_eq!(
        plan.subs.iter().map(|t| t.default).collect::<Vec<_>>(),
        [Some(true), Some(false), Some(false), Some(false)]
    );
    assert_eq!(plan.title.as_deref(), Some("Film (2020)"));
}

#[test]
fn output_plan_follows_order_overrides_and_manual_edits() {
    let mut j = job();
    j.audio_order = vec![2, 1];
    j.audio_overrides.insert("1".into(), "eng".into());
    j.audio_langs = vec!["fre".into(), "eng".into()];
    j.track_edits.insert(
        "2".into(),
        crate::models::TrackEdit { title: Some("VFF".into()), default: Some(true), forced: Some(true), ..Default::default() },
    );
    let plan = output_plan(&j);
    assert_eq!(names(&plan.audio), ["fre", "eng"]); // ordre demandé, langue surchargée
    assert_eq!(plan.audio[0].title.as_deref(), Some("VFF")); // correction manuelle > mode « normaliser »
    assert_eq!((plan.audio[0].default, plan.audio[0].forced), (Some(true), Some(true)));
    assert_eq!(plan.audio[1].default, Some(false)); // la piste choisie à la main est la seule
}

#[test]
fn output_plan_reads_attribute_dispositions() {
    let mut j = job();
    j.track_edits.insert(
        "3".into(),
        crate::models::TrackEdit { hearing_impaired: Some(true), commentary: Some(false), ..Default::default() },
    );
    let plan = output_plan(&j);
    assert_eq!(plan.subs[0].attrs, vec![("hearing_impaired", true), ("comment", false)]);
    assert!(plan.subs[1].attrs.is_empty()); // pas de correction : la source fait foi
}

#[test]
fn attribute_mismatch_is_only_a_warning() {
    let planned = vec![PlannedTrack {
        lang: "fre".into(),
        attrs: vec![("hearing_impaired", true)],
        ..Default::default()
    }];
    let ok = TrackProbe { hearing_impaired: true, ..Default::default() };
    let c = flags_check("sub_default", "Sous-titres", &planned, &[ok], true).unwrap();
    assert_eq!(c.status, VerifyStatus::Ok);
    let missing = TrackProbe::default();
    let c = flags_check("sub_default", "Sous-titres", &planned, &[missing], true).unwrap();
    // Le MP4 ne porte pas toujours ces drapeaux : jamais bloquant, même en mode strict.
    assert_eq!(c.status, VerifyStatus::Warning);
    assert!(c.message.contains("sourds et malentendants"), "{}", c.message);
}

#[test]
fn output_plan_audio_fallback_keeps_every_source_track() {
    let mut j = job();
    j.audio_langs = vec!["ita".into()];
    let plan = output_plan(&j);
    assert_eq!(names(&plan.audio), ["jpn", "fre"]);
    assert!(plan.audio.iter().all(|t| t.default.is_none())); // pas de piste par défaut posée dans le repli
    assert_eq!(plan.audio[0].title.as_deref(), Some("Japonais 2.0")); // les titres sont tout de même normalisés
}

#[test]
fn output_plan_title_follows_title_and_metadata_modes() {
    let mut j = job();
    j.title_mode = "keep".into();
    j.metadata_mode = "keep".into();
    assert_eq!(output_plan(&j).title, None); // titre de la source conservé : inconnu du job
    j.metadata_mode = "clear".into();
    assert_eq!(output_plan(&j).title.as_deref(), Some("")); // tags globaux effacés
    j.metadata_mode = "title_only".into();
    j.source_title = "Film (source)".into();
    assert_eq!(output_plan(&j).title.as_deref(), Some("Film (source)"));
    j.title_mode = "clear".into();
    assert_eq!(output_plan(&j).title.as_deref(), Some(""));
}

#[test]
fn plan_counts_match_expected_tracks() {
    // Le plan (lu dans les `-map`) et `expected_tracks` doivent toujours compter pareil.
    let mut variants = vec![job()];
    let mut a = job();
    a.audio_langs = vec!["fre".into()];
    a.sub_langs = vec![];
    a.external_subs.clear();
    variants.push(a);
    let mut b = job();
    b.audio_langs = vec!["ita".into()];
    variants.push(b);
    let mut c = job();
    c.audio_langs = vec!["eng".into()];
    c.audio_overrides.insert("1".into(), "eng".into());
    variants.push(c);
    for j in variants {
        let (plan, exp) = (output_plan(&j), expected_tracks(&j));
        assert_eq!((plan.audio.len() as u32, plan.subs.len() as u32), (exp.audio, exp.subtitle));
    }
}

// ── Langues, ordre et drapeaux ──────────────────────────────────────────

#[test]
fn languages_missing_extra_and_order() {
    let j = job();
    // langue manquante : échec
    let mut p = good();
    p.audio_streams[1].language = "ita".into();
    let c = report_of(&j, p, "audio_languages");
    assert_eq!(c.status, VerifyStatus::Failed);
    assert!(c.message.contains("fre"));
    // ordre inversé : avertissement
    let mut p = good();
    p.audio_streams.reverse();
    let c = report_of(&j, p, "audio_languages");
    assert_eq!(c.status, VerifyStatus::Warning);
    assert!(c.message.contains("ordre"));
    // sous-titre en trop
    let mut p = good();
    p.subtitle_streams.push(track("spa", "", false));
    assert_eq!(report_of(&j, p, "sub_languages").status, VerifyStatus::Warning);
    // piste sans langue : « und » ≠ « fre »
    let mut p = good();
    p.audio_streams[1].language.clear();
    assert_eq!(report_of(&j, p, "audio_languages").status, VerifyStatus::Failed);
}

#[test]
fn language_codes_are_compared_after_normalisation() {
    // Le MP4 stocke « fra » / « jpn » (ISO 639-2/T) là où le job écrit « fre ».
    let j = job();
    let mut p = good();
    p.audio_streams[1].language = "fra".into();
    p.subtitle_streams[3].language = "deu".into();
    assert_eq!(report_of(&j, p.clone(), "audio_languages").status, VerifyStatus::Ok);
    assert_eq!(report_of(&j, p, "sub_languages").status, VerifyStatus::Ok);
}

#[test]
fn default_audio_flag_must_match_the_job() {
    let j = job();
    let mut p = good();
    p.audio_streams[0].default = true;
    p.audio_streams[1].default = false; // la mauvaise piste est « par défaut »
    let c = report_of(&j, p, "audio_default");
    assert_eq!(c.status, VerifyStatus::Failed);
    assert!(c.message.contains("n°2") && c.message.contains("n°1"));
    assert!(c.expected.contains("n°2 (fre)") && c.actual.contains("n°1 (jpn)"));
    // deux pistes par défaut
    let mut p = good();
    p.audio_streams[0].default = true;
    assert_eq!(report_of(&j, p, "audio_default").status, VerifyStatus::Failed);
}

#[test]
fn default_flag_mismatch_is_only_a_warning_in_mp4() {
    let mut j = job();
    j.container = "mp4".into();
    let mut p = good();
    p.audio_streams[1].default = false;
    assert_eq!(report_of(&j, p, "audio_default").status, VerifyStatus::Warning);
}

#[test]
fn default_subtitle_flag_and_manual_forced_flag() {
    let j = job();
    let mut p = good();
    p.subtitle_streams[0].default = false; // sous-titre « fre » demandé par défaut mais pas posé
    assert_eq!(report_of(&j, p, "sub_default").status, VerifyStatus::Failed);

    // `__none__` : aucune piste par défaut
    let mut none = job();
    none.default_sub_lang = "__none__".into();
    assert_eq!(report_of(&none, good(), "sub_default").status, VerifyStatus::Failed);
    let mut p = good();
    p.subtitle_streams[0].default = false;
    assert_eq!(report_of(&none, p, "sub_default").status, VerifyStatus::Ok);

    // « forcé » imposé à la main, non appliqué : avertissement
    let mut forced = job();
    forced.track_edits.insert(
        "4".into(),
        crate::models::TrackEdit { forced: Some(true), ..Default::default() },
    );
    let c = report_of(&forced, good(), "sub_default");
    assert_eq!(c.status, VerifyStatus::Warning);
    assert!(c.message.contains("forcé"));
    let mut p = good();
    p.subtitle_streams[1].forced = true;
    assert_eq!(report_of(&forced, p, "sub_default").status, VerifyStatus::Ok);
}

#[test]
fn flags_are_not_checked_when_the_job_does_not_set_them() {
    let mut j = job();
    j.default_audio.enabled = false;
    j.default_sub_lang.clear();
    let r = evaluate(&j, Ok(good()));
    assert!(!r.checks.iter().any(|c| c.id == "audio_default" || c.id == "sub_default"));
}

#[test]
fn per_track_checks_are_skipped_when_counts_differ() {
    // Pistes en moins : « nombre de pistes » le signale ; les rangs ne sont plus comparables.
    let j = job();
    let mut p = good();
    p.audio = 1;
    p.audio_streams.remove(0);
    let r = evaluate(&j, Ok(p));
    assert_eq!(status_of(&r, "audio_tracks"), VerifyStatus::Failed);
    assert!(!r.checks.iter().any(|c| c.id == "audio_default" || c.id == "track_titles"));
    assert_eq!(status_of(&r, "audio_languages"), VerifyStatus::Failed); // la langue manquante est nommée
}

// ── Titres et chapitres ─────────────────────────────────────────────────

#[test]
fn audio_titles_follow_the_track_title_mode() {
    let mut j = job(); // normalize
    let mut p = good();
    p.audio_streams[1].title = "Français (VFF)".into(); // titre de la source resté
    let c = report_of(&j, p, "track_titles");
    assert_eq!(c.status, VerifyStatus::Warning);
    assert!(c.message.contains("Français 5.1"));

    j.track_title_mode = "clear".into();
    assert_eq!(report_of(&j, good(), "track_titles").status, VerifyStatus::Warning); // titres encore là
    let mut cleared = good();
    cleared.audio_streams.iter_mut().for_each(|t| t.title.clear());
    assert_eq!(report_of(&j, cleared, "track_titles").status, VerifyStatus::Ok);

    // « garder » : rien d'imposé, rien de contrôlé
    j.track_title_mode = "keep".into();
    assert!(!evaluate(&j, Ok(good())).checks.iter().any(|c| c.id == "track_titles"));
}

#[test]
fn mp4_only_checks_cleared_audio_titles() {
    // MP4 : ffprobe ne relit pas le titre de piste (écrit hors du tag `title`) → un titre
    // « normalisé » n'y est pas contrôlable ; un titre « effacé » l'est.
    let mut j = job(); // normalize
    j.container = "mp4".into();
    let mut p = good();
    p.audio_streams.iter_mut().for_each(|t| t.title.clear());
    assert!(!evaluate(&j, Ok(p.clone())).checks.iter().any(|c| c.id == "track_titles"));
    j.track_title_mode = "clear".into();
    assert_eq!(report_of(&j, p, "track_titles").status, VerifyStatus::Ok);
    assert_eq!(report_of(&j, good(), "track_titles").status, VerifyStatus::Warning);
}

#[test]
fn global_title_follows_the_title_mode() {
    let mut j = job(); // cleaned → « Film (2020) »
    let mut p = good();
    p.format_title = Some("Film (source)".into());
    assert_eq!(report_of(&j, p, "title").status, VerifyStatus::Warning);

    j.title_mode = "clear".into();
    let mut p = good();
    p.format_title = None;
    assert_eq!(report_of(&j, p, "title").status, VerifyStatus::Ok);
    assert_eq!(report_of(&j, good(), "title").status, VerifyStatus::Warning);

    j.title_mode = "keep".into();
    j.metadata_mode = "keep".into();
    assert!(!evaluate(&j, Ok(good())).checks.iter().any(|c| c.id == "title"));
}

#[test]
fn chapters_follow_the_chapters_mode() {
    let mut j = job(); // remove
    assert_eq!(report_of(&j, good(), "chapters").status, VerifyStatus::Ok);
    let mut p = good();
    p.chapters = 12;
    let c = report_of(&j, p.clone(), "chapters");
    assert_eq!(c.status, VerifyStatus::Warning);
    assert!(c.message.contains("12"));

    j.chapters_mode = "keep".into();
    let c = report_of(&j, p, "chapters");
    assert_eq!(c.status, VerifyStatus::Ok);
    assert!(c.message.contains("12 chapitre"));
    assert_eq!(report_of(&j, good(), "chapters").status, VerifyStatus::Ok); // source sans chapitre : ne peut pas échouer
}

#[test]
fn edited_chapters_must_match_the_edited_count() {
    use crate::models::ChapterInfo;
    let ch = |t: &str| ChapterInfo { start_secs: 0.0, end_secs: 1.0, title: t.into() };
    let mut j = job();
    j.chapters_mode = "keep".into();
    j.custom_chapters = Some(vec![ch("A"), ch("B"), ch("C")]);

    let mut p = good();
    p.chapters = 3;
    assert_eq!(report_of(&j, p, "chapters").status, VerifyStatus::Ok);

    let mut p = good();
    p.chapters = 5;
    let c = report_of(&j, p, "chapters");
    assert_eq!(c.status, VerifyStatus::Warning);
    assert!(c.message.contains('5') && c.message.contains('3'));

    // Tout supprimé à la main : aucun chapitre attendu.
    j.custom_chapters = Some(vec![]);
    assert_eq!(report_of(&j, good(), "chapters").status, VerifyStatus::Ok);
    let mut p = good();
    p.chapters = 2;
    assert_eq!(report_of(&j, p, "chapters").status, VerifyStatus::Warning);
}

#[test]
fn new_anomalies_downgrade_the_overall_status() {
    let r = evaluate(&job(), Ok(with_video(|v| v.codec_name = "h264".into())));
    assert_eq!(r.status, VerifyStatus::Failed);
    let mut p = good();
    p.chapters = 3;
    assert_eq!(evaluate(&job(), Ok(p)).status, VerifyStatus::Warning);
}

// ── Lecture de la sortie ffprobe ────────────────────────────────────────

#[test]
fn parse_probe_reads_video_tracks_chapters_and_format_tags() {
    let json = r#"{
      "streams": [
        {"codec_type":"video","codec_name":"hevc","profile":"Main 10","pix_fmt":"yuv420p10le",
         "width":3840,"height":2160,"avg_frame_rate":"24000/1001","r_frame_rate":"24000/1001",
         "color_primaries":"bt2020","color_transfer":"smpte2084","color_space":"bt2020nc",
         "bit_rate":"21000000","disposition":{"attached_pic":0},
         "side_data_list":[{"side_data_type":"DOVI configuration record"}]},
        {"codec_type":"video","codec_name":"mjpeg","disposition":{"attached_pic":1}},
        {"codec_type":"audio","bit_rate":"160000","tags":{"language":"fre","title":"Français 5.1"},
         "disposition":{"default":1,"forced":0}},
        {"codec_type":"subtitle","tags":{"language":"eng","BPS":"123"},"disposition":{"default":0,"forced":1}}
      ],
      "chapters":[{"id":1},{"id":2}],
      "format":{"duration":"7200.480000","bit_rate":"21400000","tags":{"TITLE":"Film (2020)"}}
    }"#;
    let p = parse_probe(json.as_bytes(), String::new()).unwrap();
    let v = p.video_stream.as_ref().unwrap();
    assert_eq!((v.codec_name.as_str(), v.profile.as_str(), v.pix_fmt.as_str()), ("hevc", "Main 10", "yuv420p10le"));
    assert_eq!((v.width, v.height), (3840, 2160));
    assert!((v.fps.unwrap() - 23.976).abs() < 1e-3);
    assert_eq!((v.color_primaries.as_str(), v.color_transfer.as_str(), v.color_space.as_str()), ("bt2020", "smpte2084", "bt2020nc"));
    assert_eq!(v.bit_rate, Some(21_000_000));
    assert!(v.has_dovi);
    assert_eq!(p.audio_streams, vec![TrackProbe {
        language: "fre".into(), title: "Français 5.1".into(), default: true, forced: false, bit_rate: Some(160_000),
        ..Default::default()
    }]);
    assert!(p.subtitle_streams[0].forced && !p.subtitle_streams[0].default);
    assert_eq!(p.subtitle_streams[0].bit_rate, Some(123)); // tag BPS en repli
    assert_eq!(p.chapters, 2);
    assert_eq!(p.format_title.as_deref(), Some("Film (2020)")); // clé « TITLE » insensible à la casse
    assert_eq!(p.format_bit_rate, Some(21_400_000));
}

#[test]
fn parse_probe_handles_missing_optional_fields() {
    let p = parse_probe(br#"{"streams":[{"codec_type":"video","avg_frame_rate":"0/0","r_frame_rate":"25/1"}],"format":{}}"#, String::new()).unwrap();
    let v = p.video_stream.unwrap();
    assert_eq!(v.fps, Some(25.0)); // 0/0 ignoré, repli sur r_frame_rate
    assert!(v.profile.is_empty() && v.bit_rate.is_none() && !v.has_dovi);
    assert_eq!((p.chapters, p.format_title, p.format_bit_rate), (0, None, None));
    // une jaquette seule n'est pas un flux vidéo
    let p = parse_probe(br#"{"streams":[{"codec_type":"video","disposition":{"attached_pic":1}},{"codec_type":"audio"}],"format":{}}"#, String::new()).unwrap();
    assert!(p.video_stream.is_none());
    assert_eq!(p.audio_streams[0], TrackProbe::default());
}

// ── Contrôle de troncature (toujours actif, même vérification désactivée) ──

#[test]
fn truncation_flags_output_much_shorter_than_announced_source() {
    // Source annoncée 7200,5 s, sortie de 4 s : rapport « échec » réduit au critère de durée.
    let p = ProbeData { duration_secs: Some(4.0), ..good() };
    let r = truncation_report(&job(), Ok(p)).expect("troncature attendue");
    assert_eq!(r.status, VerifyStatus::Failed);
    assert_eq!(r.checks.len(), 1);
    assert_eq!(r.checks[0].id, "duration");
    assert!(r.checks[0].message.contains("plus court"), "{}", r.checks[0].message);
}

#[test]
fn truncation_flags_output_without_duration() {
    let p = ProbeData { duration_secs: None, ..good() };
    assert!(truncation_report(&job(), Ok(p)).is_some());
}

#[test]
fn truncation_ignores_conforming_longer_unknown_or_unreadable() {
    // Durée conforme (dans la tolérance de la fixture : 5 s / 0,5 %).
    assert!(truncation_report(&job(), Ok(ProbeData { duration_secs: Some(7198.0), ..good() })).is_none());
    // Plus longue : jamais signalée par ce contrôle.
    assert!(truncation_report(&job(), Ok(ProbeData { duration_secs: Some(7400.0), ..good() })).is_none());
    // Sortie illisible par ffprobe : on n'affirme rien.
    assert!(truncation_report(&job(), Err("ffprobe absent".into())).is_none());
    // Source sans durée connue : comparaison impossible, rien à signaler.
    let mut j = job();
    j.duration_secs = 0.0;
    assert!(truncation_report(&j, Ok(ProbeData { duration_secs: Some(4.0), ..good() })).is_none());
}
