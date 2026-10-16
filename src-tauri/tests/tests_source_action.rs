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

use rencodex::models::{EncodingPrefs, VerifyStatus};
use rencodex::services::source_action::{
    copy_then_remove, hold_if_interrupted, plan, run, Plan,
    SourceAction, 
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
