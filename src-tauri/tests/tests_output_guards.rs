//! Tests — garde-fous de `start_encoding` contre la perte de données.
//!
//! FFmpeg tourne avec `-y` : il écrase sans prévenir. Tout repose donc sur deux
//! fonctions pures :
//! - `find_collisions` : refuse un job dont la sortie existe déjà (y compris si
//!   c'est le fichier source) ou que vise déjà un autre job de la file ;
//! - `should_delete_partial` : décide si la sortie d'un job doit être supprimée.
//!
//! Si l'une régresse, un fichier existant est écrasé ou supprimé.
//! Fonctions pures, aucun FFmpeg, aucun état global → binaire `isolated`.

use std::collections::{HashMap, HashSet};

use rencodex::models::{DefaultAudioRules, EncodeJob};
use rencodex::services::media::{
    effective_collision, find_collisions, numbered_output_path, same_path, should_delete_partial,
    OnExists, OutputCollision,
};
use rencodex::utils::delete_partial_output;

// ─── Fabriques ───────────────────────────────────────────────────────────────

fn job(id: &str, input: &str, output: &str) -> EncodeJob {
    EncodeJob {
        job_id: id.to_string(),
        input_path: input.to_string(),
        output_path: output.to_string(),
        audio_langs: vec![],
        sub_langs: vec![],
        audio_overrides: HashMap::new(),
        sub_overrides: HashMap::new(),
        streams: vec![],
        duration_secs: 60.0,
        fps: 24.0,
        crf: 20,
        preset: "p5".to_string(),
        video_mode: "encode".to_string(),
        stream_audio_rules: HashMap::new(),
        stream_subtitle_rules: HashMap::new(),
        audio_bitrate: 192,
        spatial_aq: false,
        temporal_aq: false,
        aq_strength: 8,
        multipass: "disabled".to_string(),
        container: "mkv".to_string(),
        color_primaries: String::new(),
        color_transfer: String::new(),
        color_space: String::new(),
        hdr_tag: String::new(),
        preserve_dv: false,
        external_subs: vec![],
        default_sub_lang: String::new(),
        media_kind: String::new(),
        default_audio: DefaultAudioRules::default(),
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

/// `exists` simulé : seuls les chemins listés « existent ».
fn existing(paths: &[&str]) -> impl Fn(&str) -> bool {
    let set: HashSet<String> = paths.iter().map(|p| p.to_string()).collect();
    move |p| set.contains(p)
}

fn collision(id: &str, duplicate: bool, already_exists: bool) -> OutputCollision {
    OutputCollision { job_id: id.to_string(), duplicate, already_exists }
}

// ─── find_collisions ─────────────────────────────────────────────────────────

#[test]
fn no_collision_when_outputs_are_distinct_and_absent() {
    let jobs = vec![
        job("a", "/in/A.mkv", "/out/A.mkv"),
        job("b", "/in/B.mkv", "/out/B.mkv"),
    ];
    assert!(find_collisions(&jobs, existing(&[])).is_empty());
}

#[test]
fn empty_queue_has_no_collision() {
    assert!(find_collisions(&[], existing(&["/out/A.mkv"])).is_empty());
}

#[test]
fn existing_output_is_flagged() {
    let jobs = vec![job("a", "/in/A.mkv", "/out/A.mkv")];
    let c = find_collisions(&jobs, existing(&["/out/A.mkv"]));
    assert_eq!(c, vec![collision("a", false, true)]);
}

#[test]
fn only_the_job_with_an_existing_output_is_flagged() {
    let jobs = vec![
        job("a", "/in/A.mkv", "/out/A.mkv"),
        job("b", "/in/B.mkv", "/out/B.mkv"),
    ];
    let c = find_collisions(&jobs, existing(&["/out/B.mkv"]));
    assert_eq!(c, vec![collision("b", false, true)]);
}

#[test]
fn output_equal_to_the_source_file_is_flagged() {
    // La source existe forcément : sortie == source → `-y` détruirait l'original.
    let jobs = vec![job("a", "/media/Film.mkv", "/media/Film.mkv")];
    let c = find_collisions(&jobs, existing(&["/media/Film.mkv"]));
    assert_eq!(c, vec![collision("a", false, true)]);
}

#[test]
fn output_equal_to_another_jobs_source_is_flagged() {
    // La sortie de `b` est la source (encore non encodée) de `a`.
    let jobs = vec![
        job("a", "/media/A.mkv", "/out/A.mkv"),
        job("b", "/media/B.mkv", "/media/A.mkv"),
    ];
    let c = find_collisions(&jobs, existing(&["/media/A.mkv", "/media/B.mkv"]));
    assert_eq!(c, vec![collision("b", false, true)]);
}

#[test]
fn second_job_targeting_the_same_output_is_flagged_duplicate() {
    let jobs = vec![
        job("a", "/in/x/Movie.mkv", "/out/Movie.mkv"),
        job("b", "/in/y/Movie.mkv", "/out/Movie.mkv"),
    ];
    let c = find_collisions(&jobs, existing(&[]));
    assert_eq!(c, vec![collision("b", true, false)], "le premier est conservé");
}

#[test]
fn every_extra_job_on_the_same_output_is_flagged() {
    let jobs = vec![
        job("a", "/in/1.mkv", "/out/Same.mkv"),
        job("b", "/in/2.mkv", "/out/Same.mkv"),
        job("c", "/in/3.mkv", "/out/Same.mkv"),
    ];
    let c = find_collisions(&jobs, existing(&[]));
    assert_eq!(c, vec![collision("b", true, false), collision("c", true, false)]);
}

#[test]
fn duplicate_and_existing_are_reported_together() {
    let jobs = vec![
        job("a", "/in/1.mkv", "/out/Same.mkv"),
        job("b", "/in/2.mkv", "/out/Same.mkv"),
    ];
    let c = find_collisions(&jobs, existing(&["/out/Same.mkv"]));
    assert_eq!(c, vec![collision("a", false, true), collision("b", true, true)]);
}

#[test]
fn collisions_keep_queue_order_and_skip_clean_jobs() {
    let jobs = vec![
        job("a", "/in/A.mkv", "/out/A.mkv"),
        job("b", "/in/B.mkv", "/out/B.mkv"),
        job("c", "/in/C.mkv", "/out/A.mkv"),
        job("d", "/in/D.mkv", "/out/D.mkv"),
    ];
    let c = find_collisions(&jobs, existing(&["/out/D.mkv"]));
    assert_eq!(c, vec![collision("c", true, false), collision("d", false, true)]);
}

#[test]
fn output_path_comparison_is_exact() {
    // Chemins différents (casse, sous-dossier) : pas de faux positif.
    let jobs = vec![
        job("a", "/in/A.mkv", "/out/Movie.mkv"),
        job("b", "/in/B.mkv", "/out/movie.mkv"),
        job("c", "/in/C.mkv", "/out/sub/Movie.mkv"),
    ];
    assert!(find_collisions(&jobs, existing(&[])).is_empty());
}

#[test]
fn find_collisions_checks_the_real_filesystem_through_exists() {
    let dir = tempfile::tempdir().unwrap();
    let present = dir.path().join("deja_la.mkv");
    let absent = dir.path().join("libre.mkv");
    std::fs::write(&present, b"important").unwrap();

    let jobs = vec![
        job("a", "/in/A.mkv", present.to_str().unwrap()),
        job("b", "/in/B.mkv", absent.to_str().unwrap()),
    ];
    let c = find_collisions(&jobs, |p| std::path::Path::new(p).exists());

    assert_eq!(c, vec![collision("a", false, true)]);
    assert_eq!(std::fs::read(&present).unwrap(), b"important", "rien ne doit être modifié");
}

// ─── should_delete_partial ───────────────────────────────────────────────────

#[test]
fn successful_encode_is_never_deleted() {
    assert!(!should_delete_partial(true, false, false));
}

#[test]
fn failed_encode_output_is_deleted() {
    assert!(should_delete_partial(false, false, false));
}

#[test]
fn skipped_job_output_is_deleted() {
    // BUG-02 : un job ignoré laissait son fichier partiel sur le disque.
    // Par construction, `ok` vaut alors false.
    assert!(should_delete_partial(false, false, true));
}

#[test]
fn cancelled_job_is_left_to_the_deferred_cleanup() {
    assert!(!should_delete_partial(false, true, false));
    assert!(!should_delete_partial(false, true, true));
}

#[test]
fn deletion_matrix_is_exactly_not_ok_and_not_cancelled() {
    // `ok` implique ni annulé ni ignoré : on ne teste que les états atteignables.
    let cases = [
        // (ok, cancelled, skipped, attendu)
        (true,  false, false, false),
        (false, false, false, true),
        (false, false, true,  true),
        (false, true,  false, false),
        (false, true,  true,  false),
    ];
    for (ok, cancelled, skipped, expected) in cases {
        assert_eq!(
            should_delete_partial(ok, cancelled, skipped),
            expected,
            "ok={ok} cancelled={cancelled} skipped={skipped}"
        );
    }
}

#[test]
fn decision_drives_real_file_deletion() {
    let dir = tempfile::tempdir().unwrap();
    let out = dir.path().join("sortie.mkv");

    // Succès : le fichier complet doit survivre.
    std::fs::write(&out, b"complet").unwrap();
    if should_delete_partial(true, false, false) {
        delete_partial_output(out.to_str().unwrap());
    }
    assert!(out.exists(), "un encodage réussi ne doit jamais être supprimé");

    // Échec : le partiel disparaît.
    if should_delete_partial(false, false, false) {
        assert!(delete_partial_output(out.to_str().unwrap()));
    }
    assert!(!out.exists());
}

// ─── Politique « sortie déjà existante » ─────────────────────────────────────

#[test]
fn on_exists_parses_known_values_and_defaults_to_skip() {
    assert_eq!(OnExists::parse(Some("skip")), OnExists::Skip);
    assert_eq!(OnExists::parse(Some("overwrite")), OnExists::Overwrite);
    assert_eq!(OnExists::parse(Some(" number ")), OnExists::Number);
    // Inconnu ou absent : jamais d'écrasement par surprise.
    assert_eq!(OnExists::parse(Some("n'importe quoi")), OnExists::Skip);
    assert_eq!(OnExists::parse(Some("")), OnExists::Skip);
    assert_eq!(OnExists::parse(None), OnExists::Skip);
}

#[test]
fn numbered_path_picks_first_free_number_and_keeps_extension() {
    let t = existing(&["/out/Film.mkv"]);
    assert_eq!(numbered_output_path("/out/Film.mkv", &t).as_deref(), Some("/out/Film (1).mkv"));

    let t = existing(&["/out/Film.mkv", "/out/Film (1).mkv", "/out/Film (2).mkv"]);
    assert_eq!(numbered_output_path("/out/Film.mkv", &t).as_deref(), Some("/out/Film (3).mkv"));
}

#[test]
fn numbered_path_keeps_the_original_separator_and_existing_parentheses() {
    let t = existing(&[]);
    assert_eq!(
        numbered_output_path("D:\\out\\Film (2020).mkv", &t).as_deref(),
        Some("D:\\out\\Film (2020) (1).mkv"),
    );
    // Les points du dossier ne sont pas pris pour une extension.
    assert_eq!(
        numbered_output_path("/out.v2/Film", &t).as_deref(),
        Some("/out.v2/Film (1)"),
    );
}

#[test]
fn numbered_path_handles_names_without_directory_or_with_leading_dot() {
    let t = existing(&[]);
    assert_eq!(numbered_output_path("Film.mkv", &t).as_deref(), Some("Film (1).mkv"));
    assert_eq!(numbered_output_path("/out/.hidden", &t).as_deref(), Some("/out/.hidden (1)"));
}

#[test]
fn numbered_path_gives_up_instead_of_returning_the_original() {
    assert_eq!(numbered_output_path("/out/Film.mkv", |_| true), None);
}

#[test]
fn same_path_ignores_case_and_separator_style() {
    assert!(same_path("D:\\Media\\Film.mkv", "d:/media/film.mkv"));
    assert!(!same_path("D:\\Media\\Film.mkv", "D:\\Media\\Film (1).mkv"));
}

#[test]
fn skip_policy_keeps_every_detected_collision() {
    let c = collision("a", false, true);
    assert_eq!(effective_collision(OnExists::Skip, Some(&c), false), Some(c.clone()));
    let d = collision("b", true, false);
    assert_eq!(effective_collision(OnExists::Skip, Some(&d), false), Some(d.clone()));
    assert_eq!(effective_collision(OnExists::Skip, None, false), None);
}

#[test]
fn number_policy_never_blocks() {
    for c in [collision("a", false, true), collision("b", true, false), collision("c", true, true)] {
        assert_eq!(effective_collision(OnExists::Number, Some(&c), false), None);
        assert_eq!(effective_collision(OnExists::Number, Some(&c), true), None);
    }
}

#[test]
fn overwrite_policy_allows_replacing_an_existing_file_only() {
    // Sortie déjà présente sur le disque : on écrase.
    let exists = collision("a", false, true);
    assert_eq!(effective_collision(OnExists::Overwrite, Some(&exists), false), None);
    // Deux jobs du même lot sur le même fichier : l'un écraserait l'autre, refusé.
    let dup = collision("b", true, true);
    assert_eq!(effective_collision(OnExists::Overwrite, Some(&dup), false), Some(dup.clone()));
    // Sortie == source : refusé même en mode « écraser ».
    assert_eq!(effective_collision(OnExists::Overwrite, Some(&exists), true), Some(exists.clone()));
}