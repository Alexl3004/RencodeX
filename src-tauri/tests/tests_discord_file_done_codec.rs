//! Tests — champ `codec` de la notification Discord « fichier terminé ».

use rencodex::services::discord_embed::{
    build_file_done, file_done_codec_label, sample_payload, FileDoneInfo,
};
use rencodex::services::discord_fields::{default_fields, defs_for, normalize_fields};
use serde_json::Value;

fn info(video_codec: &str) -> FileDoneInfo<'_> {
    FileDoneInfo {
        file_name: "Film.mkv", original_mb: 8_420.0, encoded_mb: 3_150.0,
        duration_secs: 1_325.0, crf: 24, preset: "p5", video_codec,
    }
}

fn ids(v: &[&str]) -> Vec<String> { v.iter().map(|s| s.to_string()).collect() }

/// Valeur du champ « Codec » de l'embed, `None` s'il est absent.
fn codec_value(p: &Value) -> Option<String> {
    p["embeds"][0]["fields"].as_array()?.iter()
        .find(|f| f["name"] == "Codec")
        .and_then(|f| f["value"].as_str().map(str::to_string))
}

fn field_names(p: &Value) -> Vec<String> {
    p["embeds"][0]["fields"].as_array().unwrap().iter()
        .map(|f| f["name"].as_str().unwrap().to_string()).collect()
}

// ── Catalogue ───────────────────────────────────────────────────────────────

#[test]
fn catalog_has_codec_disabled_by_default() {
    let def = defs_for("file_done").iter().find(|d| d.id == "codec").expect("champ codec");
    assert_eq!(def.label, "Codec vidéo");
    assert!(!def.default);
    assert!(!default_fields("file_done").contains(&"codec".to_string()));
}

#[test]
fn catalog_default_fields_unchanged() {
    assert_eq!(default_fields("file_done"), ids(&["file", "size", "gain", "duration"]));
}

#[test]
fn catalog_ids_are_unique() {
    let defs = defs_for("file_done");
    for d in defs { assert_eq!(defs.iter().filter(|x| x.id == d.id).count(), 1, "{}", d.id); }
}

// ── Migration ───────────────────────────────────────────────────────────────

#[test]
fn saved_selection_without_codec_stays_without_codec() {
    let saved = ids(&["file", "size", "gain", "duration", "crf", "preset"]);
    assert_eq!(normalize_fields("file_done", &saved), saved);
}

#[test]
fn codec_is_kept_and_ordered_after_preset() {
    let out = normalize_fields("file_done", &ids(&["codec", "file", "preset"]));
    assert_eq!(out, ids(&["file", "preset", "codec"]));
}

#[test]
fn legacy_selection_migrates_without_gaining_codec() {
    let out = normalize_fields("file_done", &ids(&["size_before", "size_after", "gain"]));
    assert_eq!(out, ids(&["file", "size", "gain"]));
}

#[test]
fn codec_id_of_start_catalog_is_unaffected() {
    assert!(defs_for("start").iter().any(|d| d.id == "codec" && !d.default));
}

// ── Rendu ───────────────────────────────────────────────────────────────────

#[test]
fn label_maps_hevc_h264_copy() {
    assert_eq!(file_done_codec_label("hevc"), "H265");
    assert_eq!(file_done_codec_label("h264"), "H264");
    assert_eq!(file_done_codec_label(" H264 "), "H264");
    assert_eq!(file_done_codec_label("copy"), "Copie");
    // Vide / inconnu : HEVC, comme build_ffmpeg_args.
    assert_eq!(file_done_codec_label(""), "H265");
    assert_eq!(file_done_codec_label("av1"), "H265");
}

#[test]
fn codec_field_rendered_when_enabled() {
    let on = ids(&["file", "codec"]);
    assert_eq!(codec_value(&build_file_done(&info("hevc"), &on, "")).as_deref(), Some("`H265`"));
    assert_eq!(codec_value(&build_file_done(&info("h264"), &on, "")).as_deref(), Some("`H264`"));
    assert_eq!(codec_value(&build_file_done(&info("copy"), &on, "")).as_deref(), Some("`Copie`"));
}

#[test]
fn codec_field_absent_with_default_fields() {
    let p = build_file_done(&info("h264"), &default_fields("file_done"), "");
    assert!(codec_value(&p).is_none());
    assert_eq!(field_names(&p), vec!["Fichier", "Taille", "Gain", "Durée"]);
}

#[test]
fn codec_field_comes_last_after_preset() {
    let all = ids(&["file", "size", "gain", "duration", "crf", "preset", "codec"]);
    let names = field_names(&build_file_done(&info("hevc"), &all, ""));
    assert_eq!(names, vec!["Fichier", "Taille", "Gain", "Durée", "CRF", "Preset", "Codec"]);
}

#[test]
fn note_variable_codec_resolves() {
    let p = build_file_done(&info("h264"), &[], "encodé en {codec}");
    assert_eq!(p["embeds"][0]["fields"][0]["value"], "encodé en H264");
}

// ── Aperçu (preview_discord_embed / envoi d'exemple) ────────────────────────

#[test]
fn sample_preview_shows_codec_when_enabled() {
    let p = sample_payload("file_done", &ids(&["codec"]), "").expect("payload");
    assert_eq!(codec_value(&p).as_deref(), Some("`H265`"));
}

#[test]
fn sample_preview_default_has_no_codec() {
    let p = sample_payload("file_done", &default_fields("file_done"), "").expect("payload");
    assert!(codec_value(&p).is_none());
}
