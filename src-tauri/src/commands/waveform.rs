//! Forme d'onde des pistes audio pour la frise du Studio (voir `services::media::waveform`).
//!
//! Un calcul par fichier, pour toutes ses pistes audio en une seule lecture. Une demande pour une autre piste du MÊME
//! fichier se branche sur le calcul en cours (rien n'est relancé) ; une demande pour un autre fichier l'annule.
//! Les pics de la piste demandée sont envoyés au fil du calcul sur `on_progress` (la frise se remplit), puis rendus
//! en octets bruts (ArrayBuffer côté front).

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::ipc::{Channel, Response};
use tokio::sync::Notify;
use tokio_util::sync::CancellationToken;

use crate::commands::settings::load_config;
use crate::services::media::waveform::{self, Priority};
use crate::utils::resolve_config;

#[derive(Default)]
struct JobState {
    /// Rangs calculés (canal i = piste `ranks[i]`).
    ranks: Vec<u32>,
    /// Pics partiels puis complets, par canal.
    peaks: Vec<Vec<u8>>,
    /// Fin du calcul : `Ok` ou message d'erreur.
    done: Option<Result<(), String>>,
}

struct Job {
    path: String,
    token: CancellationToken,
    state: Arc<Mutex<JobState>>,
    notify: Arc<Notify>,
}

static JOB: Mutex<Option<Job>> = Mutex::new(None);

#[derive(Clone, Serialize)]
pub struct PeaksChunk {
    /// Position du premier pic du morceau (en tranches de 10 ms).
    offset: usize,
    peaks: Vec<u8>,
}

/// Calcul en cours pour `path` (créé s'il n'existe pas ; un calcul d'un autre fichier est annulé).
fn job_for(path: &str, audio_count: u32, wanted: u32) -> (Arc<Mutex<JobState>>, Arc<Notify>) {
    let mut slot = JOB.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(j) = slot.as_ref() {
        let st = j.state.lock().unwrap_or_else(|e| e.into_inner());
        let usable = j.path == path && st.ranks.contains(&wanted) && !matches!(st.done, Some(Err(_)));
        drop(st);
        if usable {
            return (j.state.clone(), j.notify.clone());
        }
        j.token.cancel();
    }
    let ranks: Vec<u32> = if audio_count > wanted { (0..audio_count).collect() } else { vec![wanted] };
    let state = Arc::new(Mutex::new(JobState { ranks: ranks.clone(), ..Default::default() }));
    let notify = Arc::new(Notify::new());
    let token = CancellationToken::new();
    *slot = Some(Job { path: path.to_string(), token: token.clone(), state: state.clone(), notify: notify.clone() });

    let ffmpeg = resolve_config(load_config()).ffmpeg_path;
    let src = PathBuf::from(path);
    let (st, nt) = (state.clone(), notify.clone());
    tauri::async_runtime::spawn(async move {
        let publish = |acc: &waveform::MultiPeaks| {
            // Seuls les nouveaux pics sont ajoutés (pas de recopie de tout le tableau à chaque lecture).
            let mut s = st.lock().unwrap_or_else(|e| e.into_inner());
            let n = s.ranks.len();
            s.peaks.resize(n, Vec::new());
            for (c, peaks) in s.peaks.iter_mut().enumerate() {
                let have = peaks.len();
                peaks.extend_from_slice(&acc.channel(c)[have..]);
            }
            drop(s);
            nt.notify_waiters();
        };
        let mut res = waveform::run_pass(&ffmpeg, &src, &ranks, Priority::BelowNormal, token.clone(), publish).await;
        // Une piste illisible fait échouer la passe commune : on retente la seule piste demandée.
        if res.is_err() && ranks.len() > 1 && !token.is_cancelled() {
            {
                let mut s = st.lock().unwrap_or_else(|e| e.into_inner());
                s.ranks = vec![wanted];
                s.peaks.clear();
            }
            let publish1 = |acc: &waveform::MultiPeaks| {
                let mut s = st.lock().unwrap_or_else(|e| e.into_inner());
                s.peaks.resize(1, Vec::new());
                let have = s.peaks[0].len();
                s.peaks[0].extend_from_slice(&acc.channel(0)[have..]);
                drop(s);
                nt.notify_waiters();
            };
            res = waveform::run_pass(&ffmpeg, &src, &[wanted], Priority::BelowNormal, token.clone(), publish1).await;
        }
        let mut s = st.lock().unwrap_or_else(|e| e.into_inner());
        match res {
            Ok(p) => { s.peaks = p; s.done = Some(Ok(())); }
            Err(e) => s.done = Some(Err(e.to_string())),
        }
        drop(s);
        nt.notify_waiters();
    });
    (state, notify)
}

/// Pics 0..=255 de la piste audio de rang `audio_rank` (100 par seconde). `audio_count` : nombre de pistes audio du
/// fichier (toutes calculées dans la même lecture).
#[tauri::command]
pub async fn audio_peaks(path: String, audio_rank: u32, audio_count: Option<u32>, on_progress: Channel<PeaksChunk>) -> Result<Response, String> {
    let src = PathBuf::from(&path);
    if let Some(bytes) = waveform::cached_peaks(&src, audio_rank).await {
        return Ok(Response::new(bytes));
    }
    let (state, notify) = job_for(&path, audio_count.unwrap_or(1), audio_rank);
    let mut sent = 0usize;
    loop {
        let wake = notify.notified();
        tokio::pin!(wake);
        wake.as_mut().enable();
        {
            let s = state.lock().unwrap_or_else(|e| e.into_inner());
            let chan = s.ranks.iter().position(|&r| r == audio_rank);
            if let Some(c) = chan {
                if let Some(p) = s.peaks.get(c) {
                    // Morceaux d'au moins 5 s (500 tranches) pendant le calcul, le reste à la fin.
                    if p.len() >= sent + 500 || (s.done.is_some() && p.len() > sent) {
                        let _ = on_progress.send(PeaksChunk { offset: sent, peaks: p[sent..].to_vec() });
                        sent = p.len();
                    }
                }
            }
            match &s.done {
                Some(Ok(())) => {
                    return match chan.and_then(|c| s.peaks.get(c)) {
                        Some(p) => Ok(Response::new(p.clone())),
                        None => Err("Piste absente du calcul.".into()),
                    };
                }
                Some(Err(e)) => return Err(e.clone()),
                None => {}
            }
        }
        // Réveil à chaque lecture de ffmpeg ; garde-fou si un réveil était manqué.
        let _ = tokio::time::timeout(std::time::Duration::from_millis(500), wake).await;
    }
}

/// Pics d'une fenêtre [`start_ms`, `start_ms + duration_ms`[ de la piste : réponse en une fraction de seconde, pour la
/// partie visible de la frise pendant que `audio_peaks` parcourt le fichier.
#[tauri::command]
pub async fn audio_peaks_window(path: String, audio_rank: u32, start_ms: u64, duration_ms: u64) -> Result<Response, String> {
    let ffmpeg = resolve_config(load_config()).ffmpeg_path;
    // Au plus 5 min : au-delà, c'est la passe complète qui convient.
    waveform::window_peaks(&ffmpeg, &PathBuf::from(path), audio_rank, start_ms, duration_ms.min(300_000))
        .await
        .map(Response::new)
        .map_err(|e| e.to_string())
}

/// Préparation à l'avance en cours (une à la fois).
static PREPARE: Mutex<Option<CancellationToken>> = Mutex::new(None);

/// Met en cache l'onde de toutes les pistes audio du fichier, à la priorité la plus basse : le Studio l'affichera
/// aussitôt. `true` : rien ne manque plus ; `false` : interrompu (`cancel_prepare_audio_peaks`).
#[tauri::command]
pub async fn prepare_audio_peaks(path: String, audio_count: u32) -> Result<bool, String> {
    let src = PathBuf::from(&path);
    let mut missing = Vec::new();
    for rank in 0..audio_count {
        if waveform::cached_peaks(&src, rank).await.is_none() {
            missing.push(rank);
        }
    }
    if missing.is_empty() {
        return Ok(true);
    }
    let token = CancellationToken::new();
    if let Some(old) = PREPARE.lock().unwrap_or_else(|e| e.into_inner()).replace(token.clone()) {
        old.cancel();
    }
    let ffmpeg = resolve_config(load_config()).ffmpeg_path;
    match waveform::run_pass(&ffmpeg, &src, &missing, Priority::Idle, token, |_| {}).await {
        Ok(_) => Ok(true),
        Err(waveform::WaveformError::Cancelled) => Ok(false),
        Err(e) => Err(e.to_string()),
    }
}

/// Interrompt la préparation à l'avance (encodage lancé, Studio ouvert).
#[tauri::command]
pub fn cancel_prepare_audio_peaks() {
    if let Some(t) = PREPARE.lock().unwrap_or_else(|e| e.into_inner()).take() {
        t.cancel();
    }
}

/// Arrête le calcul en cours (Studio fermé).
#[tauri::command]
pub fn cancel_audio_peaks() {
    if let Some(j) = JOB.lock().unwrap_or_else(|e| e.into_inner()).take() {
        j.token.cancel();
    }
}
