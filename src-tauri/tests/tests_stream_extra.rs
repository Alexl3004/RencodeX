//! Tests — extraction des détails techniques ffprobe (`stream_extra_from`,
//! `bit_depth_from`) affichés dans la modale d'infos. Fonctions pures.

use rencodex::services::media::{bit_depth_from, stream_extra_from};
use serde_json::json;

#[test]
fn bit_depth_prefers_raw_sample_then_pix_fmt() {
    assert_eq!(bit_depth_from("yuv420p10le", Some("8")), Some(8));
    assert_eq!(bit_depth_from("yuv420p10le", None), Some(10));
    assert_eq!(bit_depth_from("p010le", None), Some(10));
    assert_eq!(bit_depth_from("yuv420p12le", None), Some(12));
    assert_eq!(bit_depth_from("yuv420p", None), Some(8));
    assert_eq!(bit_depth_from("", None), None);
    // "0" = inconnu côté ffprobe → repli sur le pix_fmt
    assert_eq!(bit_depth_from("yuv420p10le", Some("0")), Some(10));
}

#[test]
fn av1_video_stream_details() {
    let v = json!({
        "index": 0, "codec_type": "video", "codec_name": "av1",
        "profile": "Main", "level": 8, "pix_fmt": "yuv420p10le",
        "color_range": "tv", "field_order": "progressive",
        "display_aspect_ratio": "16:9",
        "tags": { "BPS": "3500000" }
    });
    let e = stream_extra_from(&v);
    assert_eq!(e.index, 0);
    assert_eq!(e.profile, "Main");
    assert_eq!(e.level, Some(8));
    assert_eq!(e.pix_fmt, "yuv420p10le");
    assert_eq!(e.bit_depth, Some(10));
    assert_eq!(e.bit_rate, Some(3_500_000)); // repli sur le tag MKV BPS
    assert_eq!(e.display_aspect_ratio, "16:9");
}

#[test]
fn audio_stream_details() {
    let a = json!({
        "index": 1, "codec_type": "audio", "bit_rate": "128000",
        "channels": 2, "channel_layout": "stereo", "sample_rate": "48000"
    });
    let e = stream_extra_from(&a);
    assert_eq!(e.bit_rate, Some(128_000));
    assert_eq!(e.channels, Some(2));
    assert_eq!(e.channel_layout, "stereo");
    assert_eq!(e.sample_rate, Some(48_000));
    assert_eq!(e.bit_depth, None);
}

#[test]
fn missing_fields_do_not_panic() {
    let e = stream_extra_from(&json!({ "index": 3, "codec_type": "subtitle" }));
    assert_eq!(e.index, 3);
    assert!(e.profile.is_empty());
    assert_eq!(e.bit_rate, None);
    assert_eq!(e.level, None);
}
