//! Tests du critère `av_sync` (décalage de départ, durée des pistes audio).

use super::*;

fn job() -> EncodeJob {
    serde_json::from_str(include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../shared/encode_job_contract.json"
    )))
    .expect("fixture EncodeJob")
}

fn probe(v_start: Option<f64>, audios: &[(Option<f64>, Option<f64>)]) -> ProbeData {
    ProbeData {
        duration_secs: Some(7200.0),
        video: 1,
        audio: audios.len() as u32,
        video_stream: Some(VideoProbe {
            start_secs: v_start,
            duration_secs: Some(7200.0),
            ..Default::default()
        }),
        audio_streams: audios
            .iter()
            .map(|(s, d)| TrackProbe { language: "fre".into(), start_secs: *s, duration_secs: *d, ..Default::default() })
            .collect(),
        ..Default::default()
    }
}

#[test]
fn aligned_tracks_are_ok() {
    let c = av_sync_check(&probe(Some(0.0), &[(Some(0.012), Some(7199.9)), (Some(0.0), Some(7200.4))])).unwrap();
    assert_eq!(c.id, "av_sync");
    assert_eq!(c.status, VerifyStatus::Ok, "{}", c.message);
}

#[test]
fn start_offset_warns_then_fails() {
    let w = av_sync_check(&probe(Some(0.0), &[(Some(0.2), Some(7200.0))])).unwrap();
    assert_eq!(w.status, VerifyStatus::Warning);
    assert!(w.message.contains("+200 ms") && w.message.contains("son en retard"), "{}", w.message);
    let f = av_sync_check(&probe(Some(0.0), &[(Some(-0.8), Some(7200.0))])).unwrap();
    assert_eq!(f.status, VerifyStatus::Failed);
    assert!(f.message.contains("son en avance"), "{}", f.message);
}

#[test]
fn offset_is_relative_to_the_video_start() {
    // Les deux flux démarrent à 1,4 s (MKV issu d'un remux) : aucun décalage entre eux.
    let c = av_sync_check(&probe(Some(1.4), &[(Some(1.4), Some(7200.0))])).unwrap();
    assert_eq!(c.status, VerifyStatus::Ok, "{}", c.message);
}

#[test]
fn wanted_audio_delay_is_not_reported() {
    // Son calé à +600 ms : il démarre 600 ms après la vidéo, c'est voulu.
    let p = probe(Some(0.0), &[(Some(0.6), Some(7200.0))]);
    assert_eq!(av_sync_check(&p).unwrap().status, VerifyStatus::Failed, "sans décalage voulu : échec");
    let c = av_sync_check_with_delays(&p, &[600]).unwrap();
    assert_eq!(c.status, VerifyStatus::Ok, "{}", c.message);
    // Une autre piste non décalée reste contrôlée.
    let p2 = probe(Some(0.0), &[(Some(0.6), Some(7200.0)), (Some(0.9), Some(7200.0))]);
    let c2 = av_sync_check_with_delays(&p2, &[600, 0]).unwrap();
    assert_eq!(c2.status, VerifyStatus::Failed, "{}", c2.message);
}

#[test]
fn residual_error_after_wanted_delay_is_still_reported() {
    // +600 ms voulus mais +900 ms mesurés : 300 ms d'écart restant → avertissement.
    let p = probe(Some(0.0), &[(Some(0.9), Some(7200.0))]);
    let c = av_sync_check_with_delays(&p, &[600]).unwrap();
    assert_eq!(c.status, VerifyStatus::Warning, "{}", c.message);
}

#[test]
fn negative_wanted_delay_is_not_reported() {
    let p = probe(Some(0.0), &[(Some(-0.8), Some(7200.0))]);
    let c = av_sync_check_with_delays(&p, &[-800]).unwrap();
    assert_eq!(c.status, VerifyStatus::Ok, "{}", c.message);
}

#[test]
fn wanted_delay_may_lengthen_the_audio_duration() {
    // Audio retardé de 100 s, durée de flux mesurée +100 s (au-delà de la tolérance de 36 s) :
    // sans le décalage voulu c'est un avertissement, avec il est attendu.
    let p = probe(Some(0.0), &[(Some(100.0), Some(7300.0))]);
    assert_ne!(av_sync_check(&p).unwrap().status, VerifyStatus::Ok);
    let c = av_sync_check_with_delays(&p, &[100_000]).unwrap();
    assert_eq!(c.status, VerifyStatus::Ok, "{}", c.message);
}

#[test]
fn plan_carries_the_wanted_audio_delay() {
    let mut j = job();
    let first_audio = j.streams.iter().find(|s| s.codec_type == "audio").unwrap().index;
    j.audio_langs = j.streams.iter().filter(|s| s.codec_type == "audio").map(|s| normalize_lang(&s.language)).collect();
    let e = j.track_edits.entry(first_audio.to_string()).or_default();
    e.audio_delay_ms = Some(750);
    e.included = Some(true);
    let plan = output_plan(&j);
    assert!(plan.audio.iter().any(|t| t.delay_ms == 750), "{:?}", plan.audio);
}

#[test]
fn container_duration_accounts_for_a_delayed_audio_track() {
    let mut j = job();
    j.duration_secs = 7200.0;
    j.verify_duration_tol_secs = 2.0;
    j.verify_duration_tol_pct = 0.0;
    assert_eq!(duration_check(&j, Some(7205.0)).status, VerifyStatus::Failed);
    assert_eq!(duration_check_with_offset(&j, Some(7205.0), 5.0).status, VerifyStatus::Ok);
}

#[test]
fn short_audio_track_warns_then_fails() {
    // Tolérance : max(1 s, 0,5 % de 7200 s) = 36 s en avertissement ; max(5 s, 2 %) = 144 s en échec.
    let ok = av_sync_check(&probe(Some(0.0), &[(Some(0.0), Some(7180.0))])).unwrap();
    assert_eq!(ok.status, VerifyStatus::Ok, "{}", ok.message);
    let w = av_sync_check(&probe(Some(0.0), &[(Some(0.0), Some(7100.0))])).unwrap();
    assert_eq!(w.status, VerifyStatus::Warning);
    assert!(w.message.contains("plus courte"), "{}", w.message);
    let f = av_sync_check(&probe(Some(0.0), &[(Some(0.0), Some(6000.0))])).unwrap();
    assert_eq!(f.status, VerifyStatus::Failed);
}

#[test]
fn worst_track_wins() {
    let c = av_sync_check(&probe(Some(0.0), &[(Some(0.0), Some(7200.0)), (Some(0.9), Some(7200.0))])).unwrap();
    assert_eq!(c.status, VerifyStatus::Failed);
    assert!(c.message.contains("Audio n°2"), "{}", c.message);
}

#[test]
fn nothing_measurable_means_no_check() {
    assert!(av_sync_check(&probe(Some(0.0), &[(None, None)])).is_none());
    assert!(av_sync_check(&probe(Some(0.0), &[])).is_none());
    let mut no_video = probe(Some(0.0), &[(Some(0.0), Some(1.0))]);
    no_video.video_stream = None;
    assert!(av_sync_check(&no_video).is_none());
}

#[test]
fn container_duration_is_the_fallback_reference() {
    let mut p = probe(Some(0.0), &[(None, Some(6000.0))]);
    p.video_stream.as_mut().unwrap().duration_secs = None;
    assert_eq!(av_sync_check(&p).unwrap().status, VerifyStatus::Failed);
}

#[test]
fn evaluate_includes_the_check_and_aggregates_it() {
    let p = probe(Some(0.0), &[(Some(0.9), Some(7200.0))]);
    let r = evaluate(&job(), Ok(p));
    let c = r.checks.iter().find(|c| c.id == "av_sync").expect("critère av_sync");
    assert_eq!(c.status, VerifyStatus::Failed);
    assert_eq!(r.status, VerifyStatus::Failed);
}

#[test]
fn parse_probe_reads_start_time_and_duration() {
    let json = r#"{
      "streams":[
        {"codec_type":"video","codec_name":"hevc","start_time":"0.000000","duration":"7200.000000"},
        {"codec_type":"audio","start_time":"0.007000","tags":{"language":"fre","DURATION":"01:59:59.950000000"}},
        {"codec_type":"audio","start_time":"N/A"}
      ],
      "format":{"duration":"7200.000000"}
    }"#;
    let p = parse_probe(json.as_bytes(), String::new()).unwrap();
    let v = p.video_stream.as_ref().unwrap();
    assert_eq!((v.start_secs, v.duration_secs), (Some(0.0), Some(7200.0)));
    assert_eq!(p.audio_streams[0].start_secs, Some(0.007));
    // Durée absente du flux : repli sur le tag MKV DURATION (1 h 59 min 59,95 s).
    assert!((p.audio_streams[0].duration_secs.unwrap() - 7199.95).abs() < 1e-6);
    // « N/A » n'est pas un nombre.
    assert_eq!(p.audio_streams[1].start_secs, None);
    assert_eq!(p.audio_streams[1].duration_secs, None);
}

#[test]
fn append_checks_recomputes_the_global_status() {
    let mut r = VerifyReport { status: VerifyStatus::Ok, checks: vec![] };
    append_checks(&mut r, [check("x", VerifyStatus::Warning, "".into(), "".into(), "".into())]);
    assert_eq!(r.status, VerifyStatus::Warning);
    append_checks(&mut r, [check("y", VerifyStatus::Ok, "".into(), "".into(), "".into())]);
    assert_eq!(r.status, VerifyStatus::Warning);
    append_checks(&mut r, [check("z", VerifyStatus::Failed, "".into(), "".into(), "".into())]);
    assert_eq!((r.status, r.checks.len()), (VerifyStatus::Failed, 3));
}
