//! Contrôle du dossier de sortie, avant le lot (revue) et juste avant chaque FFmpeg.
//!
//! Sans lui, un chemin invalide (`Q:\dossier<>|?`), un lecteur absent ou un dossier protégé en
//! écriture étaient acceptés, et l'encodage échouait sur un message FFmpeg en anglais (« No such
//! file or directory », « Permission denied »). Un dossier valide mais absent est créé.

use std::path::{Component, Path, PathBuf};

use serde::Serialize;

/// État d'un dossier de sortie.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DirStatus {
    /// Existe et accepte l'écriture.
    Ok,
    /// N'existe pas encore, mais pourra être créé (l'ancêtre existant accepte l'écriture).
    Missing,
    /// Nom impossible sous Windows (caractère interdit, nom réservé, espace ou point final).
    InvalidName,
    /// Lecteur ou partage réseau introuvable.
    NoDrive,
    /// Le chemin désigne un fichier, pas un dossier.
    NotADirectory,
    /// Écriture refusée (droits, lecteur en lecture seule, accès contrôlé aux dossiers…).
    NotWritable,
}

impl DirStatus {
    /// Le dossier empêche-t-il d'écrire la sortie ?
    pub fn blocks(self) -> bool {
        !matches!(self, DirStatus::Ok | DirStatus::Missing)
    }

    /// Raison lisible, pour la revue et l'erreur du fichier.
    pub fn message(self) -> &'static str {
        match self {
            DirStatus::Ok => "dossier accessible en écriture",
            DirStatus::Missing => "dossier absent : il sera créé",
            DirStatus::InvalidName => "nom de dossier impossible sous Windows (caractères < > : \" | ? * interdits, nom réservé ou point final)",
            DirStatus::NoDrive => "lecteur ou partage réseau introuvable",
            DirStatus::NotADirectory => "le chemin désigne un fichier, pas un dossier",
            DirStatus::NotWritable => "écriture refusée dans ce dossier",
        }
    }
}

const RESERVED: [&str; 22] = [
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
    "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Un composant de chemin (nom de dossier) est-il accepté par Windows ?
fn valid_component(name: &str) -> bool {
    if name.is_empty() || name.ends_with(' ') || (name.ends_with('.') && name != "." && name != "..") {
        return false;
    }
    if name.chars().any(|c| c < ' ' || matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*')) {
        return false;
    }
    let stem = name.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
    !RESERVED.contains(&stem.as_str())
}

/// Validation du NOM seul, sans toucher au disque (pure, testable sur toute plateforme).
pub fn name_is_valid(dir: &str) -> bool {
    let p = Path::new(dir);
    if dir.trim().is_empty() || !p.has_root() && !matches!(p.components().next(), Some(Component::Prefix(_))) {
        return false;
    }
    p.components().all(|c| match c {
        Component::Normal(s) => s.to_str().is_some_and(valid_component),
        _ => true,
    })
}

/// Essai d'écriture réel : un petit fichier créé puis supprimé.
fn can_write(dir: &Path) -> bool {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.subsec_nanos())
        .unwrap_or(0);
    let probe = dir.join(format!(".rencodex-write-test-{}-{nanos}.tmp", std::process::id()));
    match std::fs::OpenOptions::new().write(true).create_new(true).open(&probe) {
        Ok(f) => {
            drop(f);
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

/// État du dossier `dir` (I/O bloquante : lecteur réseau…).
pub fn check_dir(dir: &str) -> DirStatus {
    if !name_is_valid(dir) {
        return DirStatus::InvalidName;
    }
    let path = Path::new(dir);
    if path.exists() {
        if !path.is_dir() {
            return DirStatus::NotADirectory;
        }
        return if can_write(path) { DirStatus::Ok } else { DirStatus::NotWritable };
    }
    // Absent : l'ancêtre existant le plus proche décide (il faut pouvoir y créer le dossier).
    let mut ancestor: Option<PathBuf> = path.parent().map(Path::to_path_buf);
    while let Some(a) = ancestor {
        if a.exists() {
            if !a.is_dir() {
                return DirStatus::NotADirectory;
            }
            return if can_write(&a) { DirStatus::Missing } else { DirStatus::NotWritable };
        }
        ancestor = a.parent().map(Path::to_path_buf);
    }
    DirStatus::NoDrive
}

/// Juste avant FFmpeg : crée le dossier de la sortie s'il manque. `Err` = message en français pour
/// le fichier (FFmpeg n'est alors pas lancé).
pub fn prepare_output_dir(output_path: &str) -> Result<(), String> {
    let Some(dir) = Path::new(output_path).parent().and_then(|d| d.to_str()) else {
        return Err("Dossier de sortie introuvable dans le chemin de sortie".into());
    };
    match check_dir(dir) {
        DirStatus::Ok => Ok(()),
        DirStatus::Missing => std::fs::create_dir_all(dir)
            .map_err(|e| format!("Dossier de sortie « {dir} » : création impossible ({e})")),
        s => Err(format!("Dossier de sortie « {dir} » : {}", s.message())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names() {
        assert!(name_is_valid(r"D:\Vidéos\Encodés"));
        assert!(name_is_valid(r"\\nas\partage\films"));
        assert!(!name_is_valid(r"Q:\dossier<>inexistant|?"));
        assert!(!name_is_valid(r"D:\a:b"));
        assert!(!name_is_valid(r"D:\CON\x"));
        assert!(!name_is_valid(r"D:\nul.txt"));
        assert!(!name_is_valid(r"D:\fin. "));
        assert!(!name_is_valid(r"D:\point."));
        assert!(!name_is_valid("relatif\\dossier"));
        assert!(!name_is_valid("   "));
    }

    #[test]
    fn existing_missing_and_file() {
        let t = tempfile::tempdir().unwrap();
        let root = t.path().to_str().unwrap().to_string();
        assert_eq!(check_dir(&root), DirStatus::Ok);
        let missing = t.path().join("a").join("b");
        assert_eq!(check_dir(missing.to_str().unwrap()), DirStatus::Missing);
        let file = t.path().join("f.txt");
        std::fs::write(&file, b"x").unwrap();
        assert_eq!(check_dir(file.to_str().unwrap()), DirStatus::NotADirectory);
        assert_eq!(check_dir(file.join("sous").to_str().unwrap()), DirStatus::NotADirectory);
        // L'essai d'écriture ne laisse rien derrière lui.
        assert_eq!(std::fs::read_dir(t.path()).unwrap().count(), 1);
    }

    #[test]
    fn prepare_creates_missing_dir_and_rejects_invalid() {
        let t = tempfile::tempdir().unwrap();
        let out = t.path().join("neuf").join("film.mkv");
        prepare_output_dir(out.to_str().unwrap()).unwrap();
        assert!(t.path().join("neuf").is_dir());
        let err = prepare_output_dir(r"Q:\dossier<>|?\film.mkv").unwrap_err();
        assert!(err.contains("impossible sous Windows"), "{err}");
    }
}
