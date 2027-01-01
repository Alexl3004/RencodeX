//! Notifications d'un lot extraites de `start_encoding` : Discord (début de lot, fin de fichier) et Windows (fin de
//! fichier). Même contenu et mêmes conditions qu'avant l'extraction.

use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

use crate::models::{AppConfig, EncodeJob};
use crate::services::notify::{discord_notify_error, discord_notify_file_done, discord_notify_start};

/// Message Discord de début de lot (bot configuré, message activé, lot autorisé).
pub(super) fn discord_batch_start(cfg: &AppConfig, jobs: &[EncodeJob], discord_on: bool) {
    if !(discord_on && cfg.discord_messages_on() && cfg.discord_notify_start && !cfg.discord_bot_token.is_empty() && !cfg.discord_log_channel_id.is_empty()) {
        return;
    }
    let total_size_mb: f64 = jobs.iter()
        .filter_map(|j| std::fs::metadata(&j.input_path).ok().map(|m| m.len() as f64 / 1_048_576.0))
        .sum();
    let crf_value = jobs.first().map(|j| j.crf).unwrap_or(28);
    let preset_value = jobs.first().map(|j| j.preset.clone()).unwrap_or_else(|| "p5".to_string());
    // Codec du lot (premier job, comme CRF/preset) ; « copy » si la vidéo n'est pas ré-encodée.
    let video_codec_value = jobs.first()
        .map(|j| if j.video_mode == "copy" { "copy".to_string() } else { j.video_codec.clone() })
        .unwrap_or_else(|| "hevc".to_string());
    let total_jobs = jobs.len();
    let token = cfg.discord_bot_token.clone();
    let channel = cfg.discord_log_channel_id.clone();
    
    let fields_start = crate::commands::discord::fields_for(cfg, "start");
    let note_start = cfg.discord_custom_notes.get("start").cloned().unwrap_or_default();
    // Construire le label audio depuis la règle __default__ du premier job.
    // notify.rs ne connaît pas les prefs — c'est ici qu'on résout la valeur réelle.
    let audio_label = {
        let default_rule = crate::models::StreamAudioRule {
            action: "reencode".to_string(),
            target_codec: "aac".to_string(),
        };
        let rule = jobs.first()
            .and_then(|j| j.stream_audio_rules.get("__default__"))
            .unwrap_or(&default_rule);
        if rule.action == "copy" {
            format!("{} copy", rule.target_codec.to_uppercase())
        } else {
            let bitrate = jobs.first().map(|j| j.audio_bitrate).unwrap_or(192);
            format!("{} {}k", rule.target_codec.to_uppercase(), bitrate)
        }
    };
    tokio::spawn(async move {
        discord_notify_start(
            &token,
            &channel,
            total_jobs,
            total_size_mb,
            crf_value,
            &preset_value,
            &audio_label,
            &video_codec_value,
            &fields_start,
            &note_start,
        ).await;
    });
}

/// Message Discord de fin de fichier : réussite, ou échec (pas pour une annulation ni un fichier ignoré).
#[allow(clippy::too_many_arguments)]
pub(super) fn discord_file_done(
    cfg: &AppConfig, job: &EncodeJob, file_name: &str, ok: bool, cancelled: bool, skipped: bool,
    original_mb: f64, encoded_mb: f64, elapsed: f64, ffmpeg_stderr: Option<&str>,
) {
    if !(cfg.discord_messages_on() && !cfg.discord_bot_token.is_empty() && !cfg.discord_log_channel_id.is_empty()) {
        return;
    }
    let token = cfg.discord_bot_token.clone();
    let channel = cfg.discord_log_channel_id.clone();
    let file_name_clone = file_name.to_string();
    
    if ok && cfg.discord_notify_file_done {
        let crf_val = job.crf;
        let preset_val = job.preset.clone();
        // Vidéo copiée : le codec du job est ignoré, on le signale comme pour la notif de démarrage.
        let codec_val = if job.video_mode == "copy" { "copy".to_string() } else { job.video_codec.clone() };
        let fields_file_done = crate::commands::discord::fields_for(cfg, "file_done");
        let note_file_done = cfg.discord_custom_notes.get("file_done").cloned().unwrap_or_default();
        tokio::spawn(async move {
            discord_notify_file_done(
                &token,
                &channel,
                &file_name_clone,
                original_mb,
                encoded_mb,
                elapsed,
                crf_val,
                &preset_val,
                &codec_val,
                &fields_file_done,
                &note_file_done,
            ).await;
        });
    } else if !ok && !cancelled && !skipped && cfg.discord_notify_error {
        let fields_error = crate::commands::discord::fields_for(cfg, "error");
        let note_error = cfg.discord_custom_notes.get("error").cloned().unwrap_or_default();
        let mention_error = crate::services::discord_embed::mention_for(cfg, "error");
        // Extraire les dernières lignes utiles du stderr FFmpeg (max 800 chars
        // pour rester dans les limites d'un embed Discord).
        let err_msg = ffmpeg_stderr
            .unwrap_or("Échec de l'encodage")
            .chars()
            .rev()
            .take(800)
            .collect::<String>()
            .chars()
            .rev()
            .collect::<String>();
        tokio::spawn(async move {
            discord_notify_error(
                &token,
                &channel,
                &file_name_clone,
                &err_msg,
                &fields_error,
                &note_error,
                &mention_error,
            ).await;
        });
    }
}

/// Notification Windows de fin de fichier (déjà filtrée par les réglages et le choix du lot).
#[allow(clippy::too_many_arguments)]
pub(super) fn native_file_done(
    app: &AppHandle, file_name: &str, ok: bool, suspect: bool, guard_discarded: bool, cancelled: bool, skipped: bool,
    original_mb: f64, encoded_mb: f64, video_kept: bool,
) {
    let (title, body) = if suspect {
        ("⚠ Vidéo à vérifier", format!("{file_name} — la nouvelle vidéo est peut-être incomplète, gardez l'originale"))
    } else if ok && video_kept {
        ("✅ Fichier terminé", format!("{file_name} — déjà bien compressé, vidéo d'origine gardée"))
    } else if ok {
        let gain = if original_mb > 0.0 { 100.0 * (original_mb - encoded_mb) / original_mb } else { 0.0 };
        ("✅ Encodage terminé", format!("{} — {:.0}% de gain ({:.1} MB → {:.1} MB)", file_name, gain, original_mb, encoded_mb))
    } else if guard_discarded {
        ("↩ Sortie supprimée", format!("{} — pas plus légère que la source, source conservée", file_name))
    } else if cancelled {
        ("⏹ Fichier annulé", format!("{} — fichier partiel supprimé", file_name))
    } else if skipped {
        ("⏭ Fichier ignoré", format!("{} — passé au suivant", file_name))
    } else {
        ("❌ Échec d'encodage", format!("{} — fichier partiel supprimé", file_name))
    };
    let _ = app.notification().builder().title(title).body(&body).show();
}
