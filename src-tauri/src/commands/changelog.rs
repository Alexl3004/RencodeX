use serde::{Deserialize, Serialize};
use std::time::Duration;

const NOTES_BASE: &str = "https://rencodex-updates.rencodex.workers.dev/notes";

#[derive(Serialize, Deserialize)]
pub struct ReleaseNotes {
    pub version: String,
    pub body: String,
    pub published_at: Option<String>,
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|e| e.to_string())
}

/// Toutes les releases publiées avec notes, de la plus récente à la plus ancienne.
#[tauri::command]
pub async fn fetch_all_release_notes() -> Result<Vec<ReleaseNotes>, String> {
    let resp = client()?
        .get(NOTES_BASE)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    resp.json::<Vec<ReleaseNotes>>().await.map_err(|e| e.to_string())
}