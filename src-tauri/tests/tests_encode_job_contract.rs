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
}

#[test]
fn legacy_job_without_threshold_or_audio_check_changes_nothing() {
    // File d'attente persistée / ancien front : sans ces champs, aucun contrôle supplémentaire.
    let mut v = fixture_value();
    let o = v.as_object_mut().unwrap();
    o.remove("quality_threshold");
    o.remove("quality_threshold_mode");
    o.remove("audio_check_enabled");
    let j: EncodeJob = serde_json::from_value(v).expect("champs optionnels");
    assert_eq!(j.quality_threshold, None);
    assert_eq!(j.quality_threshold_mode, "off");
    assert!(!j.audio_check_enabled);
    // La commande d'encodage n'est jamais modifiée par ces réglages.
    assert_eq!(build_ffmpeg_args(&fixture_job()).0, build_ffmpeg_args(&j).0);
}

#[test]
fn legacy_job_without_quality_metric_computes_nothing() {
    // File d'attente persistée / ancien front : sans `quality_metric`, aucun calcul de score.
    let mut v = fixture_value();
    v.as_object_mut().unwrap().remove("quality_metric");
    let j: EncodeJob = serde_json::from_value(v).expect("quality_metric est optionnel");
    assert_eq!(j.quality_metric, None);
    assert!(!rencodex::services::quality::QualityMetric::parse(j.quality_metric.as_deref()).is_enabled());
    // La commande d'encodage elle-même n'est jamais modifiée par la métrique.
    let with = build_ffmpeg_args(&fixture_job()).0;
    let without = build_ffmpeg_args(&j).0;
    assert_eq!(with, without);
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
fn legacy_job_without_size_guard_keeps_the_historical_behaviour() {
    // File d'attente persistée / ancien front : sans `size_guard_mode`, aucun garde-fou.
    let mut v = fixture_value();
    v.as_object_mut().unwrap().remove("size_guard_mode");
    let j: EncodeJob = serde_json::from_value(v).expect("size_guard_mode est optionnel");
    assert_eq!(j.size_guard_mode, "off");
    assert!(rencodex::services::size_guard::evaluate(&j.size_guard_mode, &j.video_mode, 100.0, 500.0).is_none());
}

#[test]
fn legacy_job_without_metadata_fields_gets_the_historical_behaviour() {
    // Un job sérialisé avant ce réglage (file d'attente persistée, ancien front) doit
    // rester valide et produire EXACTEMENT la commande d'avant : titre conservé, FFmpeg
    // libre d'écrire sa mention.
    let mut v = fixture_value();
    for field in ["title_mode", "cleaned_title", "encoder_tag", "track_title_mode", "chapters_mode", "metadata_mode", "source_title", "attachments_mode"] {
        v.as_object_mut().unwrap().remove(field);
    }
    let j: EncodeJob = serde_json::from_value(v).expect("les champs métadonnées sont optionnels");

    assert_eq!(j.title_mode, "keep");
    assert_eq!(j.cleaned_title, "");
    assert_eq!(j.encoder_tag, "ffmpeg");
    assert_eq!(j.track_title_mode, "keep");
    assert_eq!(j.chapters_mode, "keep");
    assert_eq!(j.metadata_mode, "keep");
    assert_eq!(j.source_title, "");
    assert_eq!(j.attachments_mode, "remove");

    let (a, _) = build_ffmpeg_args(&j);
    // Aucune métadonnée de niveau FICHIER (`-metadata` nu ; les `-metadata:s:…` des pistes,
    // comme le titre du ST externe, sont normaux) et aucun tag `encoder`.
    assert!(!a.iter().any(|x| x == "-metadata"), "{a:?}");
    assert!(!a.iter().any(|x| x.starts_with("encoder=")), "{a:?}");
    assert!(!a.iter().any(|x| x == "-fflags"), "{a:?}");
    // Ni titre de piste audio, ni suppression des chapitres.
    assert!(!a.iter().any(|x| x.starts_with("title=") && x != "title=English"), "{a:?}");
    assert!(has_pair(&a, "-map_chapters", "0"), "{a:?}");
    // Ni suppression des tags globaux, ni pièces jointes : la commande d'avant.
    assert!(has_pair(&a, "-map_metadata", "0"), "{a:?}");
    assert!(!a.iter().any(|x| x == "0:t?"), "{a:?}");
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
