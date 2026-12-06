//! Garde-fou : `expected_tracks` doit rester identique à ce que `build_ffmpeg_args` mappe vraiment.

use super::*;

fn fixture() -> EncodeJob {
    serde_json::from_str(include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../shared/encode_job_contract.json"
    )))
    .expect("fixture EncodeJob")
}

/// Pistes réellement mappées par la commande FFmpeg.
fn mapped(job: &EncodeJob) -> ExpectedTracks {
    let (args, _) = crate::services::media::build_ffmpeg_args(job);
    let maps: Vec<String> = args
        .windows(2)
        .filter(|w| w[0] == "-map")
        .map(|w| w[1].clone())
        .collect();
    let internal = |ty: &str| {
        job.streams
            .iter()
            .filter(|s| s.codec_type == ty && maps.contains(&format!("0:{}", s.index)))
            .count() as u32
    };
    let audio = if maps.iter().any(|m| m == "0:a") {
        job.streams.iter().filter(|s| s.codec_type == "audio").count() as u32
    } else {
        internal("audio")
    };
    let external = maps.iter().filter(|m| !m.starts_with("0:") && m.ends_with(":s:0")).count() as u32;
    ExpectedTracks {
        video: maps.iter().filter(|m| m.as_str() == "0:v:0").count() as u32,
        audio,
        subtitle: internal("subtitle") + external,
    }
}

#[test]
fn expected_matches_real_mapping() {
    let base = fixture();
    assert_eq!(expected_tracks(&base), mapped(&base), "fixture");

    let mut fallback = fixture();
    fallback.audio_langs = vec!["ita".into()];
    assert_eq!(expected_tracks(&fallback), mapped(&fallback), "fallback audio");

    let mut fewer = fixture();
    fewer.audio_langs = vec!["fre".into()];
    fewer.sub_langs = vec!["eng".into()];
    fewer.external_subs.clear();
    assert_eq!(expected_tracks(&fewer), mapped(&fewer), "langues filtrées");

    let mut overridden = fixture();
    overridden.audio_langs = vec!["eng".into()];
    overridden.audio_overrides.insert("1".into(), "eng".into());
    assert_eq!(expected_tracks(&overridden), mapped(&overridden), "override audio");
}
