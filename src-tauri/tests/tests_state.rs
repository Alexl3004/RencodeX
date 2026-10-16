//! Tests — `state.rs` : file d'attente des jobs et contrôle du process FFmpeg.
//!
//! L'état est GLOBAL (statics atomiques + Mutex) : ce fichier a son propre
//! binaire de test (voir `Cargo.toml`) et chaque test prend `LOCK` puis remet
//! tout à zéro via `fresh()`, pour ne jamais dépendre de l'ordre d'exécution.
//!
//! ⚠ Sécurité : `kill_ffmpeg_process` / `skip_ffmpeg_process` envoient un VRAI
//! signal (SIGKILL / TerminateProcess) au PID stocké dans `CHILD_PID`. Les tests
//! ne stockent donc JAMAIS un PID inventé : soit aucun PID (sentinelle), soit le
//! PID d'un process enfant lancé par le test lui-même et tué en fin de test
//! (`Reaper`), même en cas d'échec d'assertion.

use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::atomic::Ordering;
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use rencodex::models::{DefaultAudioRules, EncodeJob};
use rencodex::state::{
    kill_ffmpeg_process, load_f64, lock_meta, pause_ffmpeg_process, pending_durations_sum,
    pop_next_job, release_current_output, reorder_pending_queue, reset_encoder_state,
    resume_ffmpeg_process,
    set_pending_queue, skip_ffmpeg_process, snapshot, store_f64, CANCEL, CHILD_PID, ENCODING,
    FILE_INDEX, FILE_TOTAL, PAUSE, PERCENT, REMAINING, SKIP, SPEED,
};

/// Valeur sentinelle « aucun process » (privée dans `state.rs` : u32::MAX).
const NO_PID: u32 = u32::MAX;

static LOCK: Mutex<()> = Mutex::new(());

/// Prend le verrou de la suite et remet l'état global à zéro.
fn fresh() -> MutexGuard<'static, ()> {
    let guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    reset_encoder_state();
    set_pending_queue(vec![]);
    guard
}

fn job(id: &str, input: &str, duration: f64) -> EncodeJob {
    EncodeJob {
        job_id: id.to_string(),
        input_path: input.to_string(),
        output_path: format!("/out/{id}.mkv"),
        audio_langs: vec![],
        sub_langs: vec![],
        audio_overrides: Default::default(),
        sub_overrides: Default::default(),
        streams: vec![],
        duration_secs: duration,
        fps: 24.0,
        crf: 20,
        preset: "p5".to_string(),
        video_mode: "encode".to_string(),
        stream_audio_rules: Default::default(),
        stream_subtitle_rules: Default::default(),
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

/// File a, b, c (fichiers /in/a.mkv, /in/b.mkv, /in/c.mkv).
fn abc() -> Vec<EncodeJob> {
    vec![
        job("a", "/in/a.mkv", 100.0),
        job("b", "/in/b.mkv", 200.0),
        job("c", "/in/c.mkv", 300.0),
    ]
}

/// Vide la file en relevant l'ordre des job_id.
fn drain_ids() -> Vec<String> {
    let mut ids = Vec::new();
    while let Some(j) = pop_next_job() {
        ids.push(j.job_id);
    }
    ids
}

fn ids(v: &[&str]) -> Vec<String> {
    v.iter().map(|s| s.to_string()).collect()
}

fn names(v: &[&str]) -> Vec<String> {
    ids(v)
}

// ═════════════════════════════════════════════════════════════════════════════
// File d'attente
// ═════════════════════════════════════════════════════════════════════════════

#[test]
fn pop_next_job_is_fifo_then_none() {
    let _g = fresh();
    set_pending_queue(abc());

    assert_eq!(pop_next_job().unwrap().job_id, "a");
    assert_eq!(pop_next_job().unwrap().job_id, "b");
    assert_eq!(pop_next_job().unwrap().job_id, "c");
    assert!(pop_next_job().is_none());
    assert!(pop_next_job().is_none(), "une file vide reste vide");
}

#[test]
fn set_pending_queue_replaces_previous_content() {
    let _g = fresh();
    set_pending_queue(abc());
    set_pending_queue(vec![job("z", "/in/z.mkv", 1.0)]);

    assert_eq!(drain_ids(), ids(&["z"]));
}

#[test]
fn pending_durations_sum_only_counts_jobs_not_yet_started() {
    let _g = fresh();
    assert_eq!(pending_durations_sum(), 0.0);

    set_pending_queue(abc());
    assert!((pending_durations_sum() - 600.0).abs() < 1e-9);

    pop_next_job(); // « a » démarre : il ne compte plus dans le restant
    assert!((pending_durations_sum() - 500.0).abs() < 1e-9);
}

#[test]
fn reorder_moves_a_job_down_to_the_target_position() {
    let _g = fresh();
    set_pending_queue(abc());

    assert!(reorder_pending_queue("a", "c"));
    assert_eq!(drain_ids(), ids(&["b", "c", "a"]));
}

#[test]
fn reorder_moves_a_job_up_to_the_target_position() {
    let _g = fresh();
    set_pending_queue(abc());

    assert!(reorder_pending_queue("c", "a"));
    assert_eq!(drain_ids(), ids(&["c", "a", "b"]));
}

#[test]
fn reorder_swaps_adjacent_jobs_in_both_directions() {
    let _g = fresh();
    set_pending_queue(abc());
    assert!(reorder_pending_queue("a", "b"));
    assert_eq!(drain_ids(), ids(&["b", "a", "c"]));

    set_pending_queue(abc());
    assert!(reorder_pending_queue("b", "a"));
    assert_eq!(drain_ids(), ids(&["b", "a", "c"]));
}

#[test]
fn reorder_never_loses_or_duplicates_a_job() {
    let _g = fresh();
    set_pending_queue(abc());

    for (from, to) in [("a", "c"), ("c", "b"), ("b", "a"), ("a", "b")] {
        reorder_pending_queue(from, to);
    }
    let mut got = drain_ids();
    got.sort();
    assert_eq!(got, ids(&["a", "b", "c"]));
}

#[test]
fn reorder_is_rejected_for_unknown_or_identical_ids_and_changes_nothing() {
    let _g = fresh();
    set_pending_queue(abc());

    assert!(!reorder_pending_queue("nope", "a"));
    assert!(!reorder_pending_queue("a", "nope"));
    assert!(!reorder_pending_queue("nope", "nope2"));
    assert!(!reorder_pending_queue("b", "b"));

    assert_eq!(drain_ids(), ids(&["a", "b", "c"]));
}

#[test]
fn reorder_cannot_touch_a_job_that_already_started() {
    // Course bénigne documentée : le job courant n'est plus dans la file.
    let _g = fresh();
    set_pending_queue(abc());
    let current = pop_next_job().unwrap();
    assert_eq!(current.job_id, "a");

    assert!(!reorder_pending_queue("a", "c"));
    assert!(!reorder_pending_queue("c", "a"));
    assert_eq!(drain_ids(), ids(&["b", "c"]));
}

// ─── Synchronisation de `queue_names` (affichage `!queue` du bot Discord) ────

#[test]
fn reorder_keeps_done_and_current_names_and_rewrites_the_queued_tail() {
    let _g = fresh();
    set_pending_queue(abc());
    lock_meta().queue_names = names(&["done.mkv", "current.mkv", "a.mkv", "b.mkv", "c.mkv"]);

    assert!(reorder_pending_queue("a", "c")); // file : b, c, a

    assert_eq!(
        lock_meta().queue_names,
        names(&["done.mkv", "current.mkv", "b.mkv", "c.mkv", "a.mkv"])
    );
}

#[test]
fn reorder_after_a_job_started_only_rewrites_the_remaining_names() {
    // 4 noms (x déjà fait, a en cours, b et c en attente) ; la file n'a plus que b, c.
    let _g = fresh();
    set_pending_queue(abc());
    pop_next_job(); // « a » démarre
    lock_meta().queue_names = names(&["x.mkv", "a.mkv", "b.mkv", "c.mkv"]);

    assert!(reorder_pending_queue("b", "c")); // file : c, b

    assert_eq!(lock_meta().queue_names, names(&["x.mkv", "a.mkv", "c.mkv", "b.mkv"]));
}

#[test]
fn rejected_reorder_leaves_queue_names_untouched() {
    let _g = fresh();
    set_pending_queue(abc());
    let before = names(&["a.mkv", "b.mkv", "c.mkv"]);
    lock_meta().queue_names = before.clone();

    assert!(!reorder_pending_queue("a", "nope"));
    assert!(!reorder_pending_queue("a", "a"));

    assert_eq!(lock_meta().queue_names, before);
}

#[test]
fn reorder_does_not_panic_when_queue_names_is_shorter_than_the_queue() {
    // `saturating_sub` : un décalage ne doit jamais faire paniquer le handler.
    let _g = fresh();
    set_pending_queue(abc());
    lock_meta().queue_names = names(&["only.mkv"]);

    assert!(reorder_pending_queue("a", "c"));

    assert_eq!(lock_meta().queue_names, names(&["b.mkv", "c.mkv", "a.mkv"]));
}

// ═════════════════════════════════════════════════════════════════════════════
// Garde-fous pause / reprise / annulation / skip (sans process FFmpeg)
// ═════════════════════════════════════════════════════════════════════════════

#[test]
fn pause_is_refused_when_nothing_is_encoding() {
    let _g = fresh();
    assert!(!pause_ffmpeg_process());
    assert!(!PAUSE.load(Ordering::Acquire));
}

#[test]
fn pause_is_refused_without_a_child_process() {
    let _g = fresh();
    ENCODING.store(true, Ordering::Release);

    assert!(!pause_ffmpeg_process());
    assert!(!PAUSE.load(Ordering::Acquire));
}

#[test]
fn pause_is_refused_while_a_cancel_is_in_progress() {
    let _g = fresh();
    ENCODING.store(true, Ordering::Release);
    CANCEL.store(true, Ordering::Release);

    assert!(!pause_ffmpeg_process());
    assert!(!PAUSE.load(Ordering::Acquire));
}

#[test]
fn resume_is_refused_when_not_paused_or_without_a_child_process() {
    let _g = fresh();
    assert!(!resume_ffmpeg_process(), "rien en cours");

    ENCODING.store(true, Ordering::Release);
    assert!(!resume_ffmpeg_process(), "en cours mais pas en pause");

    PAUSE.store(true, Ordering::Release);
    assert!(!resume_ffmpeg_process(), "en pause mais plus de process");
    assert!(PAUSE.load(Ordering::Acquire), "le flag ne doit pas être effacé à tort");
}

#[test]
fn kill_is_a_noop_when_nothing_is_encoding() {
    let _g = fresh();
    lock_meta().current_out = Some("/out/x.mkv".to_string());

    assert_eq!(kill_ffmpeg_process(), None);
    assert!(!CANCEL.load(Ordering::Acquire), "pas d'annulation fantôme");
}

#[test]
fn kill_without_child_sets_cancel_and_returns_the_partial_output_path() {
    let _g = fresh();
    ENCODING.store(true, Ordering::Release);
    lock_meta().current_out = Some("/out/partial.mkv".to_string());

    assert_eq!(kill_ffmpeg_process().as_deref(), Some("/out/partial.mkv"));
    assert!(CANCEL.load(Ordering::Acquire));

    // Idempotent : un double appel (fermeture de fenêtre + bouton) est sans danger.
    assert_eq!(kill_ffmpeg_process().as_deref(), Some("/out/partial.mkv"));
    assert!(CANCEL.load(Ordering::Acquire));
}

#[test]
fn cancel_after_a_finished_encode_does_not_target_the_completed_output() {
    // Régression : `current_out` restait posé pendant les contrôles post-encodage (VMAF/SSIM,
    // vérification…). Annuler à ce moment-là renvoyait la sortie COMPLÈTE à
    // `cancel_encoding_and_cleanup`, qui la supprimait comme si elle était partielle.
    let _g = fresh();
    ENCODING.store(true, Ordering::Release);
    lock_meta().current_out = Some("/out/done.mkv".to_string());

    // Ce que fait la boucle d'encodage dès que FFmpeg a fini avec succès.
    release_current_output();

    assert_eq!(
        kill_ffmpeg_process(),
        None,
        "une sortie terminée ne doit plus être proposée au nettoyage des partiels"
    );
    assert!(
        CANCEL.load(Ordering::Acquire),
        "l'annulation doit quand même être prise en compte (file interrompue)"
    );
}

#[test]
fn release_current_output_is_idempotent_and_keeps_other_metadata() {
    let _g = fresh();
    {
        let mut m = lock_meta();
        m.current_file = "film.mkv".to_string();
        m.current_out = Some("/out/film.mkv".to_string());
        m.queue_names = names(&["film.mkv", "next.mkv"]);
    }

    release_current_output();
    release_current_output();

    let s = snapshot();
    assert_eq!(s.current_out, None);
    assert_eq!(s.current_file, "film.mkv");
    assert_eq!(s.queue_names, names(&["film.mkv", "next.mkv"]));
}

#[test]
fn cancel_during_an_encode_still_returns_the_partial_output() {
    // Garde-fou inverse : tant que FFmpeg tourne, le partiel DOIT rester ciblé par l'annulation.
    let _g = fresh();
    ENCODING.store(true, Ordering::Release);
    lock_meta().current_out = Some("/out/partial.mkv".to_string());

    assert_eq!(kill_ffmpeg_process().as_deref(), Some("/out/partial.mkv"));
}

#[test]
fn kill_clears_a_pending_pause_flag() {
    let _g = fresh();
    ENCODING.store(true, Ordering::Release);
    PAUSE.store(true, Ordering::Release);

    kill_ffmpeg_process();

    assert!(!PAUSE.load(Ordering::Acquire), "un état « en pause » fantôme bloquerait la suite");
    assert!(CANCEL.load(Ordering::Acquire));
}

#[test]
fn skip_is_refused_when_nothing_is_encoding_or_without_a_child_process() {
    let _g = fresh();
    assert!(!skip_ffmpeg_process());

    ENCODING.store(true, Ordering::Release);
    assert!(!skip_ffmpeg_process());

    assert!(!SKIP.load(Ordering::Acquire), "SKIP ne doit pas être posé sans process tué");
    assert!(!CANCEL.load(Ordering::Acquire), "skip n'est jamais une annulation");
}

// ═════════════════════════════════════════════════════════════════════════════
// Snapshot / reset / helpers f64
// ═════════════════════════════════════════════════════════════════════════════

#[test]
fn f64_helpers_round_trip_through_the_atomic() {
    let _g = fresh();
    for v in [0.0, 1.5, -3.25, 99.999, f64::MAX, f64::MIN_POSITIVE] {
        store_f64(&PERCENT, v);
        assert_eq!(load_f64(&PERCENT), v);
    }
}

#[test]
fn snapshot_reflects_atomics_and_metadata() {
    let _g = fresh();
    ENCODING.store(true, Ordering::Release);
    store_f64(&PERCENT, 42.5);
    store_f64(&SPEED, 1.5);
    store_f64(&REMAINING, 90.0);
    FILE_INDEX.store(2, Ordering::Relaxed);
    FILE_TOTAL.store(5, Ordering::Relaxed);
    {
        let mut m = lock_meta();
        m.current_file = "film.mkv".to_string();
        m.current_out = Some("/out/film.mkv".to_string());
        m.queue_names = names(&["film.mkv", "next.mkv"]);
    }

    let s = snapshot();
    assert!(s.encoding && !s.cancel && !s.skip && !s.pause);
    assert_eq!(s.child_pid, None);
    assert_eq!(s.percent, 42.5);
    assert_eq!(s.speed, 1.5);
    assert_eq!(s.remaining, 90.0);
    assert_eq!((s.file_index, s.file_total), (2, 5));
    assert_eq!(s.current_file, "film.mkv");
    assert_eq!(s.current_out.as_deref(), Some("/out/film.mkv"));
    assert_eq!(s.queue_names, names(&["film.mkv", "next.mkv"]));
}

#[test]
fn snapshot_reports_the_stored_pid_but_none_for_the_sentinel() {
    // Le PID n'est que LU ici : aucune commande de contrôle n'est appelée.
    let _g = fresh();
    assert_eq!(snapshot().child_pid, None);

    CHILD_PID.store(4242, Ordering::Release);
    assert_eq!(snapshot().child_pid, Some(4242));

    CHILD_PID.store(NO_PID, Ordering::Release);
    assert_eq!(snapshot().child_pid, None);
}

#[test]
fn reset_encoder_state_restores_every_default() {
    let _g = fresh();
    ENCODING.store(true, Ordering::Release);
    CANCEL.store(true, Ordering::Release);
    SKIP.store(true, Ordering::Release);
    PAUSE.store(true, Ordering::Release);
    store_f64(&PERCENT, 77.0);
    store_f64(&SPEED, 2.0);
    store_f64(&REMAINING, 10.0);
    FILE_INDEX.store(3, Ordering::Relaxed);
    FILE_TOTAL.store(9, Ordering::Relaxed);
    {
        let mut m = lock_meta();
        m.current_file = "x.mkv".to_string();
        m.current_out = Some("/out/x.mkv".to_string());
        m.queue_names = names(&["x.mkv"]);
    }

    reset_encoder_state();

    let s = snapshot();
    assert!(!s.encoding && !s.cancel && !s.skip && !s.pause);
    assert_eq!(s.child_pid, None);
    assert_eq!((s.percent, s.speed, s.remaining), (0.0, 0.0, 0.0));
    assert_eq!((s.file_index, s.file_total), (0, 0));
    assert_eq!(s.current_file, "");
    assert_eq!(s.current_out, None);
    assert!(s.queue_names.is_empty());
    assert_eq!(s.elapsed_secs, 0);
}

// ═════════════════════════════════════════════════════════════════════════════
// Avec un vrai process enfant (jamais un PID inventé)
// ═════════════════════════════════════════════════════════════════════════════

/// Tue et attend l'enfant à la destruction : aucun process orphelin, même si
/// une assertion échoue en cours de test.
struct Reaper(Child);

impl Drop for Reaper {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn spawn_sleeper() -> Reaper {
    #[cfg(windows)]
    let mut cmd = {
        let mut c = Command::new("ping");
        c.args(["-n", "60", "127.0.0.1"]);
        c
    };
    #[cfg(not(windows))]
    let mut cmd = {
        let mut c = Command::new("sleep");
        c.arg("60");
        c
    };
    let child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("impossible de lancer le process de test (ping / sleep)");
    Reaper(child)
}

/// Attend la fin du process (sans jamais bloquer indéfiniment).
fn wait_exit(r: &mut Reaper, timeout: Duration) -> Option<ExitStatus> {
    let start = Instant::now();
    while start.elapsed() < timeout {
        if let Ok(Some(status)) = r.0.try_wait() {
            return Some(status);
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    None
}

#[test]
fn kill_terminates_the_child_flags_cancel_and_releases_the_pid() {
    let _g = fresh();
    let mut child = spawn_sleeper();
    ENCODING.store(true, Ordering::Release);
    CHILD_PID.store(child.0.id(), Ordering::Release);
    lock_meta().current_out = Some("/out/partial.mkv".to_string());

    let out = kill_ffmpeg_process();

    assert_eq!(out.as_deref(), Some("/out/partial.mkv"));
    assert!(CANCEL.load(Ordering::Acquire));
    assert_eq!(CHILD_PID.load(Ordering::Acquire), NO_PID, "le PID doit être libéré");
    let status = wait_exit(&mut child, Duration::from_secs(5)).expect("le process doit être tué");
    assert!(!status.success());
}

#[test]
fn skip_terminates_only_the_current_file_without_cancelling_the_batch() {
    let _g = fresh();
    let mut child = spawn_sleeper();
    ENCODING.store(true, Ordering::Release);
    CHILD_PID.store(child.0.id(), Ordering::Release);
    PAUSE.store(true, Ordering::Release); // le skip doit aussi effacer une pause fantôme

    assert!(skip_ffmpeg_process());

    assert!(SKIP.load(Ordering::Acquire));
    assert!(!CANCEL.load(Ordering::Acquire), "skip ≠ annulation : la file continue");
    assert!(!PAUSE.load(Ordering::Acquire));
    assert_eq!(CHILD_PID.load(Ordering::Acquire), NO_PID);
    assert!(wait_exit(&mut child, Duration::from_secs(5)).is_some(), "le process doit être tué");

    assert!(!skip_ffmpeg_process(), "second appel : plus rien à tuer");
}

#[test]
fn pause_then_resume_toggles_the_flag_and_rejects_repeats() {
    let _g = fresh();
    let child = spawn_sleeper();
    ENCODING.store(true, Ordering::Release);
    CHILD_PID.store(child.0.id(), Ordering::Release);

    assert!(pause_ffmpeg_process());
    assert!(PAUSE.load(Ordering::Acquire));
    assert!(!pause_ffmpeg_process(), "déjà en pause");

    assert!(resume_ffmpeg_process());
    assert!(!PAUSE.load(Ordering::Acquire));
    assert!(!resume_ffmpeg_process(), "déjà repris");

    // Le process est encore en vie : pause/reprise ne tue rien.
    CHILD_PID.store(NO_PID, Ordering::Release); // évite tout signal ultérieur par un autre test
}

#[test]
fn kill_while_paused_wakes_the_process_then_terminates_it() {
    let _g = fresh();
    let mut child = spawn_sleeper();
    ENCODING.store(true, Ordering::Release);
    CHILD_PID.store(child.0.id(), Ordering::Release);

    assert!(pause_ffmpeg_process());
    assert!(PAUSE.load(Ordering::Acquire));

    kill_ffmpeg_process();

    assert!(!PAUSE.load(Ordering::Acquire), "la pause doit être levée avant le kill");
    assert!(CANCEL.load(Ordering::Acquire));
    assert!(
        wait_exit(&mut child, Duration::from_secs(5)).is_some(),
        "un process suspendu doit aussi pouvoir être tué"
    );
}