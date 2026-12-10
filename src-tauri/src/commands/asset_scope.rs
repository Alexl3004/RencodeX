//! Autorisation dynamique, fichier par fichier, du protocole asset (lecture vidéo de la modale de calage).
//! Aucun motif large : le scope statique de `tauri.conf.json` est vide.
//!
//! Chemins acceptés : le fichier source déclaré par `probe_playback` (un seul à la fois) ou un fichier situé sous
//! `proxy_cache/`. Tout autre chemin est refusé.
//!
//! ⚠ Tauri n'expose pas de « retrait » d'une entrée autorisée : `forbid_file` ajoute une interdiction qui l'emporte
//! ensuite sur toute ré-autorisation (à vérifier à la main). `release_asset` n'appelle donc PAS `forbid_file`
//! (sinon rouvrir la même vidéo échouerait) : il retire le chemin de notre registre, et l'entrée de scope, limitée à
//! ce fichier exact, disparaît au redémarrage.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Manager};

static SOURCE: Mutex<Option<PathBuf>> = Mutex::new(None);
static ALLOWED: Mutex<Option<HashSet<PathBuf>>> = Mutex::new(None);

/// Retire le préfixe `\\?\` produit par `canonicalize` sous Windows.
fn plain(p: PathBuf) -> PathBuf {
    let s = p.to_string_lossy();
    match s.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC") => PathBuf::from(rest),
        _ => p,
    }
}

/// Déclare le fichier source de la lecture en cours (appelé par `probe_playback`).
pub fn register_source(path: &Path) {
    *SOURCE.lock().unwrap_or_else(|e| e.into_inner()) = std::fs::canonicalize(path).ok().map(plain);
}

/// Cœur testable : le chemin est-il autorisé ? Renvoie le chemin canonique.
pub fn check_allowed(path: &str, source: Option<&Path>, cache_root: &Path) -> Result<PathBuf, String> {
    let p = Path::new(path);
    let canon = std::fs::canonicalize(p).map_err(|_| "Fichier introuvable.".to_string())?;
    let canon = plain(canon);
    if !canon.is_file() {
        return Err("Ce chemin n'est pas un fichier.".into());
    }
    let root = std::fs::canonicalize(cache_root).map(plain).unwrap_or_else(|_| cache_root.to_path_buf());
    // `source` peut porter le préfixe `\\?\` (canonicalize) : on compare des chemins normalisés des deux côtés.
    let source = source.map(|s| plain(s.to_path_buf()));
    if (source.as_deref() == Some(canon.as_path())) || canon.starts_with(&root) {
        Ok(canon)
    } else {
        Err("Ce fichier n'est pas autorisé pour la lecture.".into())
    }
}

/// Même encodage que `convertFileSrc` (encodeURIComponent) pour le schéma `http://asset.localhost/`.
pub fn asset_url(path: &Path) -> String {
    let mut out = String::from("http://asset.localhost/");
    for b in path.to_string_lossy().as_bytes() {
        match *b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')' => out.push(*b as char),
            x => out.push_str(&format!("%{x:02X}")),
        }
    }
    out
}

#[tauri::command]
pub fn allow_asset_once(app: AppHandle, path: String) -> Result<String, String> {
    let source = SOURCE.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let canon = check_allowed(&path, source.as_deref(), &crate::services::media::proxy::proxy_cache_root())?;
    app.asset_protocol_scope().allow_file(&canon).map_err(|e| format!("Autorisation refusée : {e}"))?;
    ALLOWED.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashSet::new).insert(canon.clone());
    Ok(asset_url(&canon))
}

/// Idempotent : aucune erreur si le chemin n'était pas (ou plus) autorisé.
#[tauri::command]
pub fn release_asset(path: String) -> Result<(), String> {
    let canon = std::fs::canonicalize(&path).map(plain).unwrap_or_else(|_| PathBuf::from(&path));
    if let Some(set) = ALLOWED.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        set.remove(&canon);
    }
    let mut src = SOURCE.lock().unwrap_or_else(|e| e.into_inner());
    if src.as_deref() == Some(canon.as_path()) {
        *src = None;
    }
    Ok(())
}
