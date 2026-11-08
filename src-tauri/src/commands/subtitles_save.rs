//! Commandes d'enregistrement d'un sous-titre calé (Phase 7).
//! - `choose_subtitle_dir` : dialogue natif de choix de dossier ; le dossier choisi est mémorisé côté Rust.
//! - `save_synced_subtitle` : écriture `.part` + renommage atomique, limitée aux dossiers autorisés.

use crate::services::subtitles::save::{self, SaveResult};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
pub async fn choose_subtitle_dir(app: AppHandle) -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || app.dialog().file().blocking_pick_folder())
        .await
        .map_err(|e| e.to_string())?;
    let Some(fp) = picked else { return Ok(None) };
    let dir = fp.into_path().map_err(|e| e.to_string())?;
    save::register_dir(&dir)?;
    Ok(Some(dir.to_string_lossy().to_string()))
}

/// `video_path` : vidéo de la modale (son dossier est autorisé). Le dossier de sortie configuré l'est aussi.
#[tauri::command]
pub async fn save_synced_subtitle(path: String, content: String, overwrite: bool, video_path: String) -> Result<SaveResult, String> {
    let cfg = super::settings::load_config();
    let allowed = save::allowed_dirs(&video_path, &cfg.default_output_dir);
    tauri::async_runtime::spawn_blocking(move || save::write_subtitle(&path, &content, overwrite, &allowed))
        .await
        .map_err(|e| e.to_string())?
}
