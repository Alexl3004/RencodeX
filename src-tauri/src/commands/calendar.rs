//! Envoi des animes du calendrier au Worker Discord (`release-calendar/`), qui ne les lit plus lui-même.
//!
//! Actif seulement sur le PC qui possède la clé : `npm run lier` (dossier du Worker) la dépose dans `calendar_key`.
//! Elle est chiffrée à la première lecture et ne sort jamais du Rust : l'interface sait seulement si elle existe.

use std::path::{Path, PathBuf};
use std::time::Duration;

const ANIME_URL: &str = "https://rencodex-release-calendar.rencodex.workers.dev/anime";

fn key_path() -> PathBuf {
    crate::utils::config_path().parent().unwrap_or_else(|| Path::new(".")).join("calendar_key")
}

/// Clé du fichier, chiffrée sur place si elle y est encore en clair. `None` : absente ou illisible.
fn read_key(path: &Path) -> Option<String> {
    let stored = std::fs::read_to_string(path).ok()?;
    let stored = stored.trim();
    let key = crate::crypto::decrypt_secret(stored);
    if key.is_empty() {
        return None;
    }
    if key == stored {
        let sealed = crate::crypto::seal_secret(&key, None);
        // Windows refuse de chiffrer : on garde le fichier tel quel plutôt que de perdre la clé.
        if !sealed.is_empty() {
            if let Err(e) = std::fs::write(path, sealed) {
                eprintln!("[calendrier] clé non chiffrée sur le disque : {e}");
            }
        }
    }
    Some(key)
}

/// Ce PC envoie-t-il ses animes au Worker ?
#[tauri::command]
pub fn calendar_sync_enabled() -> bool {
    read_key(&key_path()).is_some()
}

/// Remplace les animes du Worker. En cas d'erreur, le Worker garde la liste précédente ; l'appelant réessaie.
#[tauri::command]
pub async fn push_calendar_anime(entries: Vec<serde_json::Value>) -> Result<(), String> {
    let key = read_key(&key_path()).ok_or("clé absente")?;
    let client = reqwest::Client::builder().timeout(Duration::from_secs(15)).build().map_err(|e| e.to_string())?;
    let resp = client.put(ANIME_URL).bearer_auth(key).json(&entries).send().await.map_err(|e| e.to_string())?;
    match resp.status().as_u16() {
        200 => Ok(()),
        401 => Err("clé refusée : relancer « npm run lier » dans release-calendar".into()),
        status => Err(format!("HTTP {status}")),
    }
}

#[cfg(test)]
mod tests {
    use super::read_key;

    #[test]
    fn key_is_sealed_on_first_read_and_stays_readable() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("calendar_key");
        assert_eq!(read_key(&path), None);
        std::fs::write(&path, " ma-cle\r\n").unwrap();
        assert_eq!(read_key(&path).as_deref(), Some("ma-cle"));
        assert!(std::fs::read_to_string(&path).unwrap().starts_with("dpapi:"));
        assert_eq!(read_key(&path).as_deref(), Some("ma-cle"));
        std::fs::write(&path, "  ").unwrap();
        assert_eq!(read_key(&path), None);
    }
}
