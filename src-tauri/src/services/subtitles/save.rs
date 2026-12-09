//! Enregistrement disque d'un sous-titre calé (Phase 7) : écriture `.part` puis renommage atomique.
//!
//! Aucune lecture, aucun ffmpeg : de l'I/O pure. L'écriture n'est autorisée que dans :
//! - le dossier de la vidéo ouverte dans la modale de calage ;
//! - le dossier de sortie configuré (`default_output_dir`) ;
//! - un dossier choisi par l'utilisateur via le dialogue natif (`choose_subtitle_dir`, registre ci-dessous).

use serde::Serialize;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

/// Dossiers choisis via le dialogue natif (le front ne peut pas en ajouter lui-même).
static CUSTOM_DIRS: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct SaveResult {
    /// Chemin final de l'écriture.
    pub path: String,
    /// `true` si un fichier existant a été remplacé.
    pub overwritten: bool,
}

/// Retire le préfixe `\\?\` produit par `canonicalize` sous Windows.
fn plain(p: PathBuf) -> PathBuf {
    let s = p.to_string_lossy();
    match s.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC") => PathBuf::from(rest),
        _ => p,
    }
}

fn canon(p: &Path) -> Option<PathBuf> {
    std::fs::canonicalize(p).ok().map(plain)
}

fn key(p: &Path) -> String {
    p.to_string_lossy().to_lowercase()
}

/// Mémorise un dossier choisi par l'utilisateur (dialogue natif). Le dossier doit exister.
pub fn register_dir(dir: &Path) -> Result<(), String> {
    let c = canon(dir).filter(|c| c.is_dir()).ok_or("Dossier introuvable.")?;
    let mut v = CUSTOM_DIRS.lock().unwrap_or_else(|e| e.into_inner());
    if !v.iter().any(|d| key(d) == key(&c)) {
        v.push(c);
    }
    Ok(())
}

/// Vide le registre (tests).
#[allow(dead_code)]
pub fn clear_registered_dirs() {
    CUSTOM_DIRS.lock().unwrap_or_else(|e| e.into_inner()).clear();
}

/// Dossiers autorisés : dossier de la vidéo, dossier de sortie configuré (s'il est renseigné), dossiers choisis.
pub fn allowed_dirs(video_path: &str, output_dir: &str) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    if let Some(parent) = Path::new(video_path).parent() {
        if let Some(c) = canon(parent) {
            out.push(c);
        }
    }
    if !output_dir.trim().is_empty() {
        if let Some(c) = canon(Path::new(output_dir.trim())) {
            out.push(c);
        }
    }
    out.extend(CUSTOM_DIRS.lock().unwrap_or_else(|e| e.into_inner()).iter().cloned());
    out
}

/// Valide `path` : absolu, sans `..`, extension `.srt` ou `.ass`, dossier parent existant ET autorisé.
pub fn check_target(path: &str, allowed: &[PathBuf]) -> Result<PathBuf, String> {
    let p = Path::new(path);
    if !p.is_absolute() {
        return Err("Chemin de destination invalide.".into());
    }
    if p.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err("Chemin de destination invalide (« .. » interdit).".into());
    }
    let is_sub = p.extension().is_some_and(|e| e.eq_ignore_ascii_case("srt") || e.eq_ignore_ascii_case("ass"));
    if !is_sub || p.file_name().is_none() {
        return Err("Seuls les fichiers .srt et .ass peuvent être enregistrés.".into());
    }
    let parent = p.parent().ok_or("Chemin de destination invalide.")?;
    let parent = canon(parent).filter(|c| c.is_dir()).ok_or("Le dossier de destination est introuvable.")?;
    if !allowed.iter().any(|a| key(a) == key(&parent)) {
        return Err("Ce dossier n'est pas autorisé pour l'enregistrement.".into());
    }
    Ok(parent.join(p.file_name().unwrap()))
}

/// Écrit `content` (UTF-8, sans BOM) dans `<path>.part` puis renomme en `path`.
/// Erreur d'écriture ou de renommage → le `.part` est supprimé.
pub fn write_subtitle(path: &str, content: &str, overwrite: bool, allowed: &[PathBuf]) -> Result<SaveResult, String> {
    let target = check_target(path, allowed)?;
    let existed = target.exists();
    if existed && !overwrite {
        return Err("Le fichier existe déjà.".into());
    }
    let mut part = target.clone().into_os_string();
    part.push(".part");
    let part = PathBuf::from(part);

    let body = content.strip_prefix('\u{feff}').unwrap_or(content);
    if let Err(e) = std::fs::write(&part, body.as_bytes()) {
        let _ = std::fs::remove_file(&part);
        return Err(format!("Écriture impossible : {e}"));
    }
    // `rename` remplace la destination sous Windows (cas « overwrite »).
    if let Err(e) = std::fs::rename(&part, &target) {
        let _ = std::fs::remove_file(&part);
        return Err(format!("Écriture impossible : {e}"));
    }
    Ok(SaveResult { path: target.to_string_lossy().to_string(), overwritten: existed })
}
