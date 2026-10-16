//! Tests — `services::media::build_ffmpeg_args`.
//!
//! C'est la commande d'encodage réelle : une erreur ici ne « nomme » pas mal un
//! fichier, elle produit une sortie corrompue (mauvaise piste, vidéo ré-encodée
//! alors qu'on voulait un remux, HDR perdu…). On construit donc des `EncodeJob`
//! et on vérifie les arguments produits.
//!
//! Fonction pure : aucun FFmpeg requis, aucun état global → peut vivre dans le
//! binaire `isolated`.
//!
//! Les assertions portent sur des *paires* `(flag, valeur)` et sur l'ordre des
//! `-map`, jamais sur la ligne complète : on teste le contrat, pas la mise en
//! page exacte de la commande.

use std::collections::HashMap;

use rencodex::models::{
    DefaultAudioPick, DefaultAudioRule, DefaultAudioRules, DefaultAudioWhen, EncodeJob,
    EncodingPrefs, ExternalSubtitleTrack, StreamAudioRule, StreamInfo, StreamSubtitleRule,
    TrackEdit,
};
use rencodex::services::media::{
    audio_title_args, build_ffmpeg_args, channel_layout_label, chapters_map_value,
    attachments_map_args, encoder_format_args, encoder_stream_args, kept_source_title_args,
    merge_dispositions, metadata_map_args, normalized_audio_title, order_streams,
    format_offset_secs, sanitize_metadata_text, title_metadata_args, track_title_edit_args,
};

// ─── Fabriques ───────────────────────────────────────────────────────────────

fn s(v: &str) -> String {
    v.to_string()
}

fn stream(index: u32, kind: &str, codec: &str, lang: &str, title: &str) -> StreamInfo {
    StreamInfo {
        index,
        codec_type: s(kind),
        codec_name: s(codec),
        language: s(lang),
        width: None,
        height: None,
        title: s(title),
        region: None,
        channels: None,
    }
}

/// 0 vidéo · 1 audio jpn · 2 audio fre · 3 audio eng (commentaire)
///        · 4 ST fre (subrip) · 5 ST eng (ass)
fn movie_streams() -> Vec<StreamInfo> {
    vec![
        stream(0, "video", "hevc", "und", ""),
        stream(1, "audio", "eac3", "jpn", ""),
        stream(2, "audio", "ac3", "fre", ""),
        stream(3, "audio", "aac", "eng", "Commentary"),
        stream(4, "subtitle", "subrip", "fre", ""),
        stream(5, "subtitle", "ass", "eng", ""),
    ]
}

/// Job de référence : ré-encodage NVENC, MKV, audio jpn + fre, aucun sous-titre.
fn base_job() -> EncodeJob {
    EncodeJob {
        job_id: s("job-1"),
        input_path: s("/in/Movie.mkv"),
        output_path: s("/out/Movie.mkv"),
        audio_langs: vec![s("jpn"), s("fre")],
        sub_langs: vec![],
        audio_overrides: HashMap::new(),
        sub_overrides: HashMap::new(),
        streams: movie_streams(),
        duration_secs: 7200.0,
        fps: 24.0,
        crf: 20,
        preset: s("p5"),
        video_mode: s("encode"),
        stream_audio_rules: HashMap::new(),
        stream_subtitle_rules: HashMap::new(),
        audio_bitrate: 192,
        spatial_aq: false,
        temporal_aq: false,
        aq_strength: 8,
        multipass: s("disabled"),
        container: s("mkv"),
        color_primaries: String::new(),
        color_transfer: String::new(),
        color_space: String::new(),
        hdr_tag: String::new(),
        preserve_dv: false,
        external_subs: vec![],
        default_sub_lang: String::new(),
        media_kind: String::new(),
        default_audio: DefaultAudioRules::default(), // enabled = false
        title_mode: "keep".to_string(),
        cleaned_title: String::new(),
        encoder_tag: "ffmpeg".to_string(),
        track_title_mode: "keep".to_string(),
        chapters_mode: "keep".to_string(),
        metadata_mode: "keep".to_string(),
        source_title: String::new(),
        attachments_mode: "remove".to_string(),
        track_edits: Default::default(),
        audio_order: Vec::new(),
        sub_order: Vec::new(),
        verify_enabled: false,
        verify_duration_tol_secs: 2.0,
        verify_duration_tol_pct: 1.0,
        verify_check_overrides: Default::default(),
        size_guard_mode: "off".to_string(),
        source_action: "keep".to_string(),
        source_move_dir: "_originals".to_string(),
        quality_metric: Default::default(),
        quality_threshold: None,
        quality_threshold_mode: "off".to_string(),
        audio_check_enabled: false,
    }
}

fn audio_rule(action: &str, codec: &str) -> StreamAudioRule {
    StreamAudioRule { action: s(action), target_codec: s(codec) }
}

fn sub_rule(action: &str, codec: &str) -> StreamSubtitleRule {
    StreamSubtitleRule { action: s(action), target_codec: s(codec) }
}

fn ext_sub(path: &str, lang: &str, title: &str, codec: &str) -> ExternalSubtitleTrack {
    ExternalSubtitleTrack { path: s(path), language: s(lang), title: s(title), codec: s(codec), offset_ms: 0 }
}

/// Règles « audio par défaut » : une seule règle sans condition qui vise `lang`.
fn default_audio_pick(lang: &str) -> DefaultAudioRules {
    DefaultAudioRules {
        enabled: true,
        rules: Some(vec![DefaultAudioRule {
            id: s("t"),
            enabled: true,
            when: DefaultAudioWhen::default(),
            pick: DefaultAudioPick { lang: s(lang), region: None },
        }]),
        if_none: s("first"),
        preferred: None,
        fallback: None,
    }
}

// ─── Helpers d'assertion ─────────────────────────────────────────────────────

fn args_of(job: &EncodeJob) -> Vec<String> {
    build_ffmpeg_args(job).0
}

/// Le flag `flag` est-il immédiatement suivi de `val` ?
fn has_pair(a: &[String], flag: &str, val: &str) -> bool {
    a.windows(2).any(|w| w[0] == flag && w[1] == val)
}

fn has(a: &[String], flag: &str) -> bool {
    a.iter().any(|x| x == flag)
}

fn count(a: &[String], flag: &str) -> usize {
    a.iter().filter(|x| x.as_str() == flag).count()
}

/// Valeurs de tous les `-map`, dans l'ordre.
fn maps(a: &[String]) -> Vec<&str> {
    a.windows(2).filter(|w| w[0] == "-map").map(|w| w[1].as_str()).collect()
}

/// Valeurs de tous les `-i`, dans l'ordre.
fn inputs(a: &[String]) -> Vec<&str> {
    a.windows(2).filter(|w| w[0] == "-i").map(|w| w[1].as_str()).collect()
}

// ═════════════════════════════════════════════════════════════════════════════
// Structure générale
// ═════════════════════════════════════════════════════════════════════════════

#[test]
fn all_inputs_precede_every_map() {
    // Un -i placé après un -map serait interprété comme une option de sortie
    // et FFmpeg échouerait (ou mapperait la mauvaise source).
    let mut job = base_job();
    job.external_subs = vec![
        ext_sub("/in/Movie.eng.ass", "eng", "", "ass"),
        ext_sub("/in/Movie.ger.srt", "ger", "", "subrip"),
    ];
    let a = args_of(&job);

    assert_eq!(a[0], "-i");
    assert_eq!(a[1], job.input_path);
    assert_eq!(inputs(&a), vec!["/in/Movie.mkv", "/in/Movie.eng.ass", "/in/Movie.ger.srt"]);

    let last_input = a.iter().rposition(|x| x == "-i").unwrap();
    let first_map = a.iter().position(|x| x == "-map").unwrap();
    assert!(last_input < first_map, "un -i apparaît après un -map : {a:?}");
}

#[test]
fn video_is_always_the_first_map() {
    let a = args_of(&base_job());
    assert_eq!(maps(&a)[0], "0:v:0");
}

#[test]
fn paths_with_spaces_stay_single_arguments_and_output_is_last() {
    // Le quoting (quote_arg) n'est que pour l'affichage : les arguments passés
    // à FFmpeg doivent rester bruts, sinon les guillemets finiraient dans le nom.
    let mut job = base_job();
    job.input_path = s("/in/My Movie (2020) [1080p].mkv");
    job.output_path = s("/out/My Movie (2020).mkv");
    let a = args_of(&job);

    assert_eq!(a[1], "/in/My Movie (2020) [1080p].mkv");
    assert_eq!(a.last().unwrap(), "/out/My Movie (2020).mkv");
    assert_eq!(a[a.len() - 2], "-y");
}

#[test]
fn container_selects_muxer() {
    for (container, muxer) in [("mkv", "matroska"), ("mp4", "mp4"), ("avi", "matroska"), ("", "matroska")] {
        let mut job = base_job();
        job.container = s(container);
        let a = args_of(&job);
        assert!(has_pair(&a, "-f", muxer), "container={container:?} → -f {muxer} attendu : {a:?}");
    }
}

#[test]
fn metadata_chapters_and_progress_are_always_present() {
    let a = args_of(&base_job());
    assert!(has_pair(&a, "-map_metadata", "0"));
    assert!(has_pair(&a, "-map_chapters", "0"));
    assert!(has_pair(&a, "-progress", "pipe:1"));
    assert!(has(&a, "-nostats"));
}

// ═════════════════════════════════════════════════════════════════════════════
// Vidéo : copy vs ré-encodage
// ═════════════════════════════════════════════════════════════════════════════

#[test]
fn copy_mode_remuxes_video_and_passes_no_encoder_option() {
    // Même avec tous les réglages d'encodage renseignés, le mode copy doit les
    // ignorer : ils n'ont aucun sens sur un flux copié bit-à-bit.
    let mut job = base_job();
    job.video_mode = s("copy");
    job.crf = 18;
    job.preset = s("p7");
    job.spatial_aq = true;
    job.temporal_aq = true;
    job.multipass = s("fullres");
    job.preserve_dv = true;
    job.color_primaries = s("bt2020");
    job.color_transfer = s("smpte2084");
    job.color_space = s("bt2020nc");
    job.hdr_tag = s("HDR10");
    let a = args_of(&job);

    assert!(has_pair(&a, "-c:v", "copy"), "{a:?}");
    assert_eq!(count(&a, "-c:v"), 1);
    assert!(!has(&a, "hevc_nvenc"));

    for flag in [
        "-cq", "-preset", "-profile:v", "-pix_fmt", "-spatial-aq", "-temporal-aq",
        "-aq-strength", "-multipass", "-color_primaries", "-color_trc", "-colorspace",
        "-color_range", "-strict",
    ] {
        assert!(!has(&a, flag), "{flag} ne doit pas apparaître en mode copy : {a:?}");
    }
}

#[test]
fn encode_mode_uses_hevc_nvenc_main10_p010_with_job_preset_and_cq() {
    let mut job = base_job();
    job.crf = 18;
    job.preset = s("p7");
    let a = args_of(&job);

    assert!(has_pair(&a, "-c:v", "hevc_nvenc"), "{a:?}");
    assert!(has_pair(&a, "-profile:v", "main10"));
    assert!(has_pair(&a, "-pix_fmt", "p010le"));
    assert!(has_pair(&a, "-preset", "p7"));
    assert!(has_pair(&a, "-cq", "18"));
    assert!(!has_pair(&a, "-c:v", "copy"));
    assert_eq!(count(&a, "-c:v"), 1);
}

#[test]
fn multipass_accepts_known_values_and_falls_back_to_disabled() {
    for (input, expected) in [
        ("qres", "qres"),
        ("fullres", "fullres"),
        ("disabled", "disabled"),
        ("bogus", "disabled"),
        ("", "disabled"),
    ] {
        let mut job = base_job();
        job.multipass = s(input);
        let a = args_of(&job);
        assert!(has_pair(&a, "-multipass", expected), "multipass={input:?} → {expected} attendu : {a:?}");
    }
}

#[test]
fn adaptive_quantization_flags_follow_the_job() {
    let mut job = base_job();
    job.spatial_aq = true;
    job.temporal_aq = false;
    job.aq_strength = 12;
    let a = args_of(&job);
    assert!(has_pair(&a, "-spatial-aq", "1"));
    assert!(has_pair(&a, "-temporal-aq", "0"));
    assert!(has_pair(&a, "-aq-strength", "12"));

    // Temporel seul suffit aussi à activer la force AQ.
    job.spatial_aq = false;
    job.temporal_aq = true;
    let a = args_of(&job);
    assert!(has_pair(&a, "-spatial-aq", "0"));
    assert!(has_pair(&a, "-temporal-aq", "1"));
    assert!(has_pair(&a, "-aq-strength", "12"));
}

#[test]
fn aq_strength_is_omitted_when_both_aq_modes_are_off() {
    let a = args_of(&base_job());
    assert!(has_pair(&a, "-spatial-aq", "0"));
    assert!(has_pair(&a, "-temporal-aq", "0"));
    assert!(!has(&a, "-aq-strength"));
}

// ─── HDR / Dolby Vision ──────────────────────────────────────────────────────

#[test]
fn hdr_source_forwards_color_metadata_and_forces_tv_range() {
    let mut job = base_job();
    job.color_primaries = s("bt2020");
    job.color_transfer = s("smpte2084");
    job.color_space = s("bt2020nc");
    job.hdr_tag = s("HDR10");
    let a = args_of(&job);

    assert!(has_pair(&a, "-color_primaries", "bt2020"), "{a:?}");
    assert!(has_pair(&a, "-color_trc", "smpte2084"));
    assert!(has_pair(&a, "-colorspace", "bt2020nc"));
    assert!(has_pair(&a, "-color_range", "tv"));
}

#[test]
fn sdr_source_gets_no_color_arguments() {
    let a = args_of(&base_job());
    for flag in ["-color_primaries", "-color_trc", "-colorspace", "-color_range"] {
        assert!(!has(&a, flag), "{flag} ne doit pas apparaître pour une source SDR : {a:?}");
    }
}

#[test]
fn color_range_is_only_forced_when_an_hdr_tag_is_set() {
    let mut job = base_job();
    job.color_primaries = s("bt2020");
    job.color_transfer = s("arib-std-b67");
    job.color_space = s("bt2020nc");
    job.hdr_tag = String::new(); // métadonnées présentes mais pas de tag HDR
    let a = args_of(&job);

    assert!(has_pair(&a, "-color_primaries", "bt2020"));
    assert!(!has(&a, "-color_range"), "{a:?}");
}

#[test]
fn preserve_dv_adds_strict_experimental_only_when_reencoding() {
    let mut job = base_job();
    job.preserve_dv = true;
    assert!(has_pair(&args_of(&job), "-strict", "experimental"));

    job.preserve_dv = false;
    assert!(!has(&args_of(&job), "-strict"));

    job.preserve_dv = true;
    job.video_mode = s("copy");
    assert!(!has(&args_of(&job), "-strict"), "-strict n'a pas de sens en mode copy");
}

// ═════════════════════════════════════════════════════════════════════════════
// Audio
// ═════════════════════════════════════════════════════════════════════════════

#[test]
fn only_selected_audio_languages_are_mapped_in_source_order() {
    let a = args_of(&base_job()); // jpn + fre, pas eng
    assert_eq!(maps(&a), vec!["0:v:0", "0:1", "0:2"], "{a:?}");
    assert!(build_ffmpeg_args(&base_job()).1.is_none(), "pas d'avertissement quand une piste correspond");
}

#[test]
fn audio_output_index_is_independent_of_source_index() {
    // Seule la piste source n°2 est gardée : en sortie c'est la piste audio 0.
    // La règle, elle, est cherchée par index SOURCE ("2").
    let mut job = base_job();
    job.audio_langs = vec![s("fre")];
    job.stream_audio_rules.insert(s("2"), audio_rule("copy", "aac"));
    let a = args_of(&job);

    assert_eq!(maps(&a), vec!["0:v:0", "0:2"]);
    assert!(has_pair(&a, "-c:a:0", "copy"), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:a:0", "language=fre"));
    assert!(!has(&a, "-c:a:1"));
    assert!(!has(&a, "-c:a:2"));
    assert!(!has(&a, "-b:a:0"), "pas de bitrate sur une piste copiée");
}

#[test]
fn audio_without_rule_defaults_to_aac_at_job_bitrate() {
    let mut job = base_job();
    job.audio_langs = vec![s("jpn")];
    let a = args_of(&job);

    assert!(has_pair(&a, "-c:a:0", "aac"), "{a:?}");
    assert!(has_pair(&a, "-b:a:0", "192k"));
    assert!(has_pair(&a, "-metadata:s:a:0", "language=jpn"));
}

#[test]
fn audio_reencode_maps_target_codec_to_ffmpeg_encoder() {
    let mut job = base_job();
    job.audio_langs = vec![s("jpn"), s("fre"), s("eng")];
    job.audio_bitrate = 256;
    job.stream_audio_rules.insert(s("1"), audio_rule("reencode", "ac3"));
    job.stream_audio_rules.insert(s("2"), audio_rule("reencode", "opus"));
    job.stream_audio_rules.insert(s("3"), audio_rule("reencode", "flac")); // inconnu → aac
    let a = args_of(&job);

    assert!(has_pair(&a, "-c:a:0", "ac3"), "{a:?}");
    assert!(has_pair(&a, "-b:a:0", "256k"));
    assert!(has_pair(&a, "-c:a:1", "libopus"));
    assert!(has_pair(&a, "-b:a:1", "256k"));
    assert!(has_pair(&a, "-c:a:2", "aac"));
    assert!(has_pair(&a, "-b:a:2", "256k"));
}

#[test]
fn mixed_copy_and_reencode_rules_apply_per_track() {
    let mut job = base_job();
    job.stream_audio_rules.insert(s("1"), audio_rule("copy", "aac"));
    job.stream_audio_rules.insert(s("2"), audio_rule("reencode", "aac"));
    let a = args_of(&job);

    assert!(has_pair(&a, "-c:a:0", "copy"));
    assert!(has_pair(&a, "-c:a:1", "aac"));
    assert!(has_pair(&a, "-b:a:1", "192k"));
    assert!(!has(&a, "-b:a:0"));
}

#[test]
fn audio_overrides_change_both_selection_and_language_tag() {
    // piste 3 (eng) renommée fre → gardée ; piste 2 (fre) renommée ger → écartée.
    let mut job = base_job();
    job.audio_langs = vec![s("fre")];
    job.audio_overrides.insert(s("3"), s("fre"));
    job.audio_overrides.insert(s("2"), s("ger"));
    let a = args_of(&job);

    assert_eq!(maps(&a), vec!["0:v:0", "0:3"], "{a:?}");
    assert!(has_pair(&a, "-metadata:s:a:0", "language=fre"));
    assert!(!has(&a, "-c:a:1"));
}

#[test]
fn audio_fallback_maps_all_audio_and_warns_when_no_language_matches() {
    let mut job = base_job();
    job.audio_langs = vec![s("kor")];
    let (a, warning) = build_ffmpeg_args(&job);

    let w = warning.expect("un avertissement de repli est attendu");
    assert!(w.contains("[kor]"), "l'avertissement doit citer les langues demandées : {w}");

    assert_eq!(maps(&a), vec!["0:v:0", "0:a"], "{a:?}");
    assert!(has_pair(&a, "-c:a", "aac"));
    assert!(has_pair(&a, "-b:a", "192k"));
    assert!(!has(&a, "-c:a:0"), "pas de règle par piste dans le repli");
}

#[test]
fn audio_fallback_honours_the_default_rule() {
    let mut job = base_job();
    job.audio_langs = vec![s("kor")];
    job.stream_audio_rules.insert(s("__default__"), audio_rule("copy", "aac"));
    let a = args_of(&job);

    assert!(has_pair(&a, "-c:a", "copy"), "{a:?}");
    assert!(!has(&a, "-b:a"));
}

// ─── Piste audio « par défaut » ──────────────────────────────────────────────

#[test]
fn default_audio_flag_uses_output_track_indices() {
    // Sortie : [fre (src 2), eng (src 3)] → la piste visée « eng » est la n°1
    // EN SORTIE, pas la n°3 de la source.
    let mut job = base_job();
    job.audio_langs = vec![s("fre"), s("eng")];
    job.default_audio = default_audio_pick("eng");
    let a = args_of(&job);

    assert!(has_pair(&a, "-disposition:a:0", "-default"), "{a:?}");
    assert!(has_pair(&a, "-disposition:a:1", "+default"));
    assert!(!has(&a, "-disposition:a:2"));
}

#[test]
fn default_audio_flag_is_left_alone_when_disabled() {
    let a = args_of(&base_job());
    assert!(!a.iter().any(|x| x.starts_with("-disposition:a")), "{a:?}");
}

#[test]
fn default_audio_flag_is_not_applied_in_the_all_tracks_fallback() {
    let mut job = base_job();
    job.audio_langs = vec![s("kor")];
    job.default_audio = default_audio_pick("jpn");
    let a = args_of(&job);
    assert!(!a.iter().any(|x| x.starts_with("-disposition:a")), "{a:?}");
}

#[test]
fn default_audio_flag_keeps_source_flags_when_nothing_matches_and_if_none_is_keep() {
    let mut job = base_job();
    job.default_audio = default_audio_pick("ger"); // aucune piste allemande
    job.default_audio.if_none = s("keep");
    let a = args_of(&job);
    assert!(!a.iter().any(|x| x.starts_with("-disposition:a")), "{a:?}");
}

// ═════════════════════════════════════════════════════════════════════════════
// Sous-titres
// ═════════════════════════════════════════════════════════════════════════════

#[test]
fn only_selected_subtitle_languages_are_mapped() {
    let mut job = base_job();
    job.audio_langs = vec![s("jpn")];
    job.sub_langs = vec![s("fre")];
    let a = args_of(&job);

    assert_eq!(maps(&a), vec!["0:v:0", "0:1", "0:4"], "{a:?}");
    assert!(!has(&a, "-sn"));
    assert!(has_pair(&a, "-metadata:s:s:0", "language=fre"));
    assert!(has_pair(&a, "-c:s:0", "copy"));
}

#[test]
fn no_selected_subtitle_disables_subtitles_with_sn() {
    for sub_langs in [vec![], vec![s("ger")]] {
        let mut job = base_job();
        job.sub_langs = sub_langs.clone();
        job.default_sub_lang = s("fre"); // sans piste de sortie, rien à marquer
        let a = args_of(&job);

        assert!(has(&a, "-sn"), "sub_langs={sub_langs:?} : -sn attendu : {a:?}");
        assert!(!maps(&a).contains(&"0:4") && !maps(&a).contains(&"0:5"));
        assert!(!has(&a, "-c:s:0"));
        assert!(!a.iter().any(|x| x.starts_with("-disposition:s")));
    }
}

#[test]
fn subtitle_rule_resolution_prefers_stream_index_then_source_codec() {
    let mut job = base_job();
    job.audio_langs = vec![s("jpn")];
    job.sub_langs = vec![s("fre"), s("eng")];
    // piste 4 (subrip) : pas de règle par index → règle du codec "subrip"
    // piste 5 (ass)    : règle par index "5" (copy) > règle du codec "ass" (convert)
    job.stream_subtitle_rules.insert(s("subrip"), sub_rule("convert", "ass"));
    job.stream_subtitle_rules.insert(s("ass"), sub_rule("convert", "mov_text"));
    job.stream_subtitle_rules.insert(s("5"), sub_rule("copy", "srt"));
    let a = args_of(&job);

    assert!(has_pair(&a, "-c:s:0", "ass"), "{a:?}");
    assert!(has_pair(&a, "-c:s:1", "copy"), "{a:?}");
}

#[test]
fn subtitle_convert_maps_target_codec_to_ffmpeg_encoder() {
    let mut job = base_job();
    job.audio_langs = vec![s("jpn")];
    job.sub_langs = vec![s("fre"), s("eng")];
    job.stream_subtitle_rules.insert(s("4"), sub_rule("convert", "srt")); // → encodeur « subrip »
    job.stream_subtitle_rules.insert(s("5"), sub_rule("convert", "mov_text"));
    let a = args_of(&job);

    assert!(has_pair(&a, "-c:s:0", "subrip"), "{a:?}");
    assert!(has_pair(&a, "-c:s:1", "mov_text"));
}

#[test]
fn subtitle_overrides_change_selection_and_language_tag() {
    let mut job = base_job();
    job.audio_langs = vec![s("jpn")];
    job.sub_langs = vec![s("jpn")];
    job.sub_overrides.insert(s("5"), s("jpn")); // ST eng → jpn : gardé
    let a = args_of(&job);

    assert_eq!(maps(&a), vec!["0:v:0", "0:1", "0:5"], "{a:?}");
    assert!(has_pair(&a, "-metadata:s:s:0", "language=jpn"));
}

// ─── Sous-titres externes ────────────────────────────────────────────────────

#[test]
fn external_subtitles_are_mapped_from_their_own_input_and_indexed_after_internal_ones() {
    let mut job = base_job();
    job.audio_langs = vec![s("jpn")];
    job.sub_langs = vec![s("fre")]; // interne → sortie s:0
    job.external_subs = vec![
        ext_sub("/in/Movie.eng.ass", "eng", "Full", "ass"), // input 1 → sortie s:1
        ext_sub("/in/Movie.ger.srt", "ger", "", "subrip"),  // input 2 → sortie s:2
    ];
    let a = args_of(&job);

    assert_eq!(maps(&a), vec!["0:v:0", "0:1", "0:4", "1:s:0", "2:s:0"], "{a:?}");

    assert!(has_pair(&a, "-c:s:0", "copy"));

    assert!(has_pair(&a, "-metadata:s:s:1", "language=eng"));
    assert!(has_pair(&a, "-metadata:s:s:1", "title=Full"));
    assert!(has_pair(&a, "-c:s:1", "ass"));

    assert!(has_pair(&a, "-metadata:s:s:2", "language=ger"));
    assert!(has_pair(&a, "-c:s:2", "subrip"));
    // titre vide → seul le tag langue est posé
    assert_eq!(count(&a, "-metadata:s:s:2"), 1, "{a:?}");
}

#[test]
fn external_subtitles_alone_do_not_trigger_sn() {
    let mut job = base_job();
    job.audio_langs = vec![s("jpn")];
    job.external_subs = vec![ext_sub("/in/Movie.eng.srt", "eng", "", "subrip")];
    let a = args_of(&job);

    assert!(!has(&a, "-sn"), "{a:?}");
    assert_eq!(maps(&a), vec!["0:v:0", "0:1", "1:s:0"]);
    assert!(has_pair(&a, "-metadata:s:s:0", "language=eng"));
    assert!(has_pair(&a, "-c:s:0", "subrip"));
}

// ─── Décalage de synchronisation (-itsoffset) ────────────────────────────────

fn ext_sub_offset(path: &str, offset_ms: i64) -> ExternalSubtitleTrack {
    let mut e = ext_sub(path, "eng", "", "subrip");
    e.offset_ms = offset_ms;
    e
}

#[test]
fn format_offset_secs_uses_exact_decimal_seconds() {
    assert_eq!(format_offset_secs(1500), "1.500");
    assert_eq!(format_offset_secs(-250), "-0.250");
    assert_eq!(format_offset_secs(5), "0.005");
    assert_eq!(format_offset_secs(-5), "-0.005");
    assert_eq!(format_offset_secs(60_000), "60.000");
    assert_eq!(format_offset_secs(-3_723_456), "-3723.456");
    assert_eq!(format_offset_secs(i64::MIN), "-9223372036854775.808");
}

#[test]
fn no_offset_means_no_itsoffset() {
    let mut job = base_job();
    job.external_subs = vec![ext_sub("/in/Movie.eng.srt", "eng", "", "subrip")];
    let a = args_of(&job);
    assert!(!has(&a, "-itsoffset"), "{a:?}");
}

#[test]
fn offset_is_placed_right_before_its_own_input() {
    let mut job = base_job();
    job.external_subs = vec![ext_sub_offset("/in/Movie.eng.srt", 1500)];
    let a = args_of(&job);

    // Option d'entrée : `-itsoffset 1.500 -i <sous-titre>` contigus.
    let pos = a.iter().position(|x| x == "-itsoffset").expect("-itsoffset absent");
    assert_eq!(a[pos + 1], "1.500");
    assert_eq!(a[pos + 2], "-i");
    assert_eq!(a[pos + 3], "/in/Movie.eng.srt");
    assert_eq!(count(&a, "-itsoffset"), 1, "{a:?}");

    // Le fichier principal n'est jamais décalé : il reste le premier `-i`.
    assert_eq!(a[0], "-i");
    assert_eq!(a[1], job.input_path);

    // Et il précède tous les -map (sinon FFmpeg l'interprète comme option de sortie).
    let first_map = a.iter().position(|x| x == "-map").unwrap();
    assert!(pos + 3 < first_map, "{a:?}");
}

#[test]
fn negative_offset_is_passed_as_is() {
    let mut job = base_job();
    job.external_subs = vec![ext_sub_offset("/in/Movie.eng.srt", -2250)];
    let a = args_of(&job);
    assert!(has_pair(&a, "-itsoffset", "-2.250"), "{a:?}");
}

#[test]
fn offsets_are_applied_per_track_and_do_not_shift_input_indexes() {
    let mut job = base_job();
    job.audio_langs = vec![s("jpn")];
    job.external_subs = vec![
        ext_sub_offset("/in/Movie.eng.srt", 0),   // input 1 : pas de décalage
        ext_sub_offset("/in/Movie.ger.srt", 800), // input 2 : décalée
    ];
    let a = args_of(&job);

    assert_eq!(count(&a, "-itsoffset"), 1, "{a:?}");
    let pos = a.iter().position(|x| x == "-itsoffset").unwrap();
    assert_eq!(a[pos + 3], "/in/Movie.ger.srt", "{a:?}");
    assert_eq!(inputs(&a), vec!["/in/Movie.mkv", "/in/Movie.eng.srt", "/in/Movie.ger.srt"]);
    // Les index d'input (donc les -map) restent ceux de l'ordre des -i.
    assert_eq!(maps(&a), vec!["0:v:0", "0:1", "1:s:0", "2:s:0"], "{a:?}");
}

#[test]
fn offset_defaults_to_zero_when_absent_from_json() {
    let t: ExternalSubtitleTrack = serde_json::from_str(
        r#"{ "path": "/in/a.srt", "language": "fre", "codec": "subrip" }"#,
    )
    .unwrap();
    assert_eq!(t.offset_ms, 0);
}

// ─── Disposition « par défaut » des sous-titres ──────────────────────────────

fn subtitle_default_job(default_sub_lang: &str) -> EncodeJob {
    let mut job = base_job();
    job.streams = vec![
        stream(0, "video", "hevc", "und", ""),
        stream(1, "audio", "eac3", "jpn", ""),
        stream(2, "subtitle", "subrip", "eng", ""),
        stream(3, "subtitle", "subrip", "fre", "Forced"),
        stream(4, "subtitle", "subrip", "fre", ""),
    ];
    job.audio_langs = vec![s("jpn")];
    job.sub_langs = vec![s("eng"), s("fre")];
    job.default_sub_lang = s(default_sub_lang);
    job
}

#[test]
fn default_subtitle_prefers_the_full_track_over_the_forced_one() {
    // Sortie : s:0 eng · s:1 fre (Forced) · s:2 fre (complet) → le complet gagne.
    let a = args_of(&subtitle_default_job("fre"));

    assert!(has_pair(&a, "-disposition:s:0", "-default"), "{a:?}");
    assert!(has_pair(&a, "-disposition:s:1", "-default"));
    assert!(has_pair(&a, "-disposition:s:2", "+default"));
}

#[test]
fn default_subtitle_none_clears_default_on_every_track() {
    let a = args_of(&subtitle_default_job("__none__"));

    for i in 0..3 {
        assert!(has_pair(&a, &format!("-disposition:s:{i}"), "-default"), "s:{i} : {a:?}");
    }
    assert!(!a.iter().any(|x| x == "+default"));
}

#[test]
fn default_subtitle_empty_leaves_source_flags_untouched() {
    let a = args_of(&subtitle_default_job(""));
    assert!(!a.iter().any(|x| x.starts_with("-disposition:s")), "{a:?}");
}

#[test]
fn default_subtitle_language_missing_from_output_changes_nothing() {
    let a = args_of(&subtitle_default_job("ger"));
    assert!(!a.iter().any(|x| x.starts_with("-disposition:s")), "{a:?}");
}

#[test]
fn default_subtitle_can_target_an_external_track() {
    let mut job = base_job();
    job.audio_langs = vec![s("jpn")];
    job.external_subs = vec![ext_sub("/in/Movie.eng.srt", "eng", "Full", "subrip")];
    job.default_sub_lang = s("eng");
    let a = args_of(&job);

    assert!(has_pair(&a, "-disposition:s:0", "+default"), "{a:?}");
}

// ═════════════════════════════════════════════════════════════════════════════
// Métadonnées de sortie : titre du fichier + mention « encodeur »
// ═════════════════════════════════════════════════════════════════════════════
//
// Comportements vérifiés sur FFmpeg 6.1 (voir la doc de `encoder_format_args`) :
//   - `-metadata title=` (vide) supprime le titre, `-metadata title=X` le remplace ;
//   - `-metadata encoder=…` au niveau FICHIER est réécrit par le muxer → la marque
//     « RenCodeX » passe par les tags de PISTE (`-metadata:s:<piste> encoder=RenCodeX`) ;
//   - `-fflags +bitexact` (option de SORTIE, donc après les `-i`) retire les numéros de version.

fn pos(a: &[String], flag: &str) -> usize {
    a.iter().position(|x| x == flag).unwrap_or_else(|| panic!("{flag} absent : {a:?}"))
}

/// Le tag `encoder` apparaît-il, sous quelque forme que ce soit, dans les métadonnées ?
fn mentions_encoder_tag(a: &[String]) -> bool {
    a.iter().any(|x| x.starts_with("encoder="))
}

fn rencodex_job() -> EncodeJob {
    let mut job = base_job();
    job.encoder_tag = s("rencodex");
    job
}

// ── Rétrocompatibilité : les défauts ne changent RIEN à la commande ──────────

#[test]
fn default_metadata_settings_leave_the_historical_command_untouched() {
    let a = args_of(&base_job());

    assert!(has_pair(&a, "-map_metadata", "0"), "{a:?}");
    assert!(has_pair(&a, "-map_chapters", "0"), "{a:?}");
    assert!(!a.iter().any(|x| x.starts_with("title=")), "titre inattendu : {a:?}");
    assert!(!mentions_encoder_tag(&a), "tag encodeur inattendu : {a:?}");
    assert!(!has(&a, "-fflags"), "{a:?}");
}

#[test]
fn unknown_metadata_modes_fall_back_to_the_defaults() {
    // Une valeur inconnue (ancienne config, fichier importé abîmé) ne doit jamais
    // écrire ou effacer quoi que ce soit.
    let mut job = base_job();
    job.title_mode = s("n'importe quoi");
    job.cleaned_title = s("Ne doit pas apparaître");
    job.encoder_tag = s("");
    let a = args_of(&job);

    assert!(!a.iter().any(|x| x.starts_with("title=")), "{a:?}");
    assert!(!mentions_encoder_tag(&a), "{a:?}");
    assert!(!has(&a, "-fflags"), "{a:?}");
}

// ── Titre ────────────────────────────────────────────────────────────────────

#[test]
fn title_keep_adds_no_title_argument() {
    let mut job = base_job();
    job.title_mode = s("keep");
    job.cleaned_title = s("Movie (2020)");
    let a = args_of(&job);

    assert!(!a.iter().any(|x| x.starts_with("title=")), "{a:?}");
}

#[test]
fn title_clear_removes_the_title_with_an_empty_value() {
    let mut job = base_job();
    job.title_mode = s("clear");
    let a = args_of(&job);

    assert!(has_pair(&a, "-metadata", "title="), "{a:?}");
    // Écrase la valeur reportée par `-map_metadata 0` → doit venir APRÈS.
    let meta = a.windows(2).position(|w| w[0] == "-metadata" && w[1] == "title=").unwrap();
    assert!(meta > pos(&a, "-map_metadata"), "{a:?}");
}

#[test]
fn title_cleaned_writes_the_cleaned_name() {
    let mut job = base_job();
    job.title_mode = s("cleaned");
    job.cleaned_title = s("Movie (2020) FRENCH 1080p");
    let a = args_of(&job);

    assert!(has_pair(&a, "-metadata", "title=Movie (2020) FRENCH 1080p"), "{a:?}");
}

#[test]
fn title_cleaned_ignores_the_numbered_suffix_of_the_output_path() {
    // Politique « numéroter » : le chemin devient « Movie (1).mkv », le titre reste propre.
    let mut job = base_job();
    job.output_path = s("/out/Movie (1).mkv");
    job.title_mode = s("cleaned");
    job.cleaned_title = s("Movie");
    let a = args_of(&job);

    assert!(has_pair(&a, "-metadata", "title=Movie"), "{a:?}");
    assert_eq!(a.last().unwrap(), "/out/Movie (1).mkv");
}

#[test]
fn title_cleaned_with_an_empty_name_never_clears_the_title() {
    for blank in ["", "   ", "\n\t"] {
        let mut job = base_job();
        job.title_mode = s("cleaned");
        job.cleaned_title = s(blank);
        let a = args_of(&job);
        assert!(!a.iter().any(|x| x.starts_with("title=")), "{blank:?} → {a:?}");
    }
}

#[test]
fn title_cleaned_strips_control_characters() {
    let mut job = base_job();
    job.title_mode = s("cleaned");
    job.cleaned_title = s("  Movie\n (2020)\t \r ");
    let a = args_of(&job);

    // contrôles retirés, espaces de bord rognés, espace interne conservé
    assert!(has_pair(&a, "-metadata", "title=Movie (2020)"), "{a:?}");
}

#[test]
fn title_modes_apply_to_mp4_and_to_video_copy() {
    for container in ["mkv", "mp4"] {
        for video_mode in ["encode", "copy"] {
            let mut job = base_job();
            job.container = s(container);
            job.video_mode = s(video_mode);
            job.title_mode = s("cleaned");
            job.cleaned_title = s("Film");
            let a = args_of(&job);
            assert!(has_pair(&a, "-metadata", "title=Film"), "{container}/{video_mode} : {a:?}");
        }
    }
}

// ── Mention « encodeur » ─────────────────────────────────────────────────────

#[test]
fn encoder_ffmpeg_adds_nothing() {
    let mut job = base_job();
    job.encoder_tag = s("ffmpeg");
    let a = args_of(&job);

    assert!(!mentions_encoder_tag(&a) && !has(&a, "-fflags"), "{a:?}");
}

#[test]
fn encoder_none_enables_bitexact_as_an_output_option() {
    let mut job = base_job();
    job.encoder_tag = s("none");
    let a = args_of(&job);

    assert!(has_pair(&a, "-fflags", "+bitexact"), "{a:?}");
    // Placé avant le `-i` il s'appliquerait à l'ENTRÉE et ne ferait rien en sortie.
    let last_input = a.iter().rposition(|x| x == "-i").unwrap();
    assert!(pos(&a, "-fflags") > last_input, "-fflags avant le dernier -i : {a:?}");
    assert!(pos(&a, "-fflags") < pos(&a, "-f"), "{a:?}");
    // « none » ne marque rien du tout.
    assert!(!mentions_encoder_tag(&a), "{a:?}");
}

#[test]
fn encoder_rencodex_brands_every_encoded_track_and_nothing_else() {
    let a = args_of(&rencodex_job());

    // vidéo ré-encodée + 2 pistes audio ré-encodées (règle par défaut : aac)
    assert!(has_pair(&a, "-metadata:s:v:0", "encoder=RenCodeX"), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:a:0", "encoder=RenCodeX"), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:a:1", "encoder=RenCodeX"), "{a:?}");
    assert_eq!(a.iter().filter(|x| x.as_str() == "encoder=RenCodeX").count(), 3, "{a:?}");

    // Le tag du FICHIER est réécrit par le muxer : on ne l'envoie pas (argument inerte).
    assert!(!has_pair(&a, "-metadata", "encoder=RenCodeX"), "{a:?}");
    assert!(!has(&a, "-fflags"), "{a:?}");
}

#[test]
fn encoder_rencodex_leaves_copied_tracks_alone() {
    let mut job = rencodex_job();
    job.video_mode = s("copy");
    job.stream_audio_rules.insert(s("1"), audio_rule("copy", "aac"));      // jpn : copie
    job.stream_audio_rules.insert(s("2"), audio_rule("reencode", "opus")); // fre : ré-encodé
    let a = args_of(&job);

    assert!(!has_pair(&a, "-metadata:s:v:0", "encoder=RenCodeX"), "vidéo copiée : {a:?}");
    assert!(!has_pair(&a, "-metadata:s:a:0", "encoder=RenCodeX"), "audio copié : {a:?}");
    assert!(has_pair(&a, "-metadata:s:a:1", "encoder=RenCodeX"), "{a:?}");
    // Les `language=` existants des pistes sont toujours là.
    assert!(has_pair(&a, "-metadata:s:a:0", "language=jpn"), "{a:?}");
}

#[test]
fn encoder_rencodex_uses_the_all_audio_selector_in_the_fallback() {
    // Aucune piste ne correspond aux langues → repli `-map 0:a` + `-c:a` global.
    let mut job = rencodex_job();
    job.audio_langs = vec![s("ger")];
    let (a, warning) = build_ffmpeg_args(&job);

    assert!(warning.is_some());
    assert!(has_pair(&a, "-metadata:s:a", "encoder=RenCodeX"), "{a:?}");
}

#[test]
fn encoder_rencodex_brands_converted_and_external_subtitles_only() {
    let mut job = rencodex_job();
    job.sub_langs = vec![s("fre"), s("eng")];
    job.stream_subtitle_rules.insert(s("4"), sub_rule("copy", "srt"));    // s:0 copié
    job.stream_subtitle_rules.insert(s("5"), sub_rule("convert", "srt")); // s:1 converti
    job.external_subs = vec![ext_sub("/in/Movie.ger.srt", "ger", "", "subrip")]; // s:2 externe
    let a = args_of(&job);

    assert!(!has_pair(&a, "-metadata:s:s:0", "encoder=RenCodeX"), "ST copié : {a:?}");
    assert!(has_pair(&a, "-metadata:s:s:1", "encoder=RenCodeX"), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:s:2", "encoder=RenCodeX"), "{a:?}");
}

#[test]
fn metadata_arguments_stay_before_the_output_options_and_the_output_path() {
    let mut job = rencodex_job();
    job.title_mode = s("cleaned");
    job.cleaned_title = s("Film");
    job.encoder_tag = s("none");
    let a = args_of(&job);

    assert_eq!(a.last().unwrap(), "/out/Movie.mkv");
    assert_eq!(a[a.len() - 2], "-y");
    assert!(has_pair(&a, "-fflags", "+bitexact"), "{a:?}");
    assert!(has_pair(&a, "-metadata", "title=Film"), "{a:?}");
    assert!(pos(&a, "-fflags") < pos(&a, "-f") && pos(&a, "-f") < pos(&a, "-progress"), "{a:?}");
}

#[test]
fn metadata_settings_do_not_disturb_the_track_selection() {
    let mut job = rencodex_job();
    job.title_mode = s("clear");
    let with = args_of(&job);
    let without = args_of(&base_job());

    assert_eq!(maps(&with), maps(&without));
}

// ── Fonctions pures ──────────────────────────────────────────────────────────

#[test]
fn title_metadata_args_table() {
    let cases: [(&str, &str, Vec<&str>); 7] = [
        ("keep", "Film", vec![]),
        ("clear", "Film", vec!["-metadata", "title="]),
        ("cleaned", "Film", vec!["-metadata", "title=Film"]),
        ("cleaned", "", vec![]),
        ("cleaned", "  Film  ", vec!["-metadata", "title=Film"]),
        ("", "Film", vec![]),
        ("CLEAR", "Film", vec![]), // sensible à la casse : une valeur hors contrat ne fait rien
    ];
    for (mode, title, expected) in cases {
        assert_eq!(title_metadata_args(mode, title), expected, "{mode:?} / {title:?}");
    }
}

#[test]
fn title_with_equals_sign_and_quotes_is_a_single_argument() {
    // Aucun shell : la valeur est un argument unique, `=` et guillemets compris.
    let v = title_metadata_args("cleaned", "A=B \"C\" 'D'");
    assert_eq!(v, vec!["-metadata".to_string(), "title=A=B \"C\" 'D'".to_string()]);
}

#[test]
fn encoder_helpers_table() {
    assert!(encoder_format_args("ffmpeg").is_empty());
    assert!(encoder_format_args("rencodex").is_empty());
    assert!(encoder_format_args("").is_empty());
    assert_eq!(encoder_format_args("none"), vec!["-fflags", "+bitexact"]);

    assert!(encoder_stream_args("ffmpeg", "v:0").is_empty());
    assert!(encoder_stream_args("none", "v:0").is_empty());
    assert_eq!(
        encoder_stream_args("rencodex", "a:1"),
        vec!["-metadata:s:a:1", "encoder=RenCodeX"]
    );
}

#[test]
fn sanitize_metadata_text_keeps_unicode_and_inner_spaces() {
    assert_eq!(sanitize_metadata_text("  Amélie — 2001 \u{1F3AC}\n"), "Amélie — 2001 \u{1F3AC}");
    assert_eq!(sanitize_metadata_text("a\u{0}b"), "ab");
    assert_eq!(sanitize_metadata_text(""), "");
}

// ── Persistance / rétrocompatibilité des anciens JSON ────────────────────────

#[test]
fn legacy_encoding_prefs_load_with_the_historical_defaults() {
    let p: EncodingPrefs = serde_json::from_str("{}").unwrap();
    assert_eq!(p.title_mode, "keep");
    assert_eq!(p.encoder_tag, "ffmpeg");
    assert_eq!(EncodingPrefs::default().title_mode, "keep");
    assert_eq!(EncodingPrefs::default().encoder_tag, "ffmpeg");
}

#[test]
fn encoding_prefs_round_trip_the_metadata_settings() {
    let p: EncodingPrefs =
        serde_json::from_str(r#"{"title_mode":"cleaned","encoder_tag":"rencodex"}"#).unwrap();
    let back: EncodingPrefs = serde_json::from_str(&serde_json::to_string(&p).unwrap()).unwrap();
    assert_eq!(back.title_mode, "cleaned");
    assert_eq!(back.encoder_tag, "rencodex");
}

// ═════════════════════════════════════════════════════════════════════════════
// Titres des pistes audio et chapitres
// ═════════════════════════════════════════════════════════════════════════════

/// Piste audio avec nombre de canaux (pour « Normaliser »).
fn audio_ch(index: u32, codec: &str, lang: &str, title: &str, channels: Option<u32>) -> StreamInfo {
    let mut st = stream(index, "audio", codec, lang, title);
    st.channels = channels;
    st
}

/// 0 vidéo · 1 audio jpn stéréo « Japanese Stereo » · 2 audio fre 5.1 « VFF 5.1 »
fn channel_streams() -> Vec<StreamInfo> {
    vec![
        stream(0, "video", "hevc", "und", ""),
        audio_ch(1, "eac3", "jpn", "Japanese Stereo", Some(2)),
        audio_ch(2, "ac3", "fre", "VFF 5.1", Some(6)),
    ]
}

fn title_job(mode: &str) -> EncodeJob {
    let mut job = base_job();
    job.streams = channel_streams();
    job.track_title_mode = s(mode);
    job
}

/// Valeurs `title=…` des pistes AUDIO (`-metadata:s:a:N`), dans l'ordre d'apparition.
fn audio_titles(a: &[String]) -> Vec<(String, String)> {
    a.windows(2)
        .filter(|w| w[0].starts_with("-metadata:s:a") && w[1].starts_with("title="))
        .map(|w| (w[0].clone(), w[1].clone()))
        .collect()
}

// ── Rétrocompatibilité ───────────────────────────────────────────────────────

#[test]
fn default_track_title_and_chapters_settings_leave_the_command_untouched() {
    let a = args_of(&base_job());

    assert!(audio_titles(&a).is_empty(), "titre de piste inattendu : {a:?}");
    assert!(has_pair(&a, "-map_chapters", "0"), "{a:?}");
    assert_eq!(count(&a, "-map_chapters"), 1, "{a:?}");
}

#[test]
fn unknown_track_title_and_chapters_modes_fall_back_to_the_defaults() {
    // Valeur hors contrat (ancienne config, fichier importé abîmé) : ni effacement, ni
    // réécriture, ni suppression des chapitres.
    let mut job = title_job("n'importe quoi");
    job.chapters_mode = s("REMOVE"); // sensible à la casse
    let a = args_of(&job);

    assert!(audio_titles(&a).is_empty(), "{a:?}");
    assert!(has_pair(&a, "-map_chapters", "0"), "{a:?}");
}

// ── Titres des pistes : Conserver ────────────────────────────────────────────

#[test]
fn track_title_keep_adds_no_title_argument() {
    let a = args_of(&title_job("keep"));

    assert!(audio_titles(&a).is_empty(), "{a:?}");
}

// ── Titres des pistes : Effacer ──────────────────────────────────────────────

#[test]
fn track_title_clear_empties_the_title_of_every_output_audio_track() {
    let a = args_of(&title_job("clear"));

    // Valeur vide = tag supprimé (même mécanisme que le titre du fichier).
    assert!(has_pair(&a, "-metadata:s:a:0", "title="), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:a:1", "title="), "{a:?}");
    assert_eq!(audio_titles(&a).len(), 2, "{a:?}");
    // Les langues restent écrites.
    assert!(has_pair(&a, "-metadata:s:a:0", "language=jpn"), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:a:1", "language=fre"), "{a:?}");
}

#[test]
fn track_title_clear_only_targets_the_selected_audio_tracks() {
    // Seule la piste fre est gardée : un seul `-metadata:s:a:0`, jamais d'index orphelin.
    let mut job = title_job("clear");
    job.audio_langs = vec![s("fre")];
    let a = args_of(&job);

    assert_eq!(audio_titles(&a), vec![(s("-metadata:s:a:0"), s("title="))], "{a:?}");
}

#[test]
fn track_title_clear_never_touches_subtitle_titles() {
    let mut job = title_job("clear");
    job.streams.push(stream(3, "subtitle", "subrip", "fre", "Forced"));
    job.sub_langs = vec![s("fre")];
    job.external_subs = vec![ext_sub("/in/Movie.eng.ass", "eng", "English", "ass")];
    let a = args_of(&job);

    // Seuls les `-metadata:s:a:` sont concernés ; le titre du ST externe est conservé.
    assert!(a.windows(2).all(|w| !(w[0].starts_with("-metadata:s:s") && w[1] == "title=")), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:s:1", "title=English"), "{a:?}");
}

// ── Titres des pistes : Normaliser ───────────────────────────────────────────

#[test]
fn track_title_normalize_writes_language_and_channel_layout() {
    let a = args_of(&title_job("normalize"));

    assert!(has_pair(&a, "-metadata:s:a:0", "title=Japonais 2.0"), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:a:1", "title=Français 5.1"), "{a:?}");
    assert_eq!(audio_titles(&a).len(), 2, "{a:?}");
}

#[test]
fn track_title_normalize_uses_the_effective_language_after_override() {
    // Piste « und » rattachée à « eng » par l'utilisateur → le titre suit la langue effective.
    let mut job = title_job("normalize");
    job.streams[2] = audio_ch(2, "ac3", "und", "Track 2", Some(6));
    job.audio_overrides.insert(s("2"), s("eng"));
    job.audio_langs = vec![s("jpn"), s("eng")];
    let a = args_of(&job);

    assert!(has_pair(&a, "-metadata:s:a:1", "language=eng"), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:a:1", "title=Anglais 5.1"), "{a:?}");
}

#[test]
fn track_title_normalize_without_channel_count_writes_the_language_only() {
    // Analyse ancienne (file d'attente persistée) : pas de `channels`.
    let mut job = title_job("normalize");
    job.streams[2].channels = None;
    let a = args_of(&job);

    assert!(has_pair(&a, "-metadata:s:a:1", "title=Français"), "{a:?}");
}

#[test]
fn track_title_normalize_keeps_the_source_title_when_the_language_is_unknown() {
    // « und » sans surcharge : on n'invente pas de libellé, aucun argument n'est écrit.
    let mut job = title_job("normalize");
    job.streams[1] = audio_ch(1, "eac3", "und", "Original title", Some(2));
    job.audio_langs = vec![s("und"), s("fre")];
    let a = args_of(&job);

    assert!(!has_pair(&a, "-metadata:s:a:0", "title=Inconnu 2.0"), "{a:?}");
    assert_eq!(audio_titles(&a), vec![(s("-metadata:s:a:1"), s("title=Français 5.1"))], "{a:?}");
}

#[test]
fn track_titles_apply_to_copied_and_reencoded_tracks_in_mkv_and_mp4() {
    for container in ["mkv", "mp4"] {
        let mut job = title_job("normalize");
        job.container = s(container);
        job.stream_audio_rules.insert(s("1"), audio_rule("copy", "aac"));
        job.stream_audio_rules.insert(s("2"), audio_rule("reencode", "opus"));
        let a = args_of(&job);

        assert!(has_pair(&a, "-metadata:s:a:0", "title=Japonais 2.0"), "{container} : {a:?}");
        assert!(has_pair(&a, "-metadata:s:a:1", "title=Français 5.1"), "{container} : {a:?}");
    }
}

#[test]
fn track_titles_apply_with_video_copy() {
    let mut job = title_job("clear");
    job.video_mode = s("copy");
    let a = args_of(&job);

    assert!(has_pair(&a, "-metadata:s:a:0", "title="), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:a:1", "title="), "{a:?}");
}

#[test]
fn track_titles_in_the_fallback_follow_the_source_audio_order() {
    // Aucune piste ne correspond (ger) → `-map 0:a` : TOUTES les pistes audio sont mappées,
    // dans l'ordre de la source, donc leur rang de sortie est connu.
    let mut job = title_job("normalize");
    job.audio_langs = vec![s("ger")];
    let (a, warning) = build_ffmpeg_args(&job);

    assert!(warning.is_some());
    assert!(has_pair(&a, "-metadata:s:a:0", "title=Japonais 2.0"), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:a:1", "title=Français 5.1"), "{a:?}");

    let mut job = title_job("clear");
    job.audio_langs = vec![s("ger")];
    let (a, _) = build_ffmpeg_args(&job);
    assert_eq!(audio_titles(&a).len(), 2, "{a:?}");
}

#[test]
fn track_titles_do_not_disturb_the_track_selection_nor_the_default_audio_flag() {
    let mut keep = title_job("keep");
    keep.default_audio = default_audio_pick("fre");
    let mut clear = title_job("normalize");
    clear.default_audio = default_audio_pick("fre");
    let (k, c) = (args_of(&keep), args_of(&clear));

    assert_eq!(maps(&k), maps(&c));
    // La règle « audio par défaut » juge la piste sur son titre D'ORIGINE, pas sur le titre réécrit.
    assert!(has_pair(&c, "-disposition:a:0", "-default"), "{c:?}");
    assert!(has_pair(&c, "-disposition:a:1", "+default"), "{c:?}");
    assert_eq!(
        k.iter().filter(|x| x.starts_with("-disposition:a:")).count(),
        c.iter().filter(|x| x.starts_with("-disposition:a:")).count()
    );
}

#[test]
fn track_titles_stay_before_the_output_options_and_the_output_path() {
    let a = args_of(&title_job("normalize"));

    assert_eq!(a.last().unwrap(), "/out/Movie.mkv");
    let first_title = a.iter().position(|x| x == "title=Japonais 2.0").unwrap();
    let last_input = a.iter().rposition(|x| x == "-i").unwrap();
    assert!(first_title > last_input, "{a:?}");
    assert!(first_title < pos(&a, "-f"), "{a:?}");
}

#[test]
fn track_title_with_non_ascii_text_is_a_single_argument() {
    let a = args_of(&title_job("normalize"));

    assert!(a.contains(&s("title=Français 5.1")), "{a:?}");
}

// ── Chapitres ────────────────────────────────────────────────────────────────

#[test]
fn chapters_keep_maps_the_source_chapters() {
    let mut job = base_job();
    job.chapters_mode = s("keep");
    let a = args_of(&job);

    assert!(has_pair(&a, "-map_chapters", "0"), "{a:?}");
}

#[test]
fn chapters_remove_drops_every_chapter_but_keeps_the_other_metadata() {
    let mut job = base_job();
    job.chapters_mode = s("remove");
    let a = args_of(&job);

    assert!(has_pair(&a, "-map_chapters", "-1"), "{a:?}");
    assert!(!has_pair(&a, "-map_chapters", "0"), "{a:?}");
    assert_eq!(count(&a, "-map_chapters"), 1, "{a:?}");
    // Les métadonnées globales restent reportées.
    assert!(has_pair(&a, "-map_metadata", "0"), "{a:?}");
}

#[test]
fn chapters_remove_applies_to_mp4_and_to_video_copy() {
    for container in ["mkv", "mp4"] {
        for video_mode in ["encode", "copy"] {
            let mut job = base_job();
            job.container = s(container);
            job.video_mode = s(video_mode);
            job.chapters_mode = s("remove");
            let a = args_of(&job);
            assert!(has_pair(&a, "-map_chapters", "-1"), "{container}/{video_mode} : {a:?}");
        }
    }
}

#[test]
fn chapters_remove_does_not_disturb_the_track_selection() {
    let mut removed = base_job();
    removed.chapters_mode = s("remove");

    assert_eq!(maps(&args_of(&removed)), maps(&args_of(&base_job())));
}

#[test]
fn chapters_flag_is_an_output_option_after_the_inputs() {
    let mut job = base_job();
    job.chapters_mode = s("remove");
    let a = args_of(&job);

    let last_input = a.iter().rposition(|x| x == "-i").unwrap();
    assert!(pos(&a, "-map_chapters") > last_input, "{a:?}");
    assert!(pos(&a, "-map_chapters") < pos(&a, "-f"), "{a:?}");
}

#[test]
fn track_titles_and_chapters_combine_with_the_file_title_and_encoder_settings() {
    let mut job = title_job("normalize");
    job.chapters_mode = s("remove");
    job.title_mode = s("cleaned");
    job.cleaned_title = s("Film");
    job.encoder_tag = s("rencodex");
    let a = args_of(&job);

    assert!(has_pair(&a, "-metadata", "title=Film"), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:a:0", "title=Japonais 2.0"), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:a:0", "encoder=RenCodeX"), "{a:?}");
    assert!(has_pair(&a, "-map_chapters", "-1"), "{a:?}");
}

// ── Fonctions pures ──────────────────────────────────────────────────────────

#[test]
fn channel_layout_label_table() {
    let cases: [(u32, Option<&str>); 11] = [
        (0, None), (1, Some("1.0")), (2, Some("2.0")), (3, Some("2.1")), (4, Some("4.0")),
        (5, Some("5.0")), (6, Some("5.1")), (7, Some("6.1")), (8, Some("7.1")),
        (9, None), (24, None),
    ];
    for (ch, expected) in cases {
        assert_eq!(channel_layout_label(ch), expected, "{ch} canaux");
    }
}

#[test]
fn normalized_audio_title_table() {
    let cases: [(&str, Option<u32>, Option<&str>); 9] = [
        ("fre", Some(6), Some("Français 5.1")),
        ("eng", Some(2), Some("Anglais 2.0")),
        ("jpn", Some(8), Some("Japonais 7.1")),
        ("fre", None, Some("Français")),
        ("fre", Some(0), Some("Français")),
        ("fre", Some(12), Some("Français")),
        ("und", Some(6), None),
        ("swe", Some(2), None), // hors table : jamais « Inconnu »
        ("", Some(2), None),
    ];
    for (lang, ch, expected) in cases {
        assert_eq!(normalized_audio_title(lang, ch).as_deref(), expected, "{lang:?} / {ch:?}");
    }
}

#[test]
fn audio_title_args_table() {
    let none: Vec<String> = vec![];
    assert_eq!(audio_title_args("keep", "a:0", "fre", Some(6)), none);
    assert_eq!(audio_title_args("", "a:0", "fre", Some(6)), none);
    assert_eq!(audio_title_args("NORMALIZE", "a:0", "fre", Some(6)), none); // sensible à la casse
    assert_eq!(audio_title_args("clear", "a:2", "fre", Some(6)), vec!["-metadata:s:a:2", "title="]);
    assert_eq!(
        audio_title_args("normalize", "a:1", "fre", Some(6)),
        vec!["-metadata:s:a:1", "title=Français 5.1"]
    );
    assert_eq!(audio_title_args("normalize", "a:1", "und", Some(6)), none);
    // Le sélecteur « a » (toutes les pistes audio) est accepté tel quel.
    assert_eq!(audio_title_args("clear", "a", "fre", None), vec!["-metadata:s:a", "title="]);
}

#[test]
fn chapters_map_value_table() {
    assert_eq!(chapters_map_value("keep"), "0");
    assert_eq!(chapters_map_value("remove"), "-1");
    assert_eq!(chapters_map_value(""), "0");
    assert_eq!(chapters_map_value("Remove"), "0");
    assert_eq!(chapters_map_value("none"), "0");
}

// ── Persistance / rétrocompatibilité des anciens JSON ────────────────────────

#[test]
fn legacy_encoding_prefs_load_with_the_historical_track_title_and_chapter_defaults() {
    let p: EncodingPrefs = serde_json::from_str("{}").unwrap();
    assert_eq!(p.track_title_mode, "keep");
    assert_eq!(p.chapters_mode, "keep");
    assert_eq!(EncodingPrefs::default().track_title_mode, "keep");
    assert_eq!(EncodingPrefs::default().chapters_mode, "keep");
}

#[test]
fn encoding_prefs_round_trip_the_track_title_and_chapter_settings() {
    let p: EncodingPrefs =
        serde_json::from_str(r#"{"track_title_mode":"normalize","chapters_mode":"remove"}"#).unwrap();
    let back: EncodingPrefs = serde_json::from_str(&serde_json::to_string(&p).unwrap()).unwrap();
    assert_eq!(back.track_title_mode, "normalize");
    assert_eq!(back.chapters_mode, "remove");
}

#[test]
fn stream_info_channels_is_optional_and_not_serialized_when_absent() {
    let old: StreamInfo = serde_json::from_str(
        r#"{"index":1,"codec_type":"audio","codec_name":"ac3","language":"fre","width":null,"height":null}"#,
    )
    .unwrap();
    assert_eq!(old.channels, None);
    assert!(serde_json::to_value(&old).unwrap().get("channels").is_none());

    let with: StreamInfo = serde_json::from_str(
        r#"{"index":1,"codec_type":"audio","codec_name":"ac3","language":"fre","channels":6}"#,
    )
    .unwrap();
    assert_eq!(with.channels, Some(6));
    assert_eq!(serde_json::to_value(&with).unwrap()["channels"], 6);
}

// ═════════════════════════════════════════════════════════════════════════════
// Écart connu
// ═════════════════════════════════════════════════════════════════════════════

/// `media/ffmpeg_args.rs` (`default_subtitle_rule`) documente « copier, ou convertir selon le container si
/// non spécifié » et prépare `mov_text` pour le MP4, mais l'action est codée en
/// dur à `"copy"` : `target_codec` n'est donc jamais utilisé. Sans règle
/// explicite, un ST subrip/ass serait copié tel quel dans un MP4.
///
/// En pratique le front envoie toujours une règle par piste (voir `buildJob` dans
/// `encoding.store.svelte.ts`), donc le chemin n'est pas atteint via l'UI. Test
/// ignoré : à activer une fois l'intention tranchée (corriger le code ou le
/// commentaire).
#[test]
fn mp4_without_explicit_rule_converts_subtitles_to_mov_text() {
    let mut job = base_job();
    job.container = s("mp4");
    job.audio_langs = vec![s("jpn")];
    job.sub_langs = vec![s("fre")];
    let a = args_of(&job);

    assert!(has_pair(&a, "-c:s:0", "mov_text"), "{a:?}");
}

// ── Tags globaux (`-map_metadata`) ───────────────────────────────────────────

#[test]
fn metadata_keep_is_the_historical_default() {
    let a = args_of(&base_job());

    assert!(has_pair(&a, "-map_metadata", "0"), "{a:?}");
    assert_eq!(count(&a, "-map_metadata"), 1, "{a:?}");
    assert!(!has(&a, "-metadata"), "aucun tag de fichier écrit : {a:?}");
}

#[test]
fn metadata_clear_drops_the_global_tags_only() {
    let mut job = base_job();
    job.metadata_mode = s("clear");
    job.source_title = s("Titre source"); // ignoré en mode « clear »
    let a = args_of(&job);

    assert!(has_pair(&a, "-map_metadata:g", "-1"), "{a:?}");
    assert!(!has(&a, "-map_metadata"), "pas de `-map_metadata` nu : il effacerait aussi les tags de piste : {a:?}");
    assert_eq!(count(&a, "-map_metadata:g"), 1, "{a:?}");
    assert!(!has(&a, "-metadata"), "{a:?}");
    // Chapitres indépendants des tags globaux.
    assert!(has_pair(&a, "-map_chapters", "0"), "{a:?}");
}

#[test]
fn metadata_title_only_rewrites_the_source_title() {
    let mut job = base_job();
    job.metadata_mode = s("title_only");
    job.source_title = s("  Mon film\n ");
    let a = args_of(&job);

    assert!(has_pair(&a, "-map_metadata:g", "-1"), "{a:?}");
    assert!(has_pair(&a, "-metadata", "title=Mon film"), "{a:?}");
    assert_eq!(count(&a, "-metadata"), 1, "{a:?}");
}

#[test]
fn metadata_title_only_without_a_source_title_writes_nothing() {
    let mut job = base_job();
    job.metadata_mode = s("title_only");
    job.source_title = s("   ");
    let a = args_of(&job);

    assert!(has_pair(&a, "-map_metadata:g", "-1"), "{a:?}");
    assert!(!has(&a, "-metadata"), "{a:?}");
}

#[test]
fn metadata_title_only_yields_to_an_explicit_output_title() {
    for (title_mode, expected) in [("cleaned", Some("title=Nom nettoyé")), ("clear", Some("title="))] {
        let mut job = base_job();
        job.metadata_mode = s("title_only");
        job.source_title = s("Titre source");
        job.title_mode = s(title_mode);
        job.cleaned_title = s("Nom nettoyé");
        let a = args_of(&job);

        let titles: Vec<&str> = a
            .windows(2)
            .filter(|w| w[0] == "-metadata" && w[1].starts_with("title="))
            .map(|w| w[1].as_str())
            .collect();
        assert_eq!(titles, vec![expected.unwrap()], "{title_mode} : {a:?}");
    }
}

#[test]
fn metadata_title_only_falls_back_to_the_source_title_when_the_cleaned_name_is_empty() {
    let mut job = base_job();
    job.metadata_mode = s("title_only");
    job.source_title = s("Titre source");
    job.title_mode = s("cleaned");
    job.cleaned_title = s("  ");
    let a = args_of(&job);

    assert!(has_pair(&a, "-metadata", "title=Titre source"), "{a:?}");
}

#[test]
fn metadata_mode_does_not_touch_stream_metadata_or_the_track_selection() {
    let mut job = title_job("normalize");
    job.encoder_tag = s("rencodex");
    let reference = args_of(&job);

    job.metadata_mode = s("clear");
    let cleared = args_of(&job);

    assert_eq!(maps(&cleared), maps(&reference));
    assert_eq!(audio_titles(&cleared), audio_titles(&reference));
    assert!(has_pair(&cleared, "-metadata:s:a:0", "encoder=RenCodeX"), "{cleared:?}");
}

#[test]
fn metadata_flags_are_output_options_after_the_inputs() {
    let mut job = base_job();
    job.metadata_mode = s("title_only");
    job.source_title = s("T");
    let a = args_of(&job);

    let last_input = a.iter().rposition(|x| x == "-i").unwrap();
    assert!(pos(&a, "-map_metadata:g") > last_input, "{a:?}");
    assert!(pos(&a, "-map_metadata:g") < pos(&a, "-f"), "{a:?}");
    assert!(pos(&a, "-metadata") < pos(&a, "-f"), "{a:?}");
}

#[test]
fn metadata_map_args_pure_function() {
    let keep = vec![s("-map_metadata"), s("0")];
    let clear = vec![s("-map_metadata:g"), s("-1")];
    assert_eq!(metadata_map_args("keep"), keep);
    assert_eq!(metadata_map_args("clear"), clear);
    assert_eq!(metadata_map_args("title_only"), clear);
    // Inconnu / casse différente : jamais de perte surprise.
    assert_eq!(metadata_map_args("CLEAR"), keep);
    assert_eq!(metadata_map_args(""), keep);
    assert_eq!(metadata_map_args("none"), keep);
}

#[test]
fn kept_source_title_args_pure_function() {
    assert_eq!(kept_source_title_args("title_only", "Film"), vec![s("-metadata"), s("title=Film")]);
    assert!(kept_source_title_args("title_only", "").is_empty());
    assert!(kept_source_title_args("keep", "Film").is_empty());
    assert!(kept_source_title_args("clear", "Film").is_empty());
    // Caractères de contrôle retirés (même normalisation que le titre nettoyé).
    assert_eq!(kept_source_title_args("title_only", "A\u{0007}B")[1], "title=AB");
}

// ── Pièces jointes (`-map 0:t?`) ─────────────────────────────────────────────

#[test]
fn attachments_remove_is_the_historical_default() {
    let a = args_of(&base_job());

    assert!(!maps(&a).iter().any(|m| m.contains(":t")), "{a:?}");
}

#[test]
fn attachments_keep_maps_the_optional_attachment_streams_in_mkv() {
    let mut job = base_job();
    job.attachments_mode = s("keep");
    let a = args_of(&job);

    assert!(has_pair(&a, "-map", "0:t?"), "{a:?}");
    assert_eq!(count(&a, "0:t?"), 1, "{a:?}");
}

#[test]
fn attachments_keep_is_ignored_in_mp4() {
    let mut job = base_job();
    job.container = s("mp4");
    job.attachments_mode = s("keep");
    let a = args_of(&job);

    assert!(!a.iter().any(|x| x == "0:t?"), "MP4 ne supporte pas les pièces jointes : {a:?}");
}

#[test]
fn attachments_keep_applies_to_video_copy_and_encode() {
    for video_mode in ["encode", "copy"] {
        let mut job = base_job();
        job.video_mode = s(video_mode);
        job.attachments_mode = s("keep");
        let a = args_of(&job);
        assert!(has_pair(&a, "-map", "0:t?"), "{video_mode} : {a:?}");
    }
}

#[test]
fn attachments_keep_does_not_shift_the_other_maps() {
    let mut job = base_job();
    job.external_subs = vec![ExternalSubtitleTrack {
        path: s("/in/Movie.eng.srt"),
        language: s("eng"),
        title: s("English"),
        codec: s("subrip"),
        offset_ms: 0,
    }];
    let without = args_of(&job);
    job.attachments_mode = s("keep");
    let with = args_of(&job);

    let mut expected: Vec<&str> = maps(&without);
    expected.push("0:t?");
    assert_eq!(maps(&with), expected, "{with:?}");
    // La pièce jointe est mappée après les entrées, jamais avant un `-i`.
    let last_input = with.iter().rposition(|x| x == "-i").unwrap();
    assert!(pos(&with, "0:t?") > last_input, "{with:?}");
}

#[test]
fn attachments_map_args_pure_function() {
    assert_eq!(attachments_map_args("keep", "mkv"), vec![s("-map"), s("0:t?")]);
    assert!(attachments_map_args("keep", "mp4").is_empty());
    assert!(attachments_map_args("remove", "mkv").is_empty());
    // Inconnu : comportement historique (rien).
    assert!(attachments_map_args("KEEP", "mkv").is_empty());
    assert!(attachments_map_args("", "mkv").is_empty());
}

#[test]
fn metadata_and_attachments_combine_with_the_other_output_settings() {
    let mut job = title_job("normalize");
    job.chapters_mode = s("remove");
    job.metadata_mode = s("title_only");
    job.source_title = s("Film");
    job.attachments_mode = s("keep");
    job.encoder_tag = s("none");
    let a = args_of(&job);

    assert!(has_pair(&a, "-map_metadata:g", "-1"), "{a:?}");
    assert!(has_pair(&a, "-metadata", "title=Film"), "{a:?}");
    assert!(has_pair(&a, "-map_chapters", "-1"), "{a:?}");
    assert!(has_pair(&a, "-map", "0:t?"), "{a:?}");
    assert!(has_pair(&a, "-fflags", "+bitexact"), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:a:0", "title=Japonais 2.0"), "{a:?}");
}

// ── Persistance / rétrocompatibilité des préférences ─────────────────────────

#[test]
fn legacy_encoding_prefs_load_with_the_historical_metadata_and_attachment_defaults() {
    let p: EncodingPrefs = serde_json::from_str("{}").unwrap();
    assert_eq!(p.metadata_mode, "keep");
    assert_eq!(p.attachments_mode, "remove");
    assert_eq!(EncodingPrefs::default().metadata_mode, "keep");
    assert_eq!(EncodingPrefs::default().attachments_mode, "remove");
}

#[test]
fn encoding_prefs_round_trip_the_metadata_and_attachment_settings() {
    let p: EncodingPrefs =
        serde_json::from_str(r#"{"metadata_mode":"title_only","attachments_mode":"keep"}"#).unwrap();
    let back: EncodingPrefs = serde_json::from_str(&serde_json::to_string(&p).unwrap()).unwrap();
    assert_eq!(back.metadata_mode, "title_only");
    assert_eq!(back.attachments_mode, "keep");
}

// ═════════════════════════════════════════════════════════════════════════════
// Panneau « Pistes » : ordre, titres, drapeaux « défaut » / « forcé » par piste
// ═════════════════════════════════════════════════════════════════════════════
//
// Les règles automatiques restent maîtres tant que rien n'est corrigé à la main : un job sans
// `track_edits` ni ordre doit produire EXACTEMENT la commande d'avant. Les corrections manuelles
// passent ensuite après les règles, piste par piste.

fn edit(title: Option<&str>, default: Option<bool>, forced: Option<bool>) -> TrackEdit {
    TrackEdit { title: title.map(s), default, forced }
}

/// 0 vidéo · audio 1 jpn, 2 fre, 3 eng (commentaire) · ST 4 eng, 5 fre, 6 fre « Forced ».
fn tracks_job() -> EncodeJob {
    let mut job = base_job();
    job.streams = vec![
        stream(0, "video", "hevc", "und", ""),
        stream(1, "audio", "eac3", "jpn", ""),
        stream(2, "audio", "ac3", "fre", ""),
        stream(3, "audio", "aac", "eng", "Commentary"),
        stream(4, "subtitle", "subrip", "eng", ""),
        stream(5, "subtitle", "subrip", "fre", ""),
        stream(6, "subtitle", "subrip", "fre", "Forced"),
    ];
    job.audio_langs = vec![s("jpn"), s("fre"), s("eng")];
    job.sub_langs = vec![s("eng"), s("fre")];
    job
}

#[test]
fn without_track_edits_the_command_is_unchanged() {
    let plain = args_of(&tracks_job());
    let mut explicit = tracks_job();
    explicit.track_edits = HashMap::new();
    explicit.audio_order = vec![];
    explicit.sub_order = vec![];
    assert_eq!(plain, args_of(&explicit));
    assert_eq!(&maps(&plain)[1..], ["0:1", "0:2", "0:3", "0:4", "0:5", "0:6"]);
    assert!(!plain.iter().any(|x| x.starts_with("-disposition")), "{plain:?}");
}

#[test]
fn order_streams_puts_listed_tracks_first_then_the_rest_in_source_order() {
    let st = [
        stream(1, "audio", "ac3", "jpn", ""),
        stream(2, "audio", "ac3", "fre", ""),
        stream(3, "audio", "ac3", "eng", ""),
    ];
    let refs: Vec<&StreamInfo> = st.iter().collect();
    let idx = |v: Vec<&StreamInfo>| v.iter().map(|x| x.index).collect::<Vec<_>>();

    assert_eq!(idx(order_streams(refs.clone(), &[])), vec![1, 2, 3]);
    assert_eq!(idx(order_streams(refs.clone(), &[3, 1])), vec![3, 1, 2]);
    // index inconnu et doublon ignorés
    assert_eq!(idx(order_streams(refs.clone(), &[9, 2, 2])), vec![2, 1, 3]);
}

#[test]
fn audio_order_changes_the_map_order_and_the_output_rank_of_titles() {
    let mut job = tracks_job();
    job.audio_order = vec![2, 1]; // fre avant jpn
    job.track_title_mode = s("normalize");
    job.stream_audio_rules.insert(s("2"), audio_rule("copy", "aac"));
    job.stream_audio_rules.insert(s("1"), audio_rule("copy", "aac"));
    let a = args_of(&job);

    assert_eq!(&maps(&a)[1..4], ["0:2", "0:1", "0:3"]);
    // a:0 est désormais la piste française, a:1 la japonaise : les titres suivent le rang de sortie.
    assert!(has_pair(&a, "-metadata:s:a:0", "language=fre"), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:a:1", "language=jpn"), "{a:?}");
}

#[test]
fn sub_order_changes_the_map_order_and_external_subs_stay_last() {
    let mut job = tracks_job();
    job.audio_langs = vec![s("jpn")];
    job.sub_order = vec![6, 5];
    job.external_subs = vec![ext_sub("/in/Movie.ger.srt", "ger", "Deutsch", "subrip")];
    let a = args_of(&job);

    assert_eq!(&maps(&a)[2..], ["0:6", "0:5", "0:4", "1:s:0"], "{a:?}");
    assert!(has_pair(&a, "-metadata:s:s:0", "language=fre"));
    assert!(has_pair(&a, "-metadata:s:s:3", "language=ger"));
}

#[test]
fn audio_order_ignores_tracks_that_are_not_selected() {
    let mut job = tracks_job();
    job.audio_langs = vec![s("jpn"), s("fre")]; // eng (3) non inclus
    job.audio_order = vec![3, 2, 1];
    let a = args_of(&job);
    assert_eq!(&maps(&a)[1..3], ["0:2", "0:1"], "{a:?}");
    assert!(!maps(&a).contains(&"0:3"));
}

#[test]
fn manual_audio_title_overrides_the_automatic_track_title_mode() {
    let mut job = tracks_job();
    job.audio_langs = vec![s("jpn"), s("fre")];
    job.track_title_mode = s("normalize");
    job.track_edits.insert(s("2"), edit(Some("  VFF\n(5.1) "), None, None));
    let a = args_of(&job);

    // piste 2 = a:1 : titre manuel (nettoyé), et UNE seule écriture de titre pour cette piste
    assert!(has_pair(&a, "-metadata:s:a:1", "title=VFF(5.1)"), "{a:?}");
    assert_eq!(a.iter().filter(|x| x.starts_with("title=") && x.as_str() != "title=VFF(5.1)").count(), 1);
    // piste 1 = a:0 : toujours normalisée par la règle automatique
    assert!(has_pair(&a, "-metadata:s:a:0", "title=Japonais"), "{a:?}");
}

#[test]
fn manual_empty_title_removes_the_tag() {
    let mut job = tracks_job();
    job.audio_langs = vec![s("eng")];
    job.sub_langs = vec![s("fre")];
    job.track_edits.insert(s("3"), edit(Some(""), None, None));
    job.track_edits.insert(s("6"), edit(Some(""), None, None));
    let a = args_of(&job);

    assert!(has_pair(&a, "-metadata:s:a:0", "title="), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:s:1", "title="), "{a:?}");
}

#[test]
fn manual_subtitle_title_is_written_on_the_output_rank() {
    let mut job = tracks_job();
    job.audio_langs = vec![s("jpn")];
    job.sub_order = vec![5];
    job.track_edits.insert(s("5"), edit(Some("Français complet"), None, None));
    let a = args_of(&job);

    assert!(has_pair(&a, "-metadata:s:s:0", "title=Français complet"), "{a:?}");
}

#[test]
fn manual_default_audio_is_the_only_default_even_against_the_auto_rules() {
    let mut job = tracks_job();
    job.default_audio = default_audio_pick("fre"); // règle auto : fre (rang 1)
    job.track_edits.insert(s("1"), edit(None, Some(true), None)); // l'utilisateur veut jpn
    let a = args_of(&job);

    assert!(has_pair(&a, "-disposition:a:0", "+default"), "{a:?}");
    assert!(has_pair(&a, "-disposition:a:1", "-default"), "{a:?}");
    assert!(has_pair(&a, "-disposition:a:2", "-default"), "{a:?}");
}

#[test]
fn manual_audio_flags_work_without_any_automatic_rule() {
    let mut job = tracks_job();
    job.audio_langs = vec![s("jpn"), s("fre")];
    job.track_edits.insert(s("2"), edit(None, Some(true), Some(false)));
    let a = args_of(&job);

    assert!(has_pair(&a, "-disposition:a:1", "+default-forced"), "{a:?}");
    // une piste « défaut » désignée → l'autre perd le sien
    assert!(has_pair(&a, "-disposition:a:0", "-default"), "{a:?}");
}

#[test]
fn manual_default_follows_the_output_rank_after_reordering() {
    let mut job = tracks_job();
    job.audio_langs = vec![s("jpn"), s("fre")];
    job.audio_order = vec![2, 1];
    job.track_edits.insert(s("2"), edit(None, Some(true), None));
    let a = args_of(&job);

    assert!(has_pair(&a, "-disposition:a:0", "+default"), "{a:?}"); // fre est maintenant a:0
    assert!(has_pair(&a, "-disposition:a:1", "-default"), "{a:?}");
}

#[test]
fn manual_forced_subtitle_leaves_the_automatic_default_alone() {
    let mut job = tracks_job();
    job.audio_langs = vec![s("jpn")];
    job.default_sub_lang = s("fre"); // auto : fre complet (s:1, la forcée est évitée)
    job.track_edits.insert(s("4"), edit(None, None, Some(true)));
    let a = args_of(&job);

    assert!(has_pair(&a, "-disposition:s:0", "-default+forced"), "{a:?}");
    assert!(has_pair(&a, "-disposition:s:1", "+default"), "{a:?}");
    assert!(has_pair(&a, "-disposition:s:2", "-default"), "{a:?}");
}

#[test]
fn manual_subtitle_default_beats_the_automatic_pick_and_clears_external_defaults() {
    let mut job = tracks_job();
    job.audio_langs = vec![s("jpn")];
    job.default_sub_lang = s("ger"); // auto : l'externe allemand
    job.external_subs = vec![ext_sub("/in/Movie.ger.srt", "ger", "Deutsch", "subrip")];
    job.track_edits.insert(s("4"), edit(None, Some(true), None));
    let a = args_of(&job);

    assert!(has_pair(&a, "-disposition:s:0", "+default"), "{a:?}");
    assert!(has_pair(&a, "-disposition:s:3", "-default"), "{a:?}"); // l'externe perd le défaut auto
}

#[test]
fn manual_title_is_what_the_forced_or_sdh_heuristic_sees() {
    // « Forced » corrigé en « Complet » : la piste redevient candidate à « par défaut ».
    let mut job = tracks_job();
    job.audio_langs = vec![s("jpn")];
    job.sub_langs = vec![s("fre")];
    job.sub_order = vec![6, 5]; // la « Forced » passe devant
    job.default_sub_lang = s("fre");
    job.track_edits.insert(s("6"), edit(Some("Complet"), None, None));
    let a = args_of(&job);

    assert!(has_pair(&a, "-disposition:s:0", "+default"), "{a:?}");
    assert!(has_pair(&a, "-disposition:s:1", "-default"), "{a:?}");
}

#[test]
fn merge_dispositions_without_manual_choice_returns_auto_untouched() {
    let auto = vec![s("-disposition:a:0"), s("+default"), s("-disposition:a:1"), s("-default")];
    assert_eq!(merge_dispositions(&auto, 'a', &[(None, None), (None, None)]), auto);
    assert_eq!(merge_dispositions(&auto, 'a', &[]), auto);
    assert!(merge_dispositions(&[], 's', &[(None, None)]).is_empty());
}

#[test]
fn merge_dispositions_never_emits_empty_values() {
    let out = merge_dispositions(&[], 's', &[(None, None), (None, Some(true))]);
    assert_eq!(out, vec![s("-disposition:s:1"), s("+forced")]);
}

#[test]
fn track_title_edit_args_builds_the_per_stream_metadata_pair() {
    assert_eq!(track_title_edit_args("a:2", "VFF"), vec![s("-metadata:s:a:2"), s("title=VFF")]);
    assert_eq!(track_title_edit_args("s:0", ""), vec![s("-metadata:s:s:0"), s("title=")]);
}

#[test]
fn track_edit_json_roundtrip_keeps_absent_fields_absent() {
    let job: EncodeJob = {
        let mut j = serde_json::to_value(tracks_job()).unwrap();
        j["track_edits"] = serde_json::json!({ "2": { "title": "VFF", "forced": true } });
        j["audio_order"] = serde_json::json!([2, 1]);
        serde_json::from_value(j).unwrap()
    };
    let e = &job.track_edits["2"];
    assert_eq!(e.title.as_deref(), Some("VFF"));
    assert_eq!(e.default, None);
    assert_eq!(e.forced, Some(true));
    assert_eq!(job.audio_order, vec![2, 1]);

    // un job d'avant ce panneau (sans les 3 clés) se désérialise avec des valeurs neutres
    let mut old = serde_json::to_value(tracks_job()).unwrap();
    let o = old.as_object_mut().unwrap();
    o.remove("track_edits");
    o.remove("audio_order");
    o.remove("sub_order");
    let legacy: EncodeJob = serde_json::from_value(old).unwrap();
    assert!(legacy.track_edits.is_empty() && legacy.audio_order.is_empty() && legacy.sub_order.is_empty());
}