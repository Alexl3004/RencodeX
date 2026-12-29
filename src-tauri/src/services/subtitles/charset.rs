//! Sous-titres externes qui ne sont pas en UTF-8 (vieux `.srt` français en Windows-1252) : FFmpeg les refuse
//! (« Invalid UTF-8 »). On lui donne une copie convertie, dans un dossier temporaire ; le fichier d'origine n'est jamais écrit.

use std::path::PathBuf;

use super::ass_style::decode_subtitle;
use crate::models::EncodeJob;

/// Copies converties d'un job : supprimées quand la garde est relâchée.
pub struct ConvertedFiles(Option<PathBuf>);

impl Drop for ConvertedFiles {
    fn drop(&mut self) {
        if let Some(dir) = self.0.take() {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

fn job_dir(job: &EncodeJob) -> PathBuf {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    (&job.job_id, &job.input_path).hash(&mut h);
    std::env::temp_dir().join("rencodex-utf8-subs").join(format!("{:016x}", h.finish()))
}

/// Texte converti, ou `None` si FFmpeg sait déjà lire le fichier : UTF-8, ou UTF-16 annoncé par son BOM.
fn converted(bytes: &[u8]) -> Option<String> {
    let utf16 = bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]);
    (!utf16 && std::str::from_utf8(bytes).is_err()).then(|| decode_subtitle(bytes))
}

/// Remplace dans le job les sous-titres externes à convertir. `None` = rien à faire (job inchangé). À appeler en DERNIER,
/// après le style et les coupes, qui écrivent déjà de l'UTF-8.
pub fn prepare(job: &EncodeJob) -> (ConvertedFiles, Option<EncodeJob>, Vec<String>) {
    let mut guard = ConvertedFiles(None);
    let mut out: Option<EncodeJob> = None;
    let mut warnings = Vec::new();
    for (i, ext) in job.external_subs.iter().enumerate() {
        // Illisible : FFmpeg dira lui-même pourquoi.
        let Some(text) = std::fs::read(&ext.path).ok().and_then(|b| converted(&b)) else { continue };
        let dir = job_dir(job);
        let path = dir.join(format!("ext-{i}.{}", if ext.codec == "ass" { "ass" } else { "srt" }));
        guard.0 = Some(dir.clone());
        match std::fs::create_dir_all(&dir).and_then(|_| std::fs::write(&path, text)) {
            Ok(()) => out.get_or_insert_with(|| job.clone()).external_subs[i].path = path.to_string_lossy().to_string(),
            Err(e) => warnings.push(format!("Sous-titre externe « {} » : accents non convertis ({e}).", crate::utils::filename_of(&ext.path))),
        }
    }
    (guard, out, warnings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seul_l_ancien_encodage_est_converti() {
        assert_eq!(converted(b"\xC9t\xE9 \x9Cuvre").as_deref(), Some("Été œuvre"));
        assert_eq!(converted("Été".as_bytes()), None);
        assert_eq!(converted(b"\xFF\xFEa\0"), None);
    }

    #[test]
    fn le_job_lit_la_copie_et_l_original_reste_intact() {
        let d = tempfile::tempdir().unwrap();
        let (old, ok) = (d.path().join("vieux.srt"), d.path().join("bon.srt"));
        std::fs::write(&old, b"\xC9t\xE9").unwrap();
        std::fs::write(&ok, "Été").unwrap();
        let mut job: EncodeJob = serde_json::from_str(include_str!("../../../../shared/encode_job_contract.json")).unwrap();
        job.job_id = "test-charset".into();
        job.external_subs[0].path = old.to_string_lossy().to_string();
        job.external_subs[1].path = ok.to_string_lossy().to_string();

        let (guard, out, warnings) = prepare(&job);
        let out = out.expect("job modifié");
        assert!(warnings.is_empty());
        let copy = out.external_subs[0].path.clone();
        assert_eq!(std::fs::read_to_string(&copy).unwrap(), "Été");
        assert_eq!(out.external_subs[1].path, job.external_subs[1].path);
        assert_eq!(std::fs::read(&old).unwrap(), b"\xC9t\xE9");
        drop(guard);
        assert!(!std::path::Path::new(&copy).exists());
    }
}
