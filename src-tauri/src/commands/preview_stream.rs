//! Aperçu à la demande du calage (voir `services::media::preview_stream`).
//! `preview_stream_start` renvoie un identifiant et envoie le flux sur le canal `on_data` : des octets bruts (MP4
//! fragmenté) puis un message JSON de fin `{ "end": true }` ou d'erreur `{ "error": "…" }`.
//! `preview_stream_received` (débit), `preview_stream_pause` (contre-pression) et `preview_stream_stop` agissent par identifiant.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;

use tauri::ipc::{Channel, InvokeResponseBody, Response};
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

use crate::commands::settings::load_config;
use crate::services::media::preview_stream::{run_stream, still_frame, warm_up, Flow, StreamError, StreamSpec};
use crate::utils::resolve_config;

struct Ctl {
    cancel: CancellationToken,
    flow: watch::Sender<Flow>,
}

static NEXT_ID: AtomicU32 = AtomicU32::new(1);
static STREAMS: Mutex<Option<HashMap<u32, Ctl>>> = Mutex::new(None);

fn with_streams<R>(f: impl FnOnce(&mut HashMap<u32, Ctl>) -> R) -> R {
    let mut g = STREAMS.lock().unwrap_or_else(|e| e.into_inner());
    f(g.get_or_insert_with(HashMap::new))
}

/// Démarre un flux depuis `start_ms` (relatif au début du fichier). `audio_only` : piste audio seule. `codec` : codec
/// vidéo du fichier ; `copy` : le recopier sans réencodage (temps réels du fichier conservés).
#[tauri::command]
pub async fn preview_stream_start(
    path: String,
    start_ms: u64,
    audio_index: u32,
    audio_only: bool,
    codec: Option<String>,
    copy: Option<bool>,
    on_data: Channel<InvokeResponseBody>,
) -> Result<u32, String> {
    if !PathBuf::from(&path).is_file() {
        return Err("Fichier introuvable.".into());
    }
    let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    let cancel = CancellationToken::new();
    let (tx, rx) = watch::channel(Flow::default());
    with_streams(|m| m.insert(id, Ctl { cancel: cancel.clone(), flow: tx }));
    let ffmpeg = resolve_config(load_config()).ffmpeg_path;
    let spec = StreamSpec { src: path, start_ms, audio_index, audio_only, codec: codec.unwrap_or_default(), copy: copy.unwrap_or(false) };

    tauri::async_runtime::spawn(async move {
        let chan = on_data.clone();
        let res = run_stream(&ffmpeg, &spec, &cancel, rx, move |bytes| chan.send(InvokeResponseBody::Raw(bytes)).is_ok()).await;
        let msg = match res {
            Ok(()) => Some(serde_json::json!({ "end": true })),
            Err(StreamError::Cancelled) => None,
            Err(e) => Some(serde_json::json!({ "error": e.to_string() })),
        };
        if let Some(m) = msg {
            let _ = on_data.send(InvokeResponseBody::Json(m.to_string()));
        }
        with_streams(|m| m.remove(&id));
    });
    Ok(id)
}

/// Image clé la plus proche avant `start_ms`, en JPEG (octets bruts), montrée pendant le chargement d'un saut.
#[tauri::command]
pub async fn preview_frame(path: String, start_ms: u64) -> Result<Response, String> {
    let ffmpeg = resolve_config(load_config()).ffmpeg_path;
    still_frame(&ffmpeg, &path, start_ms).await.map(Response::new).map_err(|e| e.to_string())
}

/// Prépare la carte graphique pour l'aperçu (sans effet visible, voir `warm_up`).
#[tauri::command]
pub async fn warm_preview() {
    warm_up(&resolve_config(load_config()).ffmpeg_path).await;
}

#[tauri::command]
pub fn preview_stream_pause(id: u32, paused: bool) {
    with_streams(|m| {
        if let Some(c) = m.get(&id) {
            c.flow.send_modify(|f| f.paused = paused);
        }
    });
}

/// Total des octets reçus par le front : autorise la suite de l'envoi.
#[tauri::command]
pub fn preview_stream_received(id: u32, bytes: u64) {
    with_streams(|m| {
        if let Some(c) = m.get(&id) {
            c.flow.send_modify(|f| f.received = f.received.max(bytes));
        }
    });
}

#[tauri::command]
pub fn preview_stream_stop(id: u32) {
    if let Some(c) = with_streams(|m| m.remove(&id)) {
        c.cancel.cancel();
    }
}
