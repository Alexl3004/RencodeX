//! Tests — contrat front ↔ back de l'`EncodeJob`.
//!
//! `shared/encode_job_contract.json` décrit la forme EXACTE du job que le front
//! envoie (`buildJob` dans `encoding.store.svelte.ts`). Elle est lue des deux
//! côtés :
//!
//!   - ici : le JSON doit se désérialiser en `EncodeJob` SANS valeur par défaut
//!     silencieuse, et l'ensemble des clés doit correspondre exactement à ce que
//!     Rust sérialise ;
//!   - côté TS (`encodeJobContract.test.ts`) : le job réellement construit par
//!     `buildJob` doit avoir exactement les mêmes clés que la fixture.
//!
//! front == fixture == Rust. Pourquoi c'est nécessaire : serde ignore les champs
//! inconnus et remplit les `#[serde(default)]` sans rien dire. Un champ renommé
//! d'un seul côté ne casse donc ni la compilation ni le parsing : le job est
//! accepté, mais avec une valeur vide (ex. `hdr_tag` → `-color_range` absent).
//!
//! Fonctions pures : aucun état global, aucun FFmpeg.

use std::collections::BTreeSet;

use rencodex::models::EncodeJob;
use rencodex::services::media::build_ffmpeg_args;
use serde_json::Value;

const FIXTURE: &str = include_str!("../../shared/encode_job_contract.json");

fn fixture_value() -> Value {
    serde_json::from_str(FIXTURE).expect("shared/encode_job_contract.json : JSON invalide")
}

fn fixture_job() -> EncodeJob {
    serde_json::from_value(fixture_value())
        .expect("la fixture ne se désérialise pas en EncodeJob : contrat rompu")
}

fn keys(v: &Value) -> BTreeSet<String> {
    v.as_object().expect("objet JSON attendu").keys().cloned().collect()
}

fn assert_same_keys(what: &str, fixture: &Value, rust: &Value) {
    let (f, r) = (keys(fixture), keys(rust));
    assert_eq!(
        f, r,
        "{what} : clés différentes entre la fixture et ce que Rust sérialise\n  \
         seulement dans la fixture (ignorées par Rust) : {:?}\n  \
         seulement dans Rust (absentes de la fixture, donc du front) : {:?}",
        f.difference(&r).collect::<Vec<_>>(),
        r.difference(&f).collect::<Vec<_>>(),
    );
}

fn has_pair(a: &[String], flag: &str, val: &str) -> bool {
    a.windows(2).any(|w| w[0] == flag && w[1] == val)
}

fn maps(a: &[String]) -> Vec<&str> {
    a.windows(2).filter(|w| w[0] == "-map").map(|w| w[1].as_str()).collect()
}

// ═════════════════════════════════════════════════════════════════════════════
// Forme du contrat
// ═════════════════════════════════════════════════════════════════════════════

#[test]
fn fixture_keys_match_what_rust_serializes() {
    // Rust ajoute un champ → la fixture (donc le front) doit l'envoyer.
    // La fixture contient un champ que Rust ne connaît pas → il serait ignoré.
    let fx = fixture_value();
    let rust = serde_json::to_value(fixture_job()).unwrap();

    assert_same_keys("EncodeJob", &fx, &rust);

    // Objets imbriqués à structure fixe (les maps à clés dynamiques — règles par
    // index de piste — sont comparées sur une entrée représentative).
    for ptr in [
        "/streams/2", // piste audio avec région : toutes les clés de StreamInfo
        "/external_subs/0",
        "/default_audio",
        "/default_audio/rules/0",
        "/stream_audio_rules/1",
        "/stream_subtitle_rules/3",
    ] {
        let f = fx.pointer(ptr).unwrap_or_else(|| panic!("{ptr} absent de la fixture"));
        let r = rust.pointer(ptr).unwrap_or_else(|| panic!("{ptr} absent de la sortie Rust"));
        assert_same_keys(ptr, f, r);
    }
}

#[test]
fn fixture_values_arrive_intact_with_no_silent_defaults() {
    // Chaque champ `#[serde(default)]` est vérifié avec une valeur NON vide :
    // si le nom côté front ≠ côté Rust, on retomberait sur "" / false / vec![].
    let j = fixture_job();

    // Codec vidéo : la fixture porte la valeur par défaut explicite (le front l'envoie toujours).
    assert_eq!(j.video_codec, "hevc");
    assert_eq!(j.source_compact, Some(true));

    assert_eq!(j.color_primaries, "bt2020");
    assert_eq!(j.color_transfer, "smpte2084");
    assert_eq!(j.color_space, "bt2020nc");
    assert_eq!(j.hdr_tag, "HDR10");
    assert!(j.preserve_dv);
    assert_eq!(j.default_sub_lang, "fre");
    assert_eq!(j.media_kind, "movie");

    // Métadonnées de sortie : valeurs NON par défaut (défauts = "keep" / "" / "ffmpeg").
    assert_eq!(j.title_mode, "cleaned");
    assert_eq!(j.cleaned_title, "Film (2020)");
    assert_eq!(j.encoder_tag, "rencodex");

    // Titres des pistes audio et chapitres : valeurs NON par défaut (défauts = "keep" / "keep").
    assert_eq!(j.track_title_mode, "normalize");
    assert_eq!(j.chapters_mode, "remove");

    // Tags globaux et pièces jointes : valeurs NON par défaut (défauts = "keep" / "" / "remove").
    assert_eq!(j.metadata_mode, "title_only");
    assert_eq!(j.source_title, "Film (source)");
    assert_eq!(j.attachments_mode, "keep");
    assert_eq!(j.streams[1].channels, Some(2));
    assert_eq!(j.streams[2].channels, Some(6));

    assert_eq!(j.external_subs.len(), 2);
    assert_eq!(j.external_subs[0].language, "eng");
    assert_eq!(j.external_subs[0].title, "English");
    assert_eq!(j.external_subs[0].codec, "ass");
    assert_eq!(j.external_subs[1].codec, "subrip");
    // Décalage : valeurs NON nulles, positive et négative (défaut = 0).
    assert_eq!(j.external_subs[0].offset_ms, 1500);
    assert_eq!(j.external_subs[1].offset_ms, -250);

    assert!(j.default_audio.enabled);
    assert_eq!(j.default_audio.if_none, "first"); // clé JSON : "ifNone"
    let rules = j.default_audio.effective_rules();
    assert_eq!(rules.len(), 2);
    assert_eq!(rules[0].when.kind.as_deref(), Some("movie"));
    assert_eq!(rules[1].pick.region.as_deref(), Some("FR"));

    // `targetCodec` (camelCase côté front) → `target_codec`.
    assert_eq!(j.stream_audio_rules["2"].action, "reencode");
    assert_eq!(j.stream_audio_rules["2"].target_codec, "opus");
    assert_eq!(j.stream_subtitle_rules["4"].action, "convert");
    assert_eq!(j.stream_subtitle_rules["4"].target_codec, "srt");

    assert_eq!(j.streams[2].region.as_deref(), Some("FR"));

    // Vérification post-encodage et garde-fou taille : valeurs NON par défaut
    // (défauts = false / 2.0 / 1.0 / "off").
    assert!(j.verify_enabled);
    assert_eq!(j.verify_duration_tol_secs, 5.0);
    assert_eq!(j.verify_duration_tol_pct, 0.5);
    assert_eq!(j.size_guard_mode, "discard");

    // Action sur la source : valeurs NON par défaut (défauts = "keep" / "_originals").
    assert_eq!(j.source_action, "move");
    assert_eq!(j.source_move_dir, "_done");

    // Métrique de qualité : valeur NON par défaut (défaut = None).
    assert_eq!(j.quality_metric.as_deref(), Some("vmaf"));

    // Seuil de qualité et contrôle du volume audio : valeurs NON par défaut
    // (défauts = None / "off" / false).
    assert_eq!(j.quality_threshold, Some(94.0));
    assert_eq!(j.quality_threshold_mode, "warn");
    assert!(j.audio_check_enabled);

    // Tri en bibliothèque : valeurs NON par défaut (défauts = désactivé / « auto » / « omit » / « number »).
    let ls = &j.library_sort;
    assert!(ls.config.enabled);
    assert_eq!(ls.config.root, "D:\\Bibliotheque");
    assert_eq!(ls.config.anime.root, "E:\\Animes");
    assert_eq!(ls.config.series.template, "Séries/{title}/Saison {season}");
    assert_eq!(ls.config.no_season, "season1");
    assert_eq!(ls.config.if_exists, "skip");
    assert!(!ls.config.only_if_verified);
    assert_eq!(ls.config.title_source, "tmdb_exact");
    assert!(!ls.config.merge_variants);
    assert_eq!(ls.config.review, "off");
    assert_eq!(ls.profile, "series");
    assert_eq!((ls.title.as_str(), ls.year.as_str(), ls.season_episode.as_str()), ("Dark", "2017", "S02E05"));
    assert_eq!(ls.file_mode, "custom");
    assert_eq!(ls.custom_dir, "D:\\Perso");

    // Types de contenu personnalisés : la fixture en porte un, lu champ par champ…
    assert_eq!(ls.config.custom_types.len(), 1);
    let t = &ls.config.custom_types[0];
    assert_eq!((t.id.as_str(), t.name.as_str()), ("ct_k3m9x2a7qz", "Documentaire"));
    assert!(t.enabled && t.root.is_empty());
    assert_eq!(t.template, "{kind}/{title}/Saison {season}");
    assert_eq!(t.rules.len(), 1);
    assert_eq!(
        (t.rules[0].field.as_str(), t.rules[0].op.as_str(), t.rules[0].value.as_str(), t.rules[0].base.as_deref()),
        ("path", "contains", "Documentaires", Some("movie"))
    );
    // …et la config relue puis resérialisée redonne la fixture À L'IDENTIQUE (mêmes clés, mêmes valeurs :
    // rien n'est perdu ni ajouté d'un côté ou de l'autre du contrat).
    let fx_config = fixture_value()["library_sort"]["config"].clone();
    assert_eq!(serde_json::to_value(&ls.config).unwrap(), fx_config);
}

#[test]
fn legacy_job_without_library_sort_never_sorts() {
    // File d'attente persistée / ancien front : sans `library_sort`, la sortie reste en place.
    let mut v = fixture_value();
    v.as_object_mut().unwrap().remove("library_sort");
    let j: EncodeJob = serde_json::from_value(v).expect("library_sort est optionnel");
    assert!(!j.library_sort.config.enabled);
    assert_eq!(j.library_sort.file_mode, "auto");
    assert_eq!(
        rencodex::services::library_sort::destination_dir(&j.library_sort),
        Ok(None)
    );
}

#[test]
fn legacy_job_without_source_action_never_touches_the_source() {
    // File d'attente persistée / ancien front : sans `source_action`, la source est conservée.
    let mut v = fixture_value();
    for field in ["source_action", "source_move_dir"] {
        v.as_object_mut().unwrap().remove(field);
    }
    let j: EncodeJob = serde_json::from_value(v).expect("source_action est optionnel");
    assert_eq!(j.source_action, "keep");
    assert_eq!(j.source_move_dir, "_originals");
    // Même avec une vérification activée et OK, « keep » ne déclenche rien.
    let plan = rencodex::services::source_action::plan(
        &j.source_action, true, Some(rencodex::models::VerifyStatus::Ok), false, true,
    );
    assert_eq!(plan, rencodex::services::source_action::Plan::Nothing);
}

#[test]
fn video_codec_is_in_the_contract_and_defaults_to_hevc() {
    // Le champ est bien présent dans la fixture ET sérialisé par Rust.
    let fx = fixture_value();
    assert_eq!(fx["video_codec"], "hevc");
    assert_eq!(serde_json::to_value(fixture_job()).unwrap()["video_codec"], "hevc");

    // Ancienne file persistée / ancien front : sans `video_codec` → "hevc", pas d'erreur.
    let mut v = fixture_value();
    v.as_object_mut().unwrap().remove("video_codec");
    let j: EncodeJob = serde_json::from_value(v).expect("video_codec est optionnel");
    assert_eq!(j.video_codec, "hevc");

    // Une valeur explicite traverse le contrat sans être écrasée.
    let mut v = fixture_value();
    v["video_codec"] = serde_json::json!("h264");
    let j: EncodeJob = serde_json::from_value(v).unwrap();
    assert_eq!(j.video_codec, "h264");
}

#[test]
fn legacy_encoding_prefs_without_video_codec_fall_back_to_hevc() {
    use rencodex::models::EncodingPrefs;
    // Ancien préréglage : aucun champ `video_codec` (ni les autres champs récents).
    let old: EncodingPrefs = serde_json::from_str(r#"{ "crf": 22, "preset": "p6", "video_mode": "encode" }"#)
        .expect("un ancien préréglage doit rester lisible");
    assert_eq!(old.video_codec, "hevc");
    assert_eq!((old.crf, old.preset.as_str()), (22, "p6")); // le reste est inchangé

    // Préréglage vide et valeur par défaut de la struct : même repli.
    let empty: EncodingPrefs = serde_json::from_str("{}").unwrap();
    // Ancienne config : les sous-titres sans langue correspondante sont gardés ; le réglage strict est relu tel quel.
    assert!(empty.keep_unmatched_subs && EncodingPrefs::default().keep_unmatched_subs);
    let strict: EncodingPrefs = serde_json::from_str(r#"{ "keep_unmatched_subs": false }"#).unwrap();
    assert!(!strict.keep_unmatched_subs);
    assert_eq!(empty.video_codec, "hevc");
    assert_eq!(EncodingPrefs::default().video_codec, "hevc");

    // Une valeur explicite est conservée.
    let h264: EncodingPrefs = serde_json::from_str(r#"{ "video_codec": "h264" }"#).unwrap();
    assert_eq!(h264.video_codec, "h264");
}

#[test]
fn required_fields_are_enforced() {
    // Un champ obligatoire absent doit REFUSER le job (erreur visible), pas le
    // remplir avec une valeur par défaut.
    for field in [
        "job_id", "input_path", "output_path", "audio_langs", "sub_langs", "streams",
        "crf", "preset", "video_mode", "audio_bitrate", "multipass", "container",
        "stream_audio_rules", "stream_subtitle_rules",
    ] {
        let mut v = fixture_value();
        v.as_object_mut().unwrap().remove(field);
        assert!(
            serde_json::from_value::<EncodeJob>(v).is_err(),
            "le job sans « {field} » aurait dû être refusé"
        );
    }
}

// ═════════════════════════════════════════════════════════════════════════════
// De bout en bout : fixture → EncodeJob → arguments FFmpeg
// ═════════════════════════════════════════════════════════════════════════════

#[test]
fn fixture_job_produces_the_expected_ffmpeg_command() {
    // Vérifie que ce qui traverse le contrat arrive jusque dans la commande.
    let job = fixture_job();
    let (a, warning) = build_ffmpeg_args(&job);
    assert!(warning.is_none(), "{a:?}");

    // Pistes : vidéo, 2 audio, 2 ST internes, puis les 2 ST externes (inputs 1 et 2).
    assert_eq!(
        maps(&a),
        vec!["0:v:0", "0:1", "0:2", "0:3", "0:4", "1:s:0", "2:s:0", "0:t?"],
        "{a:?}"
    );

    // Décalages des ST externes : un `-itsoffset` juste avant chaque `-i` concerné.
    assert!(has_pair(&a, "-itsoffset", "1.500"), "{a:?}");
    assert!(has_pair(&a, "-itsoffset", "-0.250"), "{a:?}");

    // Vidéo ré-encodée + HDR + DV.
    assert!(has_pair(&a, "-c:v", "hevc_nvenc"), "{a:?}");
    assert!(has_pair(&a, "-preset", "p6"));
    assert!(has_pair(&a, "-cq", "19"));
    assert!(has_pair(&a, "-color_primaries", "bt2020"));
    assert!(has_pair(&a, "-color_trc", "smpte2084"));
    assert!(has_pair(&a, "-colorspace", "bt2020nc"));
    assert!(has_pair(&a, "-color_range", "tv"));
    assert!(has_pair(&a, "-strict", "experimental"));
    assert!(has_pair(&a, "-spatial-aq", "1"));
    assert!(has_pair(&a, "-temporal-aq", "0"));
    assert!(has_pair(&a, "-aq-strength", "8"));
    assert!(has_pair(&a, "-multipass", "qres"));

    // Audio : règle par index source (copy puis opus @ 160k).
    assert!(has_pair(&a, "-c:a:0", "copy"));
    assert!(has_pair(&a, "-c:a:1", "libopus"));
    assert!(has_pair(&a, "-b:a:1", "160k"));

    // Audio par défaut : « movie-eng » ne trouve pas d'eng → « any-fre » (région FR).
    assert!(has_pair(&a, "-disposition:a:0", "-default"));
    assert!(has_pair(&a, "-disposition:a:1", "+default"));

    // Sous-titres : copy, convert→subrip, puis externes ass / subrip.
    assert!(has_pair(&a, "-c:s:0", "copy"));
    assert!(has_pair(&a, "-c:s:1", "subrip"));
    assert!(has_pair(&a, "-c:s:2", "ass"));
    assert!(has_pair(&a, "-c:s:3", "subrip"));
    assert!(has_pair(&a, "-metadata:s:s:2", "title=English"));

    // ST par défaut « fre » : seule piste fre = la forcée (index 0) → repli.
    assert!(has_pair(&a, "-disposition:s:0", "+default"));
    assert!(has_pair(&a, "-disposition:s:1", "-default"));

    // Métadonnées de sortie : titre nettoyé + marque « RenCodeX » sur les pistes ENCODÉES
    // (vidéo, audio #2 ré-encodé en opus, ST #4 converti, 2 ST externes) — pas sur les copies.
    assert!(has_pair(&a, "-metadata", "title=Film (2020)"));
    assert!(has_pair(&a, "-metadata:s:v:0", "encoder=RenCodeX"));
    assert!(!has_pair(&a, "-metadata:s:a:0", "encoder=RenCodeX"), "audio copié");
    assert!(has_pair(&a, "-metadata:s:a:1", "encoder=RenCodeX"));
    assert!(!has_pair(&a, "-metadata:s:s:0", "encoder=RenCodeX"), "ST copié");
    assert!(has_pair(&a, "-metadata:s:s:1", "encoder=RenCodeX"));
    assert!(has_pair(&a, "-metadata:s:s:2", "encoder=RenCodeX"));
    assert!(has_pair(&a, "-metadata:s:s:3", "encoder=RenCodeX"));

    // Titres des pistes audio normalisés (langue + canaux) et chapitres supprimés.
    assert!(has_pair(&a, "-metadata:s:a:0", "title=Japonais 2.0"), "{a:?}");
    assert!(has_pair(&a, "-metadata:s:a:1", "title=Français 5.1"), "{a:?}");
    assert!(has_pair(&a, "-map_chapters", "-1"), "{a:?}");

    // Tags globaux « titre seul » : rien reporté ; le titre nettoyé (choix explicite) l'emporte
    // sur le titre de la source, qui n'est donc pas réécrit. Pièces jointes reprises (MKV).
    assert!(has_pair(&a, "-map_metadata:g", "-1"), "{a:?}");
    assert!(!has_pair(&a, "-metadata", "title=Film (source)"), "{a:?}");
    assert!(has_pair(&a, "-map", "0:t?"), "{a:?}");

    assert!(has_pair(&a, "-f", "matroska"));
    assert_eq!(a.last().unwrap(), "D:\\out\\Film (2020).mkv");
}

// ═════════════════════════════════════════════════════════════════════════════
// Drapeaux d'attribut par piste : SDH, audiodescription, commentaire, langue originale
// ═════════════════════════════════════════════════════════════════════════════

fn values_of<'a>(a: &'a [String], flag: &str) -> Vec<&'a str> {
    a.windows(2).filter(|w| w[0] == flag).map(|w| w[1].as_str()).collect()
}

#[test]
fn attribute_flags_share_one_disposition_value_with_the_auto_default() {
    use rencodex::services::media::merge_dispositions_ext;
    let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<String>>();

    // Le défaut automatique et le SDH vivent dans la MÊME valeur (FFmpeg garde le dernier -disposition).
    let auto = s(&["-disposition:s:0", "+default", "-disposition:s:1", "-default"]);
    let none = vec![(None, None), (None, None)];
    let out = merge_dispositions_ext(&auto, 's', &none, &[vec![("hearing_impaired", true)], vec![]]);
    assert_eq!(out, s(&["-disposition:s:0", "+default+hearing_impaired", "-disposition:s:1", "-default"]));

    // Sans aucun choix : comportement historique inchangé.
    assert_eq!(merge_dispositions_ext(&auto, 's', &none, &[vec![], vec![]]), auto);

    // Sans règle auto : seuls les attributs demandés sont écrits, « non » explicite compris.
    let out = merge_dispositions_ext(&[], 's', &none, &[vec![], vec![("comment", true), ("original", false)]]);
    assert_eq!(out, s(&["-disposition:s:1", "+comment-original"]));
}

#[test]
fn manual_attribute_flags_reach_the_ffmpeg_command() {
    use rencodex::models::TrackEdit;
    let mut job = fixture_job();
    job.track_edits.insert(
        "3".into(),
        TrackEdit { hearing_impaired: Some(true), ..Default::default() },
    );
    job.track_edits.insert(
        "1".into(),
        TrackEdit { visual_impaired: Some(true), commentary: Some(true), ..Default::default() },
    );
    let (a, _) = build_ffmpeg_args(&job);

    let sub = values_of(&a, "-disposition:s:0");
    assert_eq!(sub.len(), 1, "un seul -disposition par piste : {a:?}");
    assert!(sub[0].contains("+hearing_impaired"), "{a:?}");

    let audio = values_of(&a, "-disposition:a:0");
    assert_eq!(audio.len(), 1, "{a:?}");
    assert!(audio[0].contains("+visual_impaired") && audio[0].contains("+comment"), "{a:?}");

    // Une piste sans correction n'est pas touchée (le flag de la source est conservé).
    assert!(values_of(&a, "-disposition:a:1").iter().all(|v| !v.contains("visual_impaired")), "{a:?}");
}

// ═════════════════════════════════════════════════════════════════════════════
// Chapitres édités à la main : fichier FFMETADATA relu en dernière entrée
// ═════════════════════════════════════════════════════════════════════════════

fn chap(start: f64, end: f64, title: &str) -> rencodex::models::ChapterInfo {
    rencodex::models::ChapterInfo { start_secs: start, end_secs: end, title: title.into() }
}

/// Index de l'entrée (`-i`) qui suit `-f ffmetadata`, et son chemin.
fn chapters_input(a: &[String]) -> Option<(usize, String)> {
    let mut idx = 0usize;
    let mut i = 0usize;
    while i < a.len() {
        if a[i] == "-i" {
            let after_meta = i >= 2 && a[i - 2] == "-f" && a[i - 1] == "ffmetadata";
            if after_meta {
                return Some((idx, a[i + 1].clone()));
            }
            idx += 1;
        }
        i += 1;
    }
    None
}

#[test]
fn contract_fixture_has_no_custom_chapters() {
    assert!(fixture_job().custom_chapters.is_none());
}

#[test]
fn custom_chapters_are_read_from_a_last_ffmetadata_input() {
    let mut job = fixture_job();
    job.chapters_mode = "keep".into();
    job.custom_chapters = Some(vec![chap(0.0, 600.0, "Intro"), chap(600.0, 7200.5, "Suite")]);
    let (a, _) = build_ffmpeg_args(&job);

    let (idx, path) = chapters_input(&a).expect("entrée ffmetadata attendue");
    assert!(path.contains("rencodex_chapters_job-contract-1"), "{path}");
    // 1 principal + 2 sous-titres externes (+ entrées décalées éventuelles) : l'entrée chapitres est la DERNIÈRE.
    let inputs = a.iter().filter(|x| *x == "-i").count();
    assert_eq!(idx, inputs - 1, "{a:?}");
    assert!(has_pair(&a, "-map_chapters", &idx.to_string()), "{a:?}");
    // Tous les `-i` précèdent le premier `-map`.
    let first_map = a.iter().position(|x| x == "-map").unwrap();
    let last_input = a.iter().rposition(|x| x == "-i").unwrap();
    assert!(last_input < first_map, "{a:?}");
}

#[test]
fn custom_chapters_never_override_a_requested_removal() {
    let mut job = fixture_job(); // chapters_mode = "remove"
    job.custom_chapters = Some(vec![chap(0.0, 10.0, "A")]);
    let (a, _) = build_ffmpeg_args(&job);
    assert!(chapters_input(&a).is_none(), "{a:?}");
    assert!(has_pair(&a, "-map_chapters", "-1"), "{a:?}");
}

#[test]
fn an_emptied_chapter_list_removes_all_chapters_without_extra_input() {
    let mut job = fixture_job();
    job.chapters_mode = "keep".into();
    job.custom_chapters = Some(vec![]);
    let (a, _) = build_ffmpeg_args(&job);
    assert!(chapters_input(&a).is_none(), "{a:?}");
    assert!(has_pair(&a, "-map_chapters", "-1"), "{a:?}");
}

#[test]
fn without_edits_chapters_follow_the_mode_as_before() {
    let mut job = fixture_job();
    job.chapters_mode = "keep".into();
    job.custom_chapters = None;
    let (a, _) = build_ffmpeg_args(&job);
    assert!(chapters_input(&a).is_none(), "{a:?}");
    assert!(has_pair(&a, "-map_chapters", "0"), "{a:?}");
}

#[test]
fn custom_chapters_deserialize_from_the_job_json() {
    let mut v = fixture_value();
    v["chapters_mode"] = serde_json::json!("keep");
    v["custom_chapters"] = serde_json::json!([
        { "start_secs": 0.0, "end_secs": 90.5, "title": "Opening" },
        { "start_secs": 90.5, "end_secs": 7200.0, "title": "" }
    ]);
    let j: EncodeJob = serde_json::from_value(v).unwrap();
    let c = j.custom_chapters.expect("chapitres édités");
    assert_eq!(c.len(), 2);
    assert_eq!(c[0].title, "Opening");
    assert_eq!(c[1].title, "");
}
