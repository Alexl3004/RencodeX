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
    EncodingPrefs, ExternalSubtitleTrack, StreamAudioRule, StreamInfo, 
    TrackEdit,
};
use rencodex::services::media::{
    build_ffmpeg_args, 
    title_metadata_args, 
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

// ─── Décalage de synchronisation (-itsoffset) ────────────────────────────────

fn ext_sub_offset(path: &str, offset_ms: i64) -> ExternalSubtitleTrack {
    let mut e = ext_sub(path, "eng", "", "subrip");
    e.offset_ms = offset_ms;
    e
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
fn title_cleaned_writes_the_cleaned_name() {
    let mut job = base_job();
    job.title_mode = s("cleaned");
    job.cleaned_title = s("Movie (2020) FRENCH 1080p");
    let a = args_of(&job);

    assert!(has_pair(&a, "-metadata", "title=Movie (2020) FRENCH 1080p"), "{a:?}");
}

// ── Mention « encodeur » ─────────────────────────────────────────────────────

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

// ── Fonctions pures ──────────────────────────────────────────────────────────

#[test]
fn title_with_equals_sign_and_quotes_is_a_single_argument() {
    // Aucun shell : la valeur est un argument unique, `=` et guillemets compris.
    let v = title_metadata_args("cleaned", "A=B \"C\" 'D'");
    assert_eq!(v, vec!["-metadata".to_string(), "title=A=B \"C\" 'D'".to_string()]);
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

// ═════════════════════════════════════════════════════════════════════════════
// Titres des pistes audio et chapitres
// ═════════════════════════════════════════════════════════════════════════════

// ── Chapitres ────────────────────────────────────────────────────────────────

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

// ── Persistance / rétrocompatibilité des anciens JSON ────────────────────────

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

// ── Pièces jointes (`-map 0:t?`) ─────────────────────────────────────────────

#[test]
fn attachments_remove_is_the_historical_default() {
    let a = args_of(&base_job());

    assert!(!maps(&a).iter().any(|m| m.contains(":t")), "{a:?}");
}

#[test]
fn attachments_keep_is_ignored_in_mp4() {
    let mut job = base_job();
    job.container = s("mp4");
    job.attachments_mode = s("keep");
    let a = args_of(&job);

    assert!(!a.iter().any(|x| x == "0:t?"), "MP4 ne supporte pas les pièces jointes : {a:?}");
}

// ── Persistance / rétrocompatibilité des préférences ─────────────────────────

// ═════════════════════════════════════════════════════════════════════════════
// Panneau « Pistes » : ordre, titres, drapeaux « défaut » / « forcé » par piste
// ═════════════════════════════════════════════════════════════════════════════
//
// Les règles automatiques restent maîtres tant que rien n'est corrigé à la main : un job sans
// `track_edits` ni ordre doit produire EXACTEMENT la commande d'avant. Les corrections manuelles
// passent ensuite après les règles, piste par piste.

fn edit(title: Option<&str>, default: Option<bool>, forced: Option<bool>) -> TrackEdit {
    TrackEdit { title: title.map(s), default, forced, ..Default::default() }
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
fn manual_default_audio_is_the_only_default_even_against_the_auto_rules() {
    let mut job = tracks_job();
    job.default_audio = default_audio_pick("fre"); // règle auto : fre (rang 1)
    job.track_edits.insert(s("1"), edit(None, Some(true), None)); // l'utilisateur veut jpn
    let a = args_of(&job);

    assert!(has_pair(&a, "-disposition:a:0", "+default"), "{a:?}");
    assert!(has_pair(&a, "-disposition:a:1", "-default"), "{a:?}");
    assert!(has_pair(&a, "-disposition:a:2", "-default"), "{a:?}");
}

// ═════════════════════════════════════════════════════════════════════════════
// Réglages audio PAR PISTE : action / codec, normalisation, décalage
// ═════════════════════════════════════════════════════════════════════════════

fn audio_edit(f: impl FnOnce(&mut TrackEdit)) -> TrackEdit {
    let mut e = TrackEdit::default();
    f(&mut e);
    e
}

#[test]
fn per_track_audio_action_and_codec_override_the_profile_rule() {
    let mut job = tracks_job();
    job.stream_audio_rules.insert(s("1"), audio_rule("copy", "aac"));
    job.stream_audio_rules.insert(s("2"), audio_rule("reencode", "aac"));
    // Piste 1 : copie → ré-encodage Opus. Piste 2 : ré-encodage AAC → copie.
    job.track_edits.insert(s("1"), audio_edit(|e| {
        e.audio_action = Some(s("reencode"));
        e.audio_codec = Some(s("opus"));
    }));
    job.track_edits.insert(s("2"), audio_edit(|e| e.audio_action = Some(s("copy"))));
    let a = args_of(&job);

    assert!(has_pair(&a, "-c:a:0", "libopus"), "{a:?}");
    assert!(has_pair(&a, "-c:a:1", "copy"), "{a:?}");
}

#[test]
fn normalize_forces_reencoding_and_adds_the_loudnorm_filter_on_that_track_only() {
    let mut job = tracks_job();
    job.stream_audio_rules.insert(s("1"), audio_rule("copy", "aac"));
    job.stream_audio_rules.insert(s("2"), audio_rule("copy", "aac"));
    job.track_edits.insert(s("1"), audio_edit(|e| e.normalize = Some(true)));
    let a = args_of(&job);

    // Normalisée : « copy » est impossible → ré-encodée en AAC avec le filtre et 48 kHz.
    assert!(has_pair(&a, "-c:a:0", "aac"), "{a:?}");
    assert!(has_pair(&a, "-filter:a:0", "loudnorm=I=-16:TP=-1.5:LRA=11"), "{a:?}");
    assert!(has_pair(&a, "-ar:a:0", "48000"), "{a:?}");
    // L'autre piste reste en copie, sans filtre.
    assert!(has_pair(&a, "-c:a:1", "copy"), "{a:?}");
    assert!(!has(&a, "-filter:a:1"), "{a:?}");
}

#[test]
fn audio_delay_reads_the_track_from_an_extra_offset_input_and_keeps_copy() {
    let mut job = tracks_job();
    job.stream_audio_rules.insert(s("1"), audio_rule("copy", "aac"));
    job.stream_audio_rules.insert(s("2"), audio_rule("copy", "aac"));
    job.track_edits.insert(s("2"), audio_edit(|e| e.audio_delay_ms = Some(-250)));
    let a = args_of(&job);

    // Entrée 1 = le même fichier, décalé de -0,250 s ; la piste 2 est lue depuis elle.
    assert_eq!(inputs(&a), ["/in/Movie.mkv", "/in/Movie.mkv"], "{a:?}");
    assert!(
        a.windows(4).any(|w| w[0] == "-itsoffset" && w[1] == "-0.250" && w[2] == "-i" && w[3] == "/in/Movie.mkv"),
        "{a:?}"
    );
    assert_eq!(&maps(&a)[1..4], ["0:1", "1:2", "0:3"], "{a:?}");
    // Décalage sans ré-encodage : la piste reste copiée.
    assert!(has_pair(&a, "-c:a:1", "copy"), "{a:?}");
}

#[test]
fn audio_delay_input_comes_after_the_external_subtitle_inputs() {
    let mut job = tracks_job();
    job.external_subs = vec![ext_sub("/in/Movie.fre.srt", "fre", "", "subrip")];
    job.track_edits.insert(s("1"), audio_edit(|e| e.audio_delay_ms = Some(1500)));
    let a = args_of(&job);

    assert_eq!(inputs(&a), ["/in/Movie.mkv", "/in/Movie.fre.srt", "/in/Movie.mkv"], "{a:?}");
    // Entrée 1 = sous-titre externe (map `1:s:0`), entrée 2 = audio décalé.
    assert!(maps(&a).contains(&"1:s:0"), "{a:?}");
    assert!(maps(&a).contains(&"2:1"), "{a:?}");
}

#[test]
fn zero_or_missing_audio_settings_do_not_change_the_command() {
    let mut plain = tracks_job();
    plain.stream_audio_rules.insert(s("1"), audio_rule("copy", "aac"));
    let mut with_zero = plain.clone();
    with_zero.track_edits.insert(s("1"), audio_edit(|e| e.audio_delay_ms = Some(0)));

    assert_eq!(args_of(&plain), args_of(&with_zero));
}

#[test]
fn verify_plan_still_counts_a_delayed_audio_track() {
    // La vérification post-encodage déduit les pistes attendues des `-map` : une piste lue depuis
    // l'entrée « décalée » (`1:2`) doit compter, sinon elle serait signalée manquante.
    let mut job = tracks_job();
    job.track_edits.insert(s("2"), audio_edit(|e| e.audio_delay_ms = Some(500)));
    let plan = rencodex::services::verify::output_plan(&job);

    assert_eq!(plan.audio.len(), 3);
}

// ═════════════════════════════════════════════════════════════════════════════
// Décalage des sous-titres INTERNES (panneau « Pistes »)
// ═════════════════════════════════════════════════════════════════════════════

#[test]
fn subtitle_delay_reads_the_track_from_an_extra_offset_input_and_keeps_copy() {
    let mut job = tracks_job();
    job.track_edits.insert(s("5"), audio_edit(|e| e.sub_delay_ms = Some(-250)));
    let a = args_of(&job);

    // Entrée 1 = le même fichier décalé de -0,250 s ; le sous-titre 5 est lu depuis elle.
    assert_eq!(inputs(&a), ["/in/Movie.mkv", "/in/Movie.mkv"], "{a:?}");
    assert!(
        a.windows(4).any(|w| w[0] == "-itsoffset" && w[1] == "-0.250" && w[2] == "-i" && w[3] == "/in/Movie.mkv"),
        "{a:?}"
    );
    assert_eq!(&maps(&a)[4..], ["0:4", "1:5", "0:6"], "{a:?}");
    // Le décalage n'oblige pas à convertir : la piste reste copiée.
    assert!(has_pair(&a, "-c:s:1", "copy"), "{a:?}");
}

#[test]
fn subtitle_delay_inputs_come_after_external_subtitle_and_audio_delay_inputs() {
    let mut job = tracks_job();
    job.external_subs = vec![ext_sub("/in/Movie.fre.srt", "fre", "", "subrip")];
    job.track_edits.insert(s("1"), audio_edit(|e| e.audio_delay_ms = Some(1500)));
    job.track_edits.insert(s("4"), audio_edit(|e| e.sub_delay_ms = Some(300)));
    let a = args_of(&job);

    // 0 = principal, 1 = ST externe, 2 = audio décalé, 3 = sous-titre interne décalé.
    assert_eq!(
        inputs(&a),
        ["/in/Movie.mkv", "/in/Movie.fre.srt", "/in/Movie.mkv", "/in/Movie.mkv"],
        "{a:?}"
    );
    assert!(maps(&a).contains(&"1:s:0"), "{a:?}");
    assert!(maps(&a).contains(&"2:1"), "{a:?}");
    assert!(maps(&a).contains(&"3:4"), "{a:?}");
    assert!(has_pair(&a, "-itsoffset", "1.500"), "{a:?}");
    assert!(has_pair(&a, "-itsoffset", "0.300"), "{a:?}");
}

#[test]
fn zero_or_missing_subtitle_delay_does_not_change_the_command() {
    let plain = tracks_job();
    let mut with_zero = plain.clone();
    with_zero.track_edits.insert(s("5"), audio_edit(|e| e.sub_delay_ms = Some(0)));

    assert_eq!(args_of(&plain), args_of(&with_zero));
}

#[test]
fn verify_plan_still_counts_a_delayed_subtitle_track() {
    // Une piste lue depuis l'entrée « décalée » (`1:5`) doit compter dans le plan de vérification.
    let mut job = tracks_job();
    job.track_edits.insert(s("5"), audio_edit(|e| e.sub_delay_ms = Some(500)));
    let plan = rencodex::services::verify::output_plan(&job);

    assert_eq!(plan.subs.len(), 3);
    assert_eq!(plan.audio.len(), 3);
}
