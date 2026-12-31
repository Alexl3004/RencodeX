//! Suivi d'un FFmpeg en cours, extrait de `start_encoding` : fin de stderr gardée pour les rapports d'erreur, et boucle
//! de progression (pourcentage, vitesse, temps restant, messages Discord d'avancement). Même comportement qu'avant.

use std::collections::VecDeque;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};

use crate::commands::settings::load_config;
use crate::models::{AppConfig, ProgressEvent};
use crate::naming::regex::{FFMPEG_FRAME, FFMPEG_OUT_TIME};
use crate::services::eta::{compute_eta, RateEstimator};
use crate::services::notify::discord_notify_progress;
use crate::state::{store_f64, CANCEL, PERCENT, REMAINING, SPEED};
use crate::utils::resolve_config;

/// Lignes de stderr gardées : les plus récentes, seules utiles pour diagnostiquer une erreur. Mémoire bornée à ~1 Mo
/// dans le pire cas (500 lignes × 2 048 octets), quelle que soit la durée de l'encodage.
const STDERR_MAX_LINES: usize = 500;
const STDERR_MAX_LINE_BYTES: usize = 2048;

/// stderr de FFmpeg drainé en arrière-plan dans un tampon circulaire borné.
pub(super) struct StderrTail {
    buf: Arc<Mutex<VecDeque<String>>>,
    task: tokio::task::JoinHandle<()>,
}

impl StderrTail {
    pub(super) fn spawn<R: AsyncRead + Unpin + Send + 'static>(stderr: R) -> Self {
        let buf = Arc::new(Mutex::new(VecDeque::<String>::with_capacity(STDERR_MAX_LINES + 1)));
        let ring_ref = buf.clone();
        let task = tokio::spawn(async move {
            let mut reader = BufReader::new(stderr);
            let mut err_line = String::new();
            while let Ok(n) = reader.read_line(&mut err_line).await {
                if n == 0 { break; }
                // Tronquer les lignes anormalement longues (bannières, dumps hex…)
                let stored = if err_line.len() > STDERR_MAX_LINE_BYTES {
                    format!("{}…[tronqué]\n", &err_line[..STDERR_MAX_LINE_BYTES])
                } else {
                    err_line.clone()
                };
                if let Ok(mut ring) = ring_ref.lock() {
                    if ring.len() >= STDERR_MAX_LINES {
                        ring.pop_front(); // éjecte la plus ancienne
                    }
                    ring.push_back(stored);
                }
                err_line.clear();
            }
        });
        Self { buf, task }
    }

    /// Attend la fin de la lecture, puis rend les dernières lignes en un seul texte (`None` si vide).
    pub(super) async fn finish(self) -> Option<String> {
        let _ = self.task.await;
        self.buf.lock().ok().and_then(|ring| {
            if ring.is_empty() { return None; }
            let joined: String = ring.iter().map(|s| s.as_str()).collect::<Vec<_>>().join("");
            if joined.trim().is_empty() { None } else { Some(joined) }
        })
    }
}

/// Ce que la boucle de progression doit savoir du fichier en cours.
pub(super) struct ProgressCtx<'a> {
    pub app: &'a AppHandle,
    pub job_id: &'a str,
    pub idx: usize,
    pub total: usize,
    pub file_name: &'a str,
    pub file_duration: f64,
    pub file_fps: f64,
    pub file_start: crate::state::WorkClock,
    pub discord_on: bool,
}

/// Lit la progression de FFmpeg (`-progress pipe:1`) jusqu'à la fin du flux ou l'annulation du lot. Émet
/// `encode-progress` (au plus toutes les 800 ms, et à chaque bloc `progress=`), tient à jour les compteurs partagés, et
/// envoie l'avancement sur Discord à l'intervalle réglé. La config est relue toutes les 5 s (changements Discord en
/// plein fichier) : `cfg` reste à jour pour l'appelant.
pub(super) async fn follow<R: AsyncRead + Unpin>(stdout: R, ctx: &ProgressCtx<'_>, cfg: &mut AppConfig, rate_est: &mut RateEstimator) {
    let mut reader = BufReader::new(stdout);
    let mut line = String::new();
    let re_frame = &*FFMPEG_FRAME;
    let re_out_time = &*FFMPEG_OUT_TIME;

    let mut current_frame: Option<f64> = None;
    let mut out_time_us: Option<f64> = None;
    let mut encoded_bytes: Option<u64> = None;
    let mut last_emit = Instant::now();
    let mut last_discord_progress = Instant::now();
    // Réglages modifiés pendant l'encodage (ex. intervalle Discord) : vérifiés toutes les 5 s, mais relus seulement
    // si config.json a changé (date de modification). `None` au départ : une première relecture a lieu au premier
    // contrôle, comme avant.
    let mut last_cfg_check = Instant::now();
    let mut cfg_mtime: Option<std::time::SystemTime> = None;
    let (file_duration, file_fps) = (ctx.file_duration, ctx.file_fps);
    let total_frames = (file_duration * file_fps).max(1.0);

    loop {
        line.clear();
        match reader.read_line(&mut line).await {
            Ok(0) | Err(_) => break,
            Ok(_) => {}
        }

        // Chemin chaud : lecture atomique, aucun lock, aucune contention.
        if CANCEL.load(Ordering::Relaxed) { break; }

        let l = line.trim();

        if let Some(cap) = re_frame.captures(l) {
            if let Ok(f) = cap[1].parse::<f64>() {
                current_frame = Some(f);
            }
        }
        if let Some(cap) = re_out_time.captures(l) {
            if let Ok(us) = cap[1].parse::<f64>() {
                out_time_us = Some(us / 1_000_000.0);
            }
        }
        encoded_bytes = parse_total_size(l).or(encoded_bytes);
        let is_progress_line = l.starts_with("progress=");
        let should_emit = is_progress_line || last_emit.elapsed() >= Duration::from_millis(800);
        if !should_emit { continue; }
        last_emit = Instant::now();

        // Avancement : out_time_us, sinon frame/fps, sinon 0. Pas de progression « inventée » à partir du temps
        // écoulé : avant la première donnée réelle, on affiche 0 % et pas d'ETA.
        let done = out_time_us.filter(|&t| t > 0.0)
            .or_else(|| current_frame.filter(|&f| f > 0.0).map(|f| f / file_fps))
            .unwrap_or(0.0)
            .min(file_duration);

        // Un point par bloc `progress=` (1/s avec -stats_period 1).
        if is_progress_line {
            rate_est.push(ctx.file_start.elapsed().as_secs_f64(), done);
        }

        let percent = if file_duration > 0.0 {
            (done / file_duration * 100.0).clamp(0.0, 99.9)
        } else if total_frames > 0.0 {
            (current_frame.unwrap_or(0.0) / total_frames * 100.0).clamp(0.0, 99.9)
        } else {
            0.0
        };

        // Somme des durées des jobs encore en attente, relue depuis la file partagée (elle peut avoir été réordonnée ;
        // sa longueur, elle, ne change pas, donc la somme reste exacte).
        let remaining_next: f64 = crate::state::pending_durations_sum();

        // `None` tant que la vitesse est inconnue : l'UI affiche « — » (remaining = 0 et speed = 0) au lieu d'un
        // nombre faux.
        let rate = rate_est.rate();
        let (remaining_file, remaining_total) =
            compute_eta(rate, file_duration, done, remaining_next).unwrap_or((0.0, 0.0));
        let avg_speed = rate.unwrap_or(0.0);

        // Stores atomiques indépendants, pas de lock : la lecture de CANCEL reste sans contention.
        store_f64(&PERCENT, percent);
        store_f64(&SPEED, avg_speed);
        store_f64(&REMAINING, remaining_total);

        let _ = ctx.app.emit("encode-progress", ProgressEvent {
            job_id: ctx.job_id.to_string(),
            file_index: ctx.idx,
            file_total: ctx.total,
            file_name: ctx.file_name.to_string(),
            percent,
            speed: avg_speed,
            remaining_file,
            remaining_total,
            encoded_bytes,
        });

        if last_cfg_check.elapsed() >= Duration::from_secs(5) {
            let mtime = config_mtime();
            if mtime.is_none() || mtime != cfg_mtime {
                *cfg = resolve_config(load_config());
                cfg_mtime = mtime;
            }
            last_cfg_check = Instant::now();
        }
        let progress_interval = cfg.discord_progress_interval.max(10);

        if ctx.discord_on
            && cfg.discord_messages_on()
            && cfg.discord_notify_progress
            && !cfg.discord_bot_token.is_empty()
            && !cfg.discord_log_channel_id.is_empty()
            && last_discord_progress.elapsed() >= Duration::from_secs(progress_interval)
        {
            last_discord_progress = Instant::now();
            let token = cfg.discord_bot_token.clone();
            let channel = cfg.discord_log_channel_id.clone();
            let fname = ctx.file_name.to_string();
            let elapsed_file = ctx.file_start.elapsed().as_secs_f64();
            let (idx, total) = (ctx.idx, ctx.total);
            let fields_progress = crate::commands::discord::fields_for(cfg, "progress");
            let note_progress = cfg.discord_custom_notes.get("progress").cloned().unwrap_or_default();
            tokio::spawn(async move {
                discord_notify_progress(
                    &token, &channel, &fname,
                    idx, total, percent, avg_speed, remaining_total, elapsed_file,
                    &fields_progress,
                    &note_progress,
                ).await;
            });
        }
    }
}

/// Taille écrite annoncée par une ligne `total_size=` ; `None` pour une autre ligne, « N/A » ou zéro (rien d'écrit).
fn parse_total_size(line: &str) -> Option<u64> {
    line.strip_prefix("total_size=")?.trim().parse::<u64>().ok().filter(|&b| b > 0)
}

/// Date de modification de config.json (`None` si illisible : on relit alors à chaque contrôle, par prudence).
fn config_mtime() -> Option<std::time::SystemTime> {
    std::fs::metadata(crate::utils::config_path()).and_then(|m| m.modified()).ok()
}

#[cfg(test)]
mod tests {
    use super::parse_total_size;

    #[test]
    fn total_size_is_read_only_when_announced() {
        assert_eq!(parse_total_size("total_size=327155712"), Some(327_155_712));
        assert_eq!(parse_total_size("total_size=N/A"), None);
        assert_eq!(parse_total_size("total_size=0"), None);
        assert_eq!(parse_total_size("out_time_us=12000"), None);
    }
}
