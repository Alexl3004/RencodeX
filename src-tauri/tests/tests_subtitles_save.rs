//! Tests — enregistrement du sous-titre calé : `.part` + renommage, collisions, dossiers autorisés.

use rencodex::services::subtitles::save::{allowed_dirs, check_target, clear_registered_dirs, register_dir, write_subtitle};
use std::path::PathBuf;

fn setup() -> (tempfile::TempDir, PathBuf, Vec<PathBuf>) {
    let d = tempfile::tempdir().unwrap();
    let video = d.path().join("film.mkv");
    std::fs::write(&video, b"x").unwrap();
    let allowed = allowed_dirs(&video.to_string_lossy(), "");
    (d, video, allowed)
}

fn target(d: &tempfile::TempDir, name: &str) -> String {
    d.path().join(name).to_string_lossy().to_string()
}

#[test]
fn ecrit_le_fichier_sans_part_residuel() {
    let (d, _v, allowed) = setup();
    let t = target(&d, "film.fre.srt");
    let r = write_subtitle(&t, "1\n00:00:01,000 --> 00:00:02,000\nÉté\n", false, &allowed).unwrap();
    assert!(!r.overwritten);
    assert_eq!(std::fs::read_to_string(&t).unwrap(), "1\n00:00:01,000 --> 00:00:02,000\nÉté\n");
    assert!(!d.path().join("film.fre.srt.part").exists());
}

#[test]
fn refuse_si_le_fichier_existe_sans_overwrite() {
    let (d, _v, allowed) = setup();
    let t = target(&d, "film.fre.srt");
    std::fs::write(&t, "ancien").unwrap();
    let e = write_subtitle(&t, "nouveau", false, &allowed).unwrap_err();
    assert!(e.contains("existe déjà"));
    assert_eq!(std::fs::read_to_string(&t).unwrap(), "ancien");
}

#[test]
fn ecrase_avec_overwrite() {
    let (d, _v, allowed) = setup();
    let t = target(&d, "film.fre.srt");
    std::fs::write(&t, "ancien").unwrap();
    let r = write_subtitle(&t, "nouveau", true, &allowed).unwrap();
    assert!(r.overwritten);
    assert_eq!(std::fs::read_to_string(&t).unwrap(), "nouveau");
}

#[test]
fn refuse_le_path_traversal_et_les_dossiers_non_autorises() {
    let (d, _v, allowed) = setup();
    let sub = d.path().join("sous");
    std::fs::create_dir_all(&sub).unwrap();
    let traversal = format!("{}/sous/../evil.srt", d.path().to_string_lossy());
    assert!(check_target(&traversal, &allowed).is_err());
    // Un sous-dossier du dossier de la vidéo n'est PAS autorisé.
    assert!(check_target(&sub.join("x.srt").to_string_lossy(), &allowed).is_err());
    // Autre dossier, chemin relatif, mauvaise extension.
    let other = tempfile::tempdir().unwrap();
    assert!(check_target(&other.path().join("x.srt").to_string_lossy(), &allowed).is_err());
    assert!(check_target("x.srt", &allowed).is_err());
    assert!(check_target(&target(&d, "x.txt"), &allowed).is_err());
}

#[test]
fn accepte_un_dossier_enregistre_via_le_dialogue() {
    let (_d, _v, allowed) = setup();
    let other = tempfile::tempdir().unwrap();
    let t = other.path().join("x.fre.srt").to_string_lossy().to_string();
    assert!(write_subtitle(&t, "a", false, &allowed).is_err());
    register_dir(other.path()).unwrap();
    let allowed2 = allowed_dirs("", "");
    assert!(write_subtitle(&t, "a", false, &allowed2).is_ok());
    clear_registered_dirs();
}

#[test]
fn erreur_de_renommage_supprime_le_part() {
    let (d, _v, allowed) = setup();
    // Un dossier occupe le nom cible : le renommage échoue, le `.part` ne doit pas rester.
    let t = target(&d, "film.fre.srt");
    std::fs::create_dir(&t).unwrap();
    assert!(write_subtitle(&t, "x", true, &allowed).is_err());
    assert!(!d.path().join("film.fre.srt.part").exists());
}

#[test]
fn utf8_sans_bom() {
    let (d, _v, allowed) = setup();
    let t = target(&d, "film.fre.srt");
    write_subtitle(&t, "\u{feff}é", false, &allowed).unwrap();
    let b = std::fs::read(&t).unwrap();
    assert_eq!(b, "é".as_bytes());
    assert!(!b.starts_with(&[0xEF, 0xBB, 0xBF]));
}
