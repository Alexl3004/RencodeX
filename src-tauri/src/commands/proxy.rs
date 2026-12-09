//! Lecture vidéo de la modale de calage : sonde (`probe_playback`) et proxy ffmpeg (3 extraits H.264 + AAC).
//! Événements : `proxy-progress` { phase, extract_index, percent }, `proxy-extract` { extract, expected } (un extrait prêt,
//! émis AVANT la fin : la lecture peut démarrer), `proxy-done` { extracts, expected }, `proxy-error` { message }.

use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tokio_util::sync::CancellationToken;

use crate::commands::settings::load_config;
use crate::services::media::playback_probe::{probe_for_playback, PlaybackProbe};
use crate::services::media::proxy::{self, ProxyExtract};
use crate::utils::resolve_config;

#[derive(Debug, Clone, Serialize)]
pub struct ProxyState {
    /// "idle" | "generating" | "ready" | "error"
    pub status: &'static str,
    pub extracts: Vec<ProxyExtract>,
    pub error: Option<String>,
}

const IDLE: ProxyState = ProxyState { status: "idle", extracts: Vec::new(), error: None };

static STATE: Mutex<ProxyState> = Mutex::new(IDLE);
static TOKEN: Mutex<Option<CancellationToken>> = Mutex::new(None);

fn set_state(s: ProxyState) {
    *STATE.lock().unwrap_or_else(|e| e.into_inner()) = s;
}

/// Lit les métadonnées de lecture et déclare ce fichier comme SEULE source autorisée du protocole asset.
#[tauri::command]
pub async fn probe_playback(path: String) -> Result<PlaybackProbe, String> {
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err("Fichier introuvable.".into());
    }
    let probe = probe_for_playback(p.clone()).await.map_err(|e| e.to_string())?;
    crate::commands::asset_scope::register_source(&p);
    Ok(probe)
}

/// Lance la génération en arrière-plan (cache réutilisé s'il existe). `force` : régénère.
/// `duration_secs` : durée déjà connue du front (sonde de `probe_playback`) ; absente, on relance ffprobe.
#[tauri::command]
pub async fn start_proxy_generation(
    app: AppHandle,
    path: String,
    audio_index: u32,
    force: Option<bool>,
    duration_secs: Option<f64>,
) -> Result<(), String> {
    cancel_proxy_generation();
    let src = PathBuf::from(&path);
    let duration_secs = match duration_secs.filter(|d| d.is_finite() && *d > 0.0) {
        Some(d) => d,
        None => probe_for_playback(src.clone()).await.map_err(|e| e.to_string())?.duration,
    };
    let duration_ms = (duration_secs * 1000.0).round() as u64;
    let expected = proxy::plan_extracts(duration_ms).len();
    let cache_dir = proxy::proxy_cache_root().join(proxy::cache_key(&src, audio_index));
    let ffmpeg = resolve_config(load_config()).ffmpeg_path;

    let token = CancellationToken::new();
    *TOKEN.lock().unwrap_or_else(|e| e.into_inner()) = Some(token.clone());
    set_state(ProxyState { status: "generating", extracts: vec![], error: None });

    tauri::async_runtime::spawn(async move {
        let (app_p, app_e) = (app.clone(), app.clone());
        let res = proxy::generate_proxy_extracts(
            &ffmpeg, src, audio_index, duration_ms, cache_dir, force.unwrap_or(false), token.clone(),
            move |p| { let _ = app_p.emit("proxy-progress", p); },
            move |extract| { let _ = app_e.emit("proxy-extract", serde_json::json!({ "extract": extract, "expected": expected })); },
        )
        .await;
        match res {
            Ok(extracts) => {
                set_state(ProxyState { status: "ready", extracts: extracts.clone(), error: None });
                let _ = app.emit("proxy-done", serde_json::json!({ "extracts": extracts, "expected": expected }));
            }
            // Annulation : n'écrase l'état que si aucune nouvelle génération n'a pris le relais.
            Err(proxy::ProxyError::Cancelled) => {
                if TOKEN.lock().unwrap_or_else(|e| e.into_inner()).is_none() { set_state(IDLE); }
            }
            Err(e) => {
                let message = e.to_string();
                set_state(ProxyState { status: "error", extracts: vec![], error: Some(message.clone()) });
                let _ = app.emit("proxy-error", serde_json::json!({ "message": message }));
            }
        }
    });
    Ok(())
}

#[tauri::command]
pub fn cancel_proxy_generation() {
    if let Some(t) = TOKEN.lock().unwrap_or_else(|e| e.into_inner()).take() {
        t.cancel();
    }
}

#[tauri::command]
pub fn get_proxy_state() -> ProxyState {
    STATE.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

/// Vide tout le cache proxy (bouton « Forcer » / reset global).
#[tauri::command]
pub fn clear_proxy_cache() -> Result<(), String> {
    cancel_proxy_generation();
    let root = proxy::proxy_cache_root();
    if root.exists() {
        std::fs::remove_dir_all(&root).map_err(|e| e.to_string())?;
    }
    set_state(IDLE);
    Ok(())
}
