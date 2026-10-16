//! Tests — action sur la SOURCE après vérification OK (`services::source_action`).
//!
//! Deux niveaux :
//!   - la DÉCISION (`plan`) est pure : on la teste exhaustivement ;
//!   - l'EXÉCUTION (`run`, `move_into`, `copy_then_remove`) travaille dans un dossier temporaire.
//!     La corbeille est injectée : on y branche un faux, rien ne part à la vraie corbeille.
//!
//! Invariant que tout ce fichier protège : la source n'est touchée QUE si la vérification est
//! activée ET OK ; à la moindre erreur, elle reste intacte.

use std::cell::RefCell;
use std::fs;
use std::path::{Path, PathBuf};

use rencodex::models::{EncodingPrefs, FileResult, VerifyStatus};
use rencodex::services::source_action::{
    copy_then_remove, hold_if_interrupted, is_move_dir, kept, move_into, plan, resolve_move_dir, run, Plan,
    SourceAction, DEFAULT_MOVE_DIR,
};

const STATUSES: [Option<VerifyStatus>; 4] = [
    None,
    Some(VerifyStatus::Ok),
    Some(VerifyStatus::Warning),
    Some(VerifyStatus::Failed),
];

fn write(path: &Path, content: &[u8]) {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).unwrap();
    }
    fs::write(path, content).unwrap();
}

/// Corbeille factice : enregistre l'appel, ne touche pas au disque.
fn fake_trash_ok(calls: &RefCell<Vec<PathBuf>>) -> impl Fn(&Path) -> Result<(), String> + '_ {
    move |p: &Path| {
        calls.borrow_mut().push(p.to_path_buf());
        Ok(())
    }
}

// ─── Valeurs par défaut ──────────────────────────────────────────────────────

#[test]
fn parse_defaults_to_keep() {
    assert_eq!(SourceAction::parse("keep"), SourceAction::Keep);
    assert_eq!(SourceAction::parse("move"), SourceAction::Move);
    assert_eq!(SourceAction::parse("trash"), SourceAction::Trash);
    // Inconnu / vide / casse différente / « delete » : jamais une action destructrice par accident.
    for raw in ["", "delete", "remove", "MOVE", "Trash", " move"] {
        assert_eq!(SourceAction::parse(raw), SourceAction::Keep, "{raw:?}");
    }
}

#[test]
fn prefs_default_to_the_historical_behaviour() {
    let p = EncodingPrefs::default();
    assert_eq!(p.source_action, "keep");
    assert_eq!(p.source_move_dir, "_originals");
    assert_eq!(DEFAULT_MOVE_DIR, "_originals");
}

#[test]
fn legacy_prefs_without_source_action_load_with_defaults() {
    // Une config enregistrée avant cette fonctionnalité doit se recharger en « source conservée ».
    let mut v = serde_json::to_value(EncodingPrefs::default()).unwrap();
    let o = v.as_object_mut().unwrap();
    assert!(o.remove("source_action").is_some() && o.remove("source_move_dir").is_some());
    let p: EncodingPrefs = serde_json::from_value(v).expect("champs optionnels");
    assert_eq!(p.source_action, "keep");
    assert_eq!(p.source_move_dir, "_originals");
}

// ─── Décision (pure) ─────────────────────────────────────────────────────────

#[test]
fn keep_never_does_anything() {
    for enabled in [false, true] {
        for st in STATUSES {
            assert_eq!(plan("keep", enabled, st, false, true), Plan::Nothing);
        }
    }
    // Valeur inconnue = keep.
    assert_eq!(plan("delete", true, Some(VerifyStatus::Ok), false, true), Plan::Nothing);
}

#[test]
fn verification_disabled_never_touches_the_source() {
    // Même avec un rapport « Ok » qui traînerait : vérification désactivée = aucune action.
    for action in ["move", "trash"] {
        for st in STATUSES {
            assert_eq!(plan(action, false, st, false, true), Plan::Nothing, "{action} {st:?}");
        }
    }
}

#[test]
fn only_an_ok_report_runs_the_action() {
    for (action, expected) in [("move", SourceAction::Move), ("trash", SourceAction::Trash)] {
        assert_eq!(
            plan(action, true, Some(VerifyStatus::Ok), false, true),
            Plan::Run(expected)
        );
        for st in [None, Some(VerifyStatus::Warning), Some(VerifyStatus::Failed)] {
            match plan(action, true, st, false, true) {
                Plan::Kept(a, reason) => {
                    assert_eq!(a, expected);
                    assert!(!reason.is_empty());
                }
                other => panic!("{action} {st:?} : attendu Kept, obtenu {other:?}"),
            }
        }
    }
}

#[test]
fn same_file_or_missing_output_keeps_the_source() {
    // Source == sortie : agir détruirait la sortie qu'on vient de produire.
    assert!(matches!(
        plan("trash", true, Some(VerifyStatus::Ok), true, true),
        Plan::Kept(SourceAction::Trash, _)
    ));
    // Sortie absente / vide : rien ne prouve qu'on a de quoi remplacer l'original.
    assert!(matches!(
        plan("move", true, Some(VerifyStatus::Ok), false, false),
        Plan::Kept(SourceAction::Move, _)
    ));
}

#[test]
fn exhaustive_run_only_when_every_condition_holds() {
    for action in ["keep", "move", "trash", "garbage"] {
        for enabled in [false, true] {
            for st in STATUSES {
                for same in [false, true] {
                    for has_data in [false, true] {
                        let runs = matches!(plan(action, enabled, st, same, has_data), Plan::Run(_));
                        let expected = (action == "move" || action == "trash")
                            && enabled
                            && st == Some(VerifyStatus::Ok)
                            && !same
                            && has_data;
                        assert_eq!(
                            runs, expected,
                            "action={action} enabled={enabled} st={st:?} same={same} data={has_data}"
                        );
                    }
                }
            }
        }
    }
}

// ─── Dossier de destination ──────────────────────────────────────────────────

#[test]
fn move_dir_resolution() {
    let root = std::env::temp_dir().join("rencodex_sa_resolve");
    let source = root.join("in").join("Film.mkv");
    let in_dir = root.join("in");

    // Vide / espaces → _originals à côté de la source.
    assert_eq!(resolve_move_dir(&source, ""), in_dir.join("_originals"));
    assert_eq!(resolve_move_dir(&source, "   "), in_dir.join("_originals"));
    // Relatif → à côté de la source.
    assert_eq!(resolve_move_dir(&source, "Anciens"), in_dir.join("Anciens"));
    assert_eq!(resolve_move_dir(&source, "  Anciens  "), in_dir.join("Anciens"));
    // Guillemets de « Copier le chemin » retirés.
    let abs = root.join("archives");
    let quoted = format!("\"{}\"", abs.display());
    assert_eq!(resolve_move_dir(&source, &quoted), abs);
    // Absolu → tel quel, indépendant de l'emplacement de la source.
    assert_eq!(resolve_move_dir(&source, abs.to_str().unwrap()), abs);
    assert_eq!(
        resolve_move_dir(&root.join("autre").join("X.mkv"), abs.to_str().unwrap()),
        abs
    );
}

// ─── Déplacement ─────────────────────────────────────────────────────────────

#[test]
fn move_relocates_the_source_and_creates_the_folder() {
    let tmp = tempfile::tempdir().unwrap();
    let source = tmp.path().join("in").join("Film.mkv");
    write(&source, b"original-bytes");
    let calls = RefCell::new(vec![]);

    let r = run(SourceAction::Move, &source, "_originals", "Film.mkv", &fake_trash_ok(&calls));

    assert_eq!(r.outcome, "moved");
    assert_eq!(r.action, "move");
    let target = PathBuf::from(r.target.clone().expect("chemin final"));
    assert_eq!(target, tmp.path().join("in").join("_originals").join("Film.mkv"));
    assert!(!source.exists(), "la source a quitté son dossier");
    assert_eq!(fs::read(&target).unwrap(), b"original-bytes", "contenu intact");
    assert!(r.message.contains("Film.mkv") && r.message.contains("_originals"), "{}", r.message);
    assert!(calls.borrow().is_empty(), "le déplacement n'utilise pas la corbeille");
}

#[test]
fn move_to_an_absolute_folder() {
    let tmp = tempfile::tempdir().unwrap();
    let source = tmp.path().join("in").join("Film.mkv");
    let dest = tmp.path().join("archives").join("2026");
    write(&source, b"x");

    let r = run(
        SourceAction::Move,
        &source,
        dest.to_str().unwrap(),
        "Film.mkv",
        &fake_trash_ok(&RefCell::new(vec![])),
    );

    assert_eq!(r.outcome, "moved");
    assert!(dest.join("Film.mkv").is_file());
    assert!(!source.exists());
}

#[test]
fn move_never_overwrites_an_existing_file() {
    let tmp = tempfile::tempdir().unwrap();
    let source = tmp.path().join("in").join("Film.mkv");
    let dest_dir = tmp.path().join("in").join("_originals");
    write(&source, b"NEW");
    write(&dest_dir.join("Film.mkv"), b"OLD");

    let r = run(
        SourceAction::Move,
        &source,
        "_originals",
        "Film.mkv",
        &fake_trash_ok(&RefCell::new(vec![])),
    );

    assert_eq!(r.outcome, "moved");
    assert_eq!(fs::read(dest_dir.join("Film.mkv")).unwrap(), b"OLD", "l'ancien fichier n'est pas écrasé");
    let target = PathBuf::from(r.target.unwrap());
    assert_eq!(target, dest_dir.join("Film (1).mkv"));
    assert_eq!(fs::read(&target).unwrap(), b"NEW");
    assert!(!source.exists());
}

#[test]
fn move_numbers_past_several_collisions() {
    let tmp = tempfile::tempdir().unwrap();
    let source = tmp.path().join("Film.mkv");
    let dest = tmp.path().join("d");
    write(&source, b"3");
    write(&dest.join("Film.mkv"), b"0");
    write(&dest.join("Film (1).mkv"), b"1");
    write(&dest.join("Film (2).mkv"), b"2");

    let target = move_into(&source, &dest).unwrap();
    assert_eq!(target, dest.join("Film (3).mkv"));
    for (name, body) in [("Film.mkv", "0"), ("Film (1).mkv", "1"), ("Film (2).mkv", "2")] {
        assert_eq!(fs::read(dest.join(name)).unwrap(), body.as_bytes());
    }
}

#[test]
fn move_failure_leaves_the_source_untouched() {
    let tmp = tempfile::tempdir().unwrap();
    let source = tmp.path().join("Film.mkv");
    write(&source, b"precious");
    // La « destination » est un fichier : le dossier ne peut pas être créé.
    let blocker = tmp.path().join("blocker");
    write(&blocker, b"i am a file");

    let r = run(
        SourceAction::Move,
        &source,
        blocker.to_str().unwrap(),
        "Film.mkv",
        &fake_trash_ok(&RefCell::new(vec![])),
    );

    assert_eq!(r.outcome, "failed");
    assert!(r.target.is_none());
    assert!(r.message.contains("source conservée"), "{}", r.message);
    assert_eq!(fs::read(&source).unwrap(), b"precious", "source intacte");
}

#[test]
fn missing_source_is_a_failure_not_a_panic() {
    let tmp = tempfile::tempdir().unwrap();
    let calls = RefCell::new(vec![]);
    for action in [SourceAction::Move, SourceAction::Trash] {
        let r = run(action, &tmp.path().join("absent.mkv"), "_o", "absent.mkv", &fake_trash_ok(&calls));
        assert_eq!(r.outcome, "failed");
    }
    assert!(calls.borrow().is_empty(), "rien à envoyer à la corbeille");
}

// ─── Corbeille ───────────────────────────────────────────────────────────────

#[test]
fn trash_calls_the_trasher_with_the_source_only() {
    let tmp = tempfile::tempdir().unwrap();
    let source = tmp.path().join("Film.mkv");
    write(&source, b"x");
    let calls = RefCell::new(vec![]);

    let r = run(SourceAction::Trash, &source, "_originals", "Film.mkv", &fake_trash_ok(&calls));

    assert_eq!(r.outcome, "trashed");
    assert_eq!(r.action, "trash");
    assert!(r.target.is_none());
    assert_eq!(*calls.borrow(), vec![source.clone()]);
    // Aucun dossier _originals n'est créé par la corbeille.
    assert!(!tmp.path().join("_originals").exists());
}

#[test]
fn trash_failure_is_reported_and_the_source_stays() {
    let tmp = tempfile::tempdir().unwrap();
    let source = tmp.path().join("Film.mkv");
    write(&source, b"keep me");
    let failing = |_: &Path| -> Result<(), String> { Err("corbeille indisponible".into()) };

    let r = run(SourceAction::Trash, &source, "", "Film.mkv", &failing);

    assert_eq!(r.outcome, "failed");
    assert!(r.message.contains("corbeille indisponible"), "{}", r.message);
    assert!(r.message.contains("source conservée"), "{}", r.message);
    assert_eq!(fs::read(&source).unwrap(), b"keep me");
}

// ─── Repli copie + suppression (autre volume) ────────────────────────────────

#[test]
fn copy_then_remove_moves_the_content() {
    let tmp = tempfile::tempdir().unwrap();
    let source = tmp.path().join("a.mkv");
    let target = tmp.path().join("b.mkv");
    write(&source, &vec![7u8; 200_000]);

    copy_then_remove(&source, &target).unwrap();

    assert!(!source.exists());
    assert_eq!(fs::read(&target).unwrap(), vec![7u8; 200_000]);
}

#[test]
fn copy_then_remove_failure_keeps_the_source_and_leaves_no_debris() {
    let tmp = tempfile::tempdir().unwrap();
    let source = tmp.path().join("a.mkv");
    write(&source, b"data");
    // Dossier parent inexistant : la copie échoue.
    let target = tmp.path().join("nope").join("b.mkv");

    assert!(copy_then_remove(&source, &target).is_err());
    assert_eq!(fs::read(&source).unwrap(), b"data");
    assert!(!target.exists());
}

// ─── Retour utilisateur ──────────────────────────────────────────────────────

#[test]
fn kept_result_explains_why_the_source_is_still_there() {
    let r = kept(SourceAction::Trash, "Film.mkv", "la vérification a échoué");
    assert_eq!(r.outcome, "kept");
    assert_eq!(r.action, "trash");
    assert!(r.target.is_none());
    assert_eq!(r.message, "Film.mkv : source conservée (la vérification a échoué).");
}

#[test]
fn file_result_payload_is_unchanged_when_no_action_is_configured() {
    // Défaut : la clé n'apparaît pas du tout, le payload `encode-file-done` reste celui d'avant.
    let mut fr = FileResult {
        job_id: "j".into(),
        path: "in.mkv".into(),
        name: "in.mkv".into(),
        status: "ok".into(),
        original_mb: 1.0,
        encoded_mb: 0.5,
        duration_secs: 10.0,
        encode_secs: 2.0,
        error_msg: None,
        verify: None,
        size_guard: None,
        source_action: None,
        quality_metric: None,
        quality_score: None,
    };
    let v = serde_json::to_value(&fr).unwrap();
    assert!(v.get("source_action").is_none());

    fr.source_action = Some(kept(SourceAction::Move, "in.mkv", "x"));
    let v = serde_json::to_value(&fr).unwrap();
    assert_eq!(v["source_action"]["outcome"], "kept");
    assert_eq!(v["source_action"]["action"], "move");
    assert!(v["source_action"].get("target").is_none());
}

// ─── Annulation / skip pendant les contrôles post-encodage ───────────────────

#[test]
fn an_interrupted_check_never_lets_the_source_go() {
    // Régression : annuler pendant VMAF/SSIM interrompait le calcul sans critère `quality` ;
    // le rapport restait `Ok` et la source partait quand même (corbeille / `_originals`).
    for action in [SourceAction::Move, SourceAction::Trash] {
        match hold_if_interrupted(Plan::Run(action), true) {
            Plan::Kept(a, reason) => {
                assert_eq!(a, action);
                assert!(!reason.is_empty());
            }
            other => panic!("la source aurait dû être conservée, obtenu {other:?}"),
        }
    }
}

#[test]
fn without_interruption_the_decision_is_unchanged() {
    for action in [SourceAction::Move, SourceAction::Trash] {
        assert_eq!(hold_if_interrupted(Plan::Run(action), false), Plan::Run(action));
    }
}

#[test]
fn interruption_leaves_the_other_decisions_untouched() {
    for interrupted in [false, true] {
        assert_eq!(hold_if_interrupted(Plan::Nothing, interrupted), Plan::Nothing);
        let kept_plan = Plan::Kept(SourceAction::Trash, "la vérification a échoué".into());
        assert_eq!(hold_if_interrupted(kept_plan.clone(), interrupted), kept_plan);
    }
}

#[test]
fn interrupted_check_end_to_end_keeps_the_source_and_never_calls_the_trash() {
    // Chaîne complète comme dans `start_encoding` : rapport Ok + sortie présente → `Run`,
    // puis l'interruption le transforme en « conservée » : la corbeille n'est jamais appelée.
    let calls = RefCell::new(Vec::new());
    let decision = plan("trash", true, Some(VerifyStatus::Ok), false, true);
    assert_eq!(decision, Plan::Run(SourceAction::Trash), "précondition");

    match hold_if_interrupted(decision, true) {
        Plan::Run(a) => {
            let _ = run(a, Path::new("jamais.mkv"), "", "jamais.mkv", &fake_trash_ok(&calls));
            panic!("la décision aurait dû être neutralisée");
        }
        Plan::Kept(a, _) => assert_eq!(a, SourceAction::Trash),
        Plan::Nothing => panic!("décision inattendue"),
    }
    assert!(calls.borrow().is_empty(), "la corbeille ne doit pas être appelée");
}

// ─── Dossier de déplacement exclu du scan ────────────────────────────────────

#[test]
fn default_move_dir_is_skipped_by_scan() {
    for cfg in ["", "   ", "_originals", "\"_originals\""] {
        assert!(is_move_dir(Path::new("in/_originals"), cfg), "{cfg:?}");
        assert!(is_move_dir(Path::new("in/sub/_originals"), cfg), "{cfg:?}");
    }
    // Insensible à la casse (Windows).
    assert!(is_move_dir(Path::new("in/_ORIGINALS"), "_originals"));
}

#[test]
fn other_folders_are_not_skipped() {
    assert!(!is_move_dir(Path::new("in/Films"), ""));
    assert!(!is_move_dir(Path::new("in/_originals_old"), ""));
    assert!(!is_move_dir(Path::new("in/my_originals"), "_originals"));
    assert!(!is_move_dir(Path::new(""), ""));
}

#[test]
fn custom_relative_move_dir_is_skipped() {
    assert!(is_move_dir(Path::new("in/Anciens"), "Anciens"));
    assert!(!is_move_dir(Path::new("in/_originals"), "Anciens"));
    // Relatif à plusieurs niveaux : le chemin doit se terminer par tous les niveaux.
    assert!(is_move_dir(Path::new("in/old/done"), "old/done"));
    assert!(!is_move_dir(Path::new("in/done"), "old/done"));
    // Un relatif qui remonte ne se reconnaît pas par son nom : jamais exclu.
    assert!(!is_move_dir(Path::new("in/backup"), "../backup"));
}

#[test]
fn absolute_move_dir_is_skipped_only_at_that_exact_path() {
    let abs = std::env::temp_dir().join("archive_originaux");
    let abs_s = abs.to_string_lossy().to_string();
    assert!(is_move_dir(&abs, &abs_s));
    assert!(!is_move_dir(&abs.join("sub"), &abs_s));
    assert!(!is_move_dir(&std::env::temp_dir().join("autre"), &abs_s));
    // Un dossier du même nom ailleurs n'est pas exclu.
    assert!(!is_move_dir(Path::new("in/archive_originaux"), &abs_s));
}
