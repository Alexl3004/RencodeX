//! Mise en place de la sortie : dernier rempart avant qu'un fichier existant disparaisse.
//!
//! Une vidéo source de la file n'est JAMAIS remplacée, quel que soit le réglage « si la sortie existe » et même si
//! l'interface se trompe. Tout autre fichier remplacé part à la corbeille, sauf l'ancienne copie connue du fichier.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use super::collisions::{normalize_path_for_compare, numbered_output_path};

/// Fichiers à ne jamais remplacer. Compare le chemin tel quel et le chemin réel (lien, lecteur `subst`, nom court).
#[derive(Debug, Default, Clone)]
pub struct ProtectedFiles(HashSet<String>);

fn real_path(p: &str) -> Option<String> {
    let real = std::fs::canonicalize(p).ok()?;
    Some(normalize_path_for_compare(&real.to_string_lossy()))
}

impl ProtectedFiles {
    pub fn new<'a>(paths: impl IntoIterator<Item = &'a str>) -> Self {
        let mut set = Self::default();
        for p in paths {
            set.insert(p);
        }
        set
    }

    pub fn insert(&mut self, path: &str) {
        self.0.insert(normalize_path_for_compare(path));
        self.0.extend(real_path(path));
    }

    pub fn contains(&self, path: &str) -> bool {
        self.0.contains(&normalize_path_for_compare(path)) || real_path(path).is_some_and(|p| self.0.contains(&p))
    }
}

/// Que faire d'un fichier déjà présent sous le nom de la sortie ?
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Existing {
    /// Le garder : la sortie est numérotée.
    Keep,
    /// L'envoyer à la corbeille, puis prendre sa place (« Écraser »).
    Recycle,
    /// Le remplacer : c'est l'ancienne copie de ce même fichier.
    Replace,
}

/// Renomme `part` en `target` sans jamais détruire un fichier protégé. Renvoie le chemin final : « nom (N).ext » si le
/// fichier en place doit être gardé, ou si la corbeille ne peut pas le prendre.
pub fn place_output(
    part: &Path,
    target: &str,
    existing: Existing,
    protected: &[&ProtectedFiles],
    recycle: &dyn Fn(&Path) -> Result<(), String>,
) -> Result<PathBuf, String> {
    let exists = |p: &str| Path::new(p).exists();
    let free = !exists(target)
        || (!protected.iter().any(|p| p.contains(target))
            && match existing {
                Existing::Keep => false,
                Existing::Replace => true,
                Existing::Recycle => recycle(Path::new(target)).is_ok(),
            });
    let path = if free {
        target.to_string()
    } else {
        numbered_output_path(target, exists).ok_or_else(|| "aucun nom libre".to_string())?
    };
    std::fs::rename(part, &path).map_err(|e| e.to_string())?;
    Ok(PathBuf::from(path))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    fn scratch(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("rencodex-output-guard-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }
    fn file(dir: &Path, name: &str, content: &str) -> PathBuf {
        let p = dir.join(name);
        std::fs::write(&p, content).unwrap();
        p
    }
    fn read(p: &Path) -> String {
        std::fs::read_to_string(p).unwrap()
    }
    fn no_bin(_: &Path) -> Result<(), String> {
        panic!("la corbeille ne doit pas être appelée")
    }

    /// Deux fichiers de la file, la sortie du premier porte le nom du second : l'original reste intact partout.
    #[test]
    fn another_source_of_the_queue_is_never_replaced() {
        for existing in [Existing::Keep, Existing::Recycle, Existing::Replace] {
            let d = scratch("source");
            let (mkv, mp4) = (file(&d, "clip.mkv", "source mkv"), file(&d, "clip.mp4", "source mp4"));
            let mut protected = ProtectedFiles::new([mkv.to_str().unwrap(), mp4.to_str().unwrap()]);

            let first = place_output(&file(&d, "a.part", "sortie 1"), mp4.to_str().unwrap(), existing, &[&protected], &no_bin).unwrap();
            assert_eq!(first, d.join("clip (1).mp4"));
            assert_eq!(read(&mp4), "source mp4");

            // La sortie prévue du second est justement le nom que le premier vient de prendre.
            protected.insert(first.to_str().unwrap());
            let second = place_output(&file(&d, "b.part", "sortie 2"), first.to_str().unwrap(), existing, &[&protected], &no_bin).unwrap();
            assert_eq!((read(&first), read(&second)), ("sortie 1".into(), "sortie 2".into()));
            assert_eq!(read(&mkv), "source mkv");
            let _ = std::fs::remove_dir_all(&d);
        }
    }

    #[test]
    fn source_is_recognised_whatever_the_spelling() {
        let d = scratch("spelling");
        let src = file(&d, "Film.mp4", "source");
        let protected = ProtectedFiles::new([src.to_str().unwrap()]);
        let odd = format!("{}/./FILM.MP4", d.to_string_lossy().replace('\\', "/"));
        assert!(protected.contains(&odd));
        assert!(!protected.contains(d.join("Autre.mp4").to_str().unwrap()));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn overwrite_recycles_and_falls_back_to_a_number() {
        let d = scratch("recycle");
        let old = file(&d, "Film.mkv", "ancien");
        let binned = RefCell::new(Vec::new());
        let bin = |p: &Path| {
            binned.borrow_mut().push(read(p));
            std::fs::remove_file(p).map_err(|e| e.to_string())
        };
        let none = ProtectedFiles::default();
        let out = place_output(&file(&d, "a.part", "nouveau"), old.to_str().unwrap(), Existing::Recycle, &[&none], &bin).unwrap();
        assert_eq!((out == old, read(&old), binned.borrow().clone()), (true, "nouveau".into(), vec!["ancien".to_string()]));

        // Corbeille indisponible (disque réseau…) : rien n'est détruit.
        let full = |_: &Path| Err("corbeille indisponible".to_string());
        let out = place_output(&file(&d, "b.part", "encore"), old.to_str().unwrap(), Existing::Recycle, &[&none], &full).unwrap();
        assert_eq!((out, read(&old)), (d.join("Film (1).mkv"), "nouveau".into()));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn known_old_copy_is_replaced_and_unexpected_file_is_kept() {
        let d = scratch("replace");
        let old = file(&d, "Film.mkv", "ancien");
        let none = ProtectedFiles::default();
        let out = place_output(&file(&d, "a.part", "nouveau"), old.to_str().unwrap(), Existing::Replace, &[&none], &no_bin).unwrap();
        assert_eq!((out == old, read(&old)), (true, "nouveau".into()));
        // Fichier apparu pendant le lot, politique « Ignorer » ou « Numéroter » : gardé.
        let out = place_output(&file(&d, "b.part", "encore"), old.to_str().unwrap(), Existing::Keep, &[&none], &no_bin).unwrap();
        assert_eq!((out, read(&old)), (d.join("Film (1).mkv"), "nouveau".into()));
        let _ = std::fs::remove_dir_all(&d);
    }
}
