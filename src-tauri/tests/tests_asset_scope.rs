//! Tests — autorisation asset : seuls la source déclarée et les fichiers du cache proxy sont acceptés.

use rencodex::commands::asset_scope::{asset_url, check_allowed, release_asset};
use std::path::Path;

fn setup() -> (tempfile::TempDir, std::path::PathBuf, std::path::PathBuf, std::path::PathBuf) {
    let d = tempfile::tempdir().unwrap();
    let cache = d.path().join("proxy_cache");
    std::fs::create_dir_all(cache.join("abc")).unwrap();
    let src = d.path().join("film.mkv");
    std::fs::write(&src, b"x").unwrap();
    let extract = cache.join("abc").join("extract_0.mp4");
    std::fs::write(&extract, b"x").unwrap();
    (d, cache, src, extract)
}

#[test]
fn accepte_le_fichier_source_declare() {
    let (_d, cache, src, _) = setup();
    let canon = std::fs::canonicalize(&src).unwrap();
    assert!(check_allowed(src.to_str().unwrap(), Some(&canon), &cache).is_ok());
}

#[test]
fn accepte_un_extrait_du_cache_proxy() {
    let (_d, cache, _, extract) = setup();
    assert!(check_allowed(extract.to_str().unwrap(), None, &cache).is_ok());
}

#[test]
fn refuse_un_chemin_hors_dossier_autorise() {
    let (d, cache, src, _) = setup();
    let autre = d.path().join("secret.txt");
    std::fs::write(&autre, b"x").unwrap();
    let canon = std::fs::canonicalize(&src).unwrap();
    assert!(check_allowed(autre.to_str().unwrap(), Some(&canon), &cache).is_err());
    // Sans source déclarée, même le fichier vidéo est refusé.
    assert!(check_allowed(src.to_str().unwrap(), None, &cache).is_err());
}

#[test]
fn refuse_la_traversee_de_dossier() {
    let (d, cache, src, _) = setup();
    let canon = std::fs::canonicalize(&src).unwrap();
    let autre = d.path().join("secret.txt");
    std::fs::write(&autre, b"x").unwrap();
    let sneaky = cache.join("abc").join("..").join("..").join("secret.txt");
    assert!(check_allowed(sneaky.to_str().unwrap(), Some(&canon), &cache).is_err());
}

#[test]
fn refuse_fichier_absent_et_dossier() {
    let (d, cache, src, _) = setup();
    let canon = std::fs::canonicalize(&src).unwrap();
    assert!(check_allowed(d.path().join("absent.mkv").to_str().unwrap(), Some(&canon), &cache).is_err());
    assert!(check_allowed(cache.to_str().unwrap(), Some(&canon), &cache).is_err());
}

#[test]
fn release_est_idempotent() {
    assert!(release_asset("C:/n/existe/pas.mkv".into()).is_ok());
    assert!(release_asset("C:/n/existe/pas.mkv".into()).is_ok());
}

#[test]
fn url_asset_encode_comme_convert_file_src() {
    assert_eq!(asset_url(Path::new("C:\\Films\\Mon film.mkv")), "http://asset.localhost/C%3A%5CFilms%5CMon%20film.mkv");
}
