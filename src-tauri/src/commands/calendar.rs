//! Lien avec le Worker du calendrier (`release-calendar/`) : envoi des animes, qu'il ne lit plus lui-même, et de « Ma liste » ; contrôle du
//! calendrier Discord depuis la page Bot Discord. Le relais des commandes est dans `services/discord_relay.rs`.
//!
//! Actif seulement sur le PC qui possède la clé : `npm run lier` (dossier du Worker) la dépose dans `calendar_key`.
//! Elle est chiffrée à la première lecture et ne sort jamais du Rust : l'interface sait seulement si elle existe.

use std::path::{Path, PathBuf};
use std::time::Duration;

const WORKER_URL: &str = "https://rencodex-release-calendar.rencodex.workers.dev";

/// Adresse du Worker. En développement, `RENCODEX_CALENDAR_URL` vise un Worker local (`wrangler dev`).
pub(crate) fn worker_url(path: &str) -> String {
    let local = if cfg!(debug_assertions) { std::env::var("RENCODEX_CALENDAR_URL").ok() } else { None };
    format!("{}{path}", local.as_deref().unwrap_or(WORKER_URL))
}

/// Clé de ce PC ; `None` s'il n'est pas relié.
pub(crate) fn saved_key() -> Option<String> {
    read_key(&key_path())
}

fn client(timeout: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder().timeout(Duration::from_secs(timeout)).build().map_err(|e| e.to_string())
}

const KEY_REFUSED: &str = "clé refusée : relancer « npm run lier » dans release-calendar";

const OUTDATED: &str = "le Worker du calendrier n'est pas à jour";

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
    saved_key().is_some()
}

/// Remplace les animes du Worker. En cas d'erreur, le Worker garde la liste précédente ; l'appelant réessaie.
#[tauri::command]
pub async fn push_calendar_anime(entries: Vec<serde_json::Value>) -> Result<(), String> {
    put("/anime", &entries).await
}

/// Remplace « Ma liste » (identifiants des titres suivis) dans le Worker, qui prévient de leurs sorties sur Discord.
#[tauri::command]
pub async fn push_followed(ids: Vec<String>) -> Result<(), String> {
    put("/followed", &ids).await
}

async fn put<T: serde::Serialize + ?Sized>(path: &str, body: &T) -> Result<(), String> {
    let key = saved_key().ok_or("clé absente")?;
    let resp = client(15)?.put(worker_url(path)).bearer_auth(key).json(body).send().await.map_err(|e| e.to_string())?;
    match resp.status().as_u16() {
        200 => Ok(()),
        401 => Err(KEY_REFUSED.into()),
        404 => Err(OUTDATED.into()),
        status => Err(format!("HTTP {status}")),
    }
}

/// Action demandée au calendrier Discord ; `step` : source à relire (0 à 3), pour `refresh` seulement.
#[derive(serde::Deserialize, serde::Serialize)]
pub struct CalendarAction {
    action: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    step: Option<u8>,
    /// Réglages (`settings`) et pause, relus par le Worker champ par champ.
    #[serde(skip_serializing_if = "Option::is_none")]
    settings: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    paused: Option<bool>,
    /// Salon à essayer (`test`).
    #[serde(skip_serializing_if = "Option::is_none")]
    channel: Option<String>,
}

/// État du calendrier Discord, après `request` s'il y en a une. `sameBot` : le calendrier utilise le bot de l'app.
#[tauri::command]
pub async fn calendar_control(request: Option<CalendarAction>) -> Result<serde_json::Value, String> {
    let key = saved_key().ok_or("clé absente")?;
    let client = client(60)?;
    let url = worker_url("/control");
    let call = match &request {
        Some(r) => client.post(url).json(r),
        None => client.get(url),
    };
    let resp = call.bearer_auth(key).send().await.map_err(|_| "calendrier injoignable : vérifiez la connexion à Internet")?;
    let status = resp.status().as_u16();
    if status == 401 {
        return Err(KEY_REFUSED.into());
    }
    if status == 404 {
        return Err(OUTDATED.into());
    }
    let mut body: serde_json::Value = resp.json().await.map_err(|_| format!("réponse illisible (HTTP {status})"))?;
    if status != 200 {
        return Err(body["error"].as_str().map_or_else(|| format!("HTTP {status}"), str::to_string));
    }
    let own = bot_id(&crate::utils::resolve_config(crate::commands::settings::load_config()).discord_bot_token);
    body["sameBot"] = (own.is_some() && own.as_deref() == body["botId"].as_str()).into();
    Ok(body)
}

/// Identifiant du bot, lisible dans la première partie du token.
fn bot_id(token: &str) -> Option<String> {
    use base64::Engine as _;
    let token = crate::services::discord_bot::clean_token(token);
    let first = token.split('.').next()?.trim_end_matches('=');
    let id = String::from_utf8(base64::engine::general_purpose::STANDARD_NO_PAD.decode(first).ok()?).ok()?;
    (id.len() >= 17 && id.bytes().all(|b| b.is_ascii_digit())).then_some(id)
}

#[cfg(test)]
mod tests {
    use super::{bot_id, read_key};

    #[test]
    fn bot_id_comes_from_the_token() {
        assert_eq!(bot_id(" Bot MTIzNDU2Nzg5MDEyMzQ1Njc4.abc.def").as_deref(), Some("123456789012345678"));
        for bad in ["", "abc", "!!.a.b", "MTIz.a.b"] {
            assert_eq!(bot_id(bad), None, "{bad}");
        }
    }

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
