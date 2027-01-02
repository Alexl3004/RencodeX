//! Envoi des notifications Discord (HTTP). La mise en forme des messages est dans
//! `discord_embed` (fonctions pures, testées) ; ce module ne fait que les transporter.

use crate::models::EncodeSummary;
use super::discord_embed::{
    build_error, build_file_done, build_progress, build_start, build_stats, build_summary,
    explain_http_error, with_mention, FileDoneInfo, Mention, ProgressInfo, StartInfo,
};
use once_cell::sync::Lazy;
use std::time::Duration;

static HTTP_CLIENT: Lazy<reqwest::Client> = Lazy::new(|| {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .user_agent(format!("RenCodeX/{}", super::subtitles::opensubtitles::app_version()))
        .build()
        .expect("Failed to create reqwest::Client")
});

/// Poste un message dans un salon et RAPPORTE l'échec : jusqu'à 3 tentatives (429 : on
/// attend le délai demandé par Discord ; 5xx et erreurs réseau : courte pause), mais
/// jamais de nouvelle tentative sur une erreur 4xx (token, permissions, contenu…).
pub async fn send_message_checked(token: &str, channel_id: &str, payload: &serde_json::Value) -> Result<(), String> {
    let url = format!("https://discord.com/api/v10/channels/{}/messages", channel_id);
    let mut last_err = String::from("échec d'envoi");

    for attempt in 0..3 {
        let resp = HTTP_CLIENT
            .post(&url)
            .header("Authorization", format!("Bot {}", token))
            .json(payload)
            .send()
            .await;

        match resp {
            Ok(r) if r.status().is_success() => return Ok(()),
            Ok(r) if r.status().as_u16() == 429 => {
                let retry_after = r
                    .json::<serde_json::Value>()
                    .await
                    .ok()
                    .and_then(|v| v["retry_after"].as_f64())
                    .filter(|s| s.is_finite() && *s >= 0.0)
                    .unwrap_or(1.0)
                    .min(10.0);
                last_err = explain_http_error(429, "");
                if attempt < 2 {
                    tokio::time::sleep(Duration::from_secs_f64(retry_after)).await;
                }
            }
            Ok(r) => {
                let status = r.status();
                let body = r.text().await.unwrap_or_default();
                last_err = explain_http_error(status.as_u16(), &body);
                if status.is_server_error() && attempt < 2 {
                    tokio::time::sleep(Duration::from_millis(500)).await;
                } else {
                    return Err(last_err);
                }
            }
            Err(e) => {
                last_err = format!("réseau : {e}");
                if attempt < 2 {
                    tokio::time::sleep(Duration::from_millis(500)).await;
                }
            }
        }
    }
    Err(last_err)
}

/// Envoi « au mieux » des notifications automatiques : un échec est journalisé (au lieu
/// d'être avalé en silence) mais ne remonte pas — il ne doit jamais interrompre un encodage.
/// `kind` et `text` alimentent l'historique de la page Bot Discord.
async fn send_discord_message(token: &str, channel_id: &str, payload: &serde_json::Value, kind: &str, text: String) {
    let error = send_message_checked(token, channel_id, payload).await.err();
    if let Some(e) = &error {
        eprintln!("[Discord] Notification non envoyée : {e}");
    }
    super::discord_history::record(kind, text, channel_id, error);
}

fn files_label(n: usize) -> String {
    format!("{n} fichier{}", if n > 1 { "s" } else { "" })
}

fn configured(token: &str, channel_id: &str) -> bool {
    !token.is_empty() && !channel_id.is_empty()
}

/// Bilan de fin de session. Champs : `files`, `gain`, `duration`, `saved`, `quality`, `detail`.
pub async fn discord_notify(token: &str, channel_id: &str, summary: &EncodeSummary, enabled_fields: &[String], custom_note: &str, mention: &Mention) {
    if !configured(token, channel_id) { return; }
    let payload = with_mention(build_summary(summary, enabled_fields, custom_note), mention);
    send_discord_message(token, channel_id, &payload, "summary", files_label(summary.files.len())).await;
}

/// Démarrage d'un lot. Champs : `files`, `size`, `crf`, `preset`, `audio`, `codec`.
///
/// `audio_label` : config audio réelle (ex. `"AAC 192k"`, `"EAC3 copy"`), construite par
/// l'appelant depuis la config effective — ce module n'a pas accès aux préférences.
pub async fn discord_notify_start(token: &str, channel_id: &str, total_files: usize, total_size_mb: f64, crf: u32, preset: &str, audio_label: &str, video_codec: &str, enabled_fields: &[String], custom_note: &str) {
    if !configured(token, channel_id) { return; }
    let info = StartInfo { total_files, total_size_mb, crf, preset, audio_label, video_codec };
    send_discord_message(token, channel_id, &build_start(&info, enabled_fields, custom_note), "start", files_label(total_files)).await;
}

/// Échec d'un fichier. Champs : `file`, `error`.
pub async fn discord_notify_error(token: &str, channel_id: &str, file_name: &str, error_msg: &str, enabled_fields: &[String], custom_note: &str, mention: &Mention) {
    if !configured(token, channel_id) { return; }
    let payload = with_mention(build_error(file_name, error_msg, enabled_fields, custom_note), mention);
    send_discord_message(token, channel_id, &payload, "error", file_name.to_string()).await;
}

/// Fin d'un fichier. Champs : `file`, `size`, `gain`, `duration`, `crf`, `preset`, `codec`.
///
/// `video_codec` : `hevc` | `h264`, ou `copy` si la vidéo a été copiée sans ré-encodage.
pub async fn discord_notify_file_done(
    token: &str,
    channel_id: &str,
    file_name: &str,
    original_mb: f64,
    encoded_mb: f64,
    duration_secs: f64,
    crf: u32,
    preset: &str,
    video_codec: &str,
    enabled_fields: &[String],
    custom_note: &str,
) {
    if !configured(token, channel_id) { return; }
    let info = FileDoneInfo { file_name, original_mb, encoded_mb, duration_secs, crf, preset, video_codec };
    send_discord_message(token, channel_id, &build_file_done(&info, enabled_fields, custom_note), "file_done", file_name.to_string()).await;
}

/// Statistiques cumulées (non filtrées par champs).
pub async fn discord_notify_stats(
    token: &str,
    channel_id: &str,
    total_files: usize,
    total_original_mb: f64,
    total_encoded_mb: f64,
    total_duration_secs: f64,
) {
    if !configured(token, channel_id) { return; }
    let payload = build_stats(total_files, total_original_mb, total_encoded_mb, total_duration_secs);
    send_discord_message(token, channel_id, &payload, "stats", files_label(total_files)).await;
}

/// Progression périodique. Champs : `file`, `bar`, `speed`, `remaining`, `started`.
pub async fn discord_notify_progress(
    token: &str,
    channel_id: &str,
    file_name: &str,
    file_index: usize,
    file_total: usize,
    percent: f64,
    speed: f64,
    remaining_secs: f64,
    elapsed_secs: f64,
    enabled_fields: &[String],
    custom_note: &str,
) {
    if !configured(token, channel_id) { return; }
    let info = ProgressInfo { file_name, file_index, file_total, percent, speed, remaining_secs, elapsed_secs };
    send_discord_message(token, channel_id, &build_progress(&info, enabled_fields, custom_note), "progress", file_name.to_string()).await;
}
