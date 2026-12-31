//! Commandes liées aux notifications Discord

use crate::models::{AppConfig, EncodeSummary};
use crate::services::notify::{
    discord_notify, discord_notify_start, discord_notify_file_done,
    discord_notify_error, discord_notify_stats, discord_notify_progress,
};
use super::settings::load_config;

fn resolve_discord_creds(
    bot_token: String,
    log_channel_id: String,
) -> Result<(String, String), String> {
    let token = if !bot_token.is_empty() { bot_token }
        else { std::env::var("RENCODEX_DISCORD_TOKEN").unwrap_or_default() };
    let chan = if !log_channel_id.is_empty() { log_channel_id }
        else { std::env::var("RENCODEX_DISCORD_LOG_CHANNEL").unwrap_or_default() };
    if token.is_empty() || chan.is_empty() {
        return Err("Token ou log_channel_id manquant".to_string());
    }
    Ok((token, chan))
}

/// Champs à afficher pour un type de notification : ceux de la config (normalisés au
/// catalogue actuel), ou les défauts du catalogue si l'utilisateur n'a rien configuré.
/// Une liste enregistrée vide signifie « aucun champ » (et non « tous »).
pub fn fields_for(cfg: &AppConfig, notif_type: &str) -> Vec<String> {
    use crate::services::discord_fields::{default_fields, normalize_fields};
    match cfg.discord_fields.get(notif_type) {
        Some(ids) => normalize_fields(notif_type, ids),
        None => default_fields(notif_type),
    }
}

fn note_for(cfg: &AppConfig, notif_type: &str) -> String {
    cfg.discord_custom_notes
        .get(notif_type)
        .cloned()
        .unwrap_or_default()
}

/// Derniers messages d'encodage, le plus récent en tête.
#[tauri::command]
pub fn get_discord_history() -> Vec<crate::services::discord_history::Sent> {
    crate::services::discord_history::list()
}

#[tauri::command]
pub async fn send_discord_notification(
    bot_token: String,
    log_channel_id: String,
    summary: EncodeSummary,
) -> Result<(), String> {
    let (token, chan) = resolve_discord_creds(bot_token, log_channel_id)?;
    let cfg = load_config();
    discord_notify(&token, &chan, &summary, &fields_for(&cfg, "summary"), &note_for(&cfg, "summary"), &crate::services::discord_embed::mention_for(&cfg, "summary")).await;
    Ok(())
}

#[tauri::command]
pub async fn send_discord_start_notification(
    bot_token: String,
    log_channel_id: String,
    total_files: usize,
    total_size_mb: f64,
    crf: u32,
    preset: String,
    audio_label: String,
    video_codec: Option<String>,
) -> Result<(), String> {
    let (token, chan) = resolve_discord_creds(bot_token, log_channel_id)?;
    let cfg = load_config();
    let video_codec = video_codec.unwrap_or_else(|| "hevc".to_string());
    discord_notify_start(&token, &chan, total_files, total_size_mb, crf, &preset, &audio_label, &video_codec, &fields_for(&cfg, "start"), &note_for(&cfg, "start")).await;
    Ok(())
}

#[tauri::command]
pub async fn send_discord_file_done_notification(
    bot_token: String,
    log_channel_id: String,
    file_name: String,
    original_mb: f64,
    encoded_mb: f64,
    duration_secs: f64,
    crf: u32,
    preset: String,
    video_codec: Option<String>,
) -> Result<(), String> {
    let (token, chan) = resolve_discord_creds(bot_token, log_channel_id)?;
    let cfg = load_config();
    let video_codec = video_codec.unwrap_or_else(|| "hevc".to_string());
    discord_notify_file_done(
        &token, &chan, &file_name,
        original_mb, encoded_mb, duration_secs,
        crf, &preset, &video_codec, &fields_for(&cfg, "file_done"), &note_for(&cfg, "file_done"),
    ).await;
    Ok(())
}

#[tauri::command]
pub async fn send_discord_error_notification(
    bot_token: String,
    log_channel_id: String,
    file_name: String,
    error_msg: String,
) -> Result<(), String> {
    let (token, chan) = resolve_discord_creds(bot_token, log_channel_id)?;
    let cfg = load_config();
    discord_notify_error(&token, &chan, &file_name, &error_msg, &fields_for(&cfg, "error"), &note_for(&cfg, "error"), &crate::services::discord_embed::mention_for(&cfg, "error")).await;
    Ok(())
}

#[tauri::command]
pub async fn send_discord_progress_notification(
    bot_token: String,
    log_channel_id: String,
    file_name: String,
    file_index: usize,
    file_total: usize,
    percent: f64,
    speed: f64,
    remaining_secs: f64,
    elapsed_secs: f64,
) -> Result<(), String> {
    let (token, chan) = resolve_discord_creds(bot_token, log_channel_id)?;
    let cfg = load_config();
    discord_notify_progress(
        &token, &chan,
        &file_name, file_index, file_total,
        percent, speed, remaining_secs, elapsed_secs,
        &fields_for(&cfg, "progress"), &note_for(&cfg, "progress"),
    ).await;
    Ok(())
}

#[tauri::command]
pub async fn send_discord_stats_notification(
    bot_token: String,
    log_channel_id: String,
    total_files: usize,
    total_original_mb: f64,
    total_encoded_mb: f64,
    total_duration_secs: f64,
) -> Result<(), String> {
    let (token, chan) = resolve_discord_creds(bot_token, log_channel_id)?;
    discord_notify_stats(&token, &chan, total_files, total_original_mb, total_encoded_mb, total_duration_secs).await;
    Ok(())
}
/// Aperçu fidèle d'une notification : le message EXACT que Discord recevrait, construit avec
/// des données d'exemple et les champs / la note passés (même si non encore sauvegardés).
#[tauri::command]
pub fn preview_discord_embed(notif_type: String, fields: Vec<String>, note: String) -> Result<serde_json::Value, String> {
    let fields = crate::services::discord_fields::normalize_fields(&notif_type, &fields);
    crate::services::discord_embed::sample_payload(&notif_type, &fields, &note)
        .ok_or_else(|| format!("Type de notification inconnu : « {notif_type} »"))
}

/// Envoie dans le salon de logs un exemple d'un type de notification, avec la configuration
/// actuellement affichée (non sauvegardée comprise). Contrairement aux envois automatiques,
/// l'échec Discord (token, permissions, salon) est renvoyé tel quel à l'interface.
#[tauri::command]
pub async fn send_discord_test_notification(
    bot_token: String,
    log_channel_id: String,
    notif_type: String,
    fields: Vec<String>,
    note: String,
) -> Result<(), String> {
    let token = test_token(bot_token)?;
    let channel = if log_channel_id.trim().is_empty() {
        crate::utils::resolve_config(load_config()).discord_log_channel_id
    } else {
        log_channel_id
    };
    let channel = parse_channel(&channel).map_err(|e| format!("Salon de logs : {e}"))?.to_string();

    let fields = crate::services::discord_fields::normalize_fields(&notif_type, &fields);
    let mut payload = crate::services::discord_embed::sample_payload(&notif_type, &fields, &note)
        .ok_or_else(|| format!("Type de notification inconnu : « {notif_type} »"))?;
    payload["content"] = serde_json::json!("🧪 Exemple de notification — données fictives, aucun encodage en cours.");

    crate::services::notify::send_message_checked(&token, &channel, &payload).await
}

/// Résout des IDs Discord en pseudos pour l'affichage de la whitelist.
/// Utilise le token sauvegardé ; les IDs introuvables sont simplement omis
/// (la clé et la valeur sont des chaînes : un snowflake dépasse 2^53 côté JS).
#[tauri::command]
pub async fn get_discord_user_names(
    ids: Vec<String>,
) -> Result<std::collections::HashMap<String, String>, String> {
    use twilight_http::Client as HttpClient;
    use twilight_model::id::{marker::UserMarker, Id};

    let token = test_token(String::new())?;
    let http = HttpClient::new(format!("Bot {token}"));
    let mut out = std::collections::HashMap::new();

    for raw in ids.into_iter().take(50) {
        let Ok(n) = raw.trim().parse::<u64>() else { continue };
        if n == 0 { continue; }
        let id = Id::<UserMarker>::new(n);
        let Ok(resp) = http.user(id).await else { continue };
        let Ok(user) = resp.model().await else { continue };
        let display = user.global_name.clone().unwrap_or_else(|| user.name.clone());
        out.insert(raw, display);
    }
    Ok(out)
}

/// Résout des IDs de salon Discord en noms (« général ») pour l'affichage des réglages du bot.
/// Même contrat que `get_discord_user_names` : token sauvegardé, clés et valeurs en chaînes ; un salon
/// introuvable ou que le bot ne voit pas est omis (l'interface le signale).
#[tauri::command]
pub async fn get_discord_channel_names(
    ids: Vec<String>,
) -> Result<std::collections::HashMap<String, String>, String> {
    use twilight_http::Client as HttpClient;
    use twilight_model::id::{marker::ChannelMarker, Id};

    let token = test_token(String::new())?;
    let http = HttpClient::new(format!("Bot {token}"));
    let mut out = std::collections::HashMap::new();

    for raw in ids.into_iter().take(50) {
        let Ok(n) = raw.trim().parse::<u64>() else { continue };
        if n == 0 { continue; }
        let Ok(resp) = http.channel(Id::<ChannelMarker>::new(n)).await else { continue };
        let Ok(channel) = resp.model().await else { continue };
        if let Some(name) = channel.name {
            out.insert(raw, name);
        }
    }
    Ok(out)
}

/// Serveurs où le bot est présent (token enregistré).
#[tauri::command]
pub async fn get_discord_guild_names() -> Result<Vec<String>, String> {
    let http = twilight_http::Client::new(format!("Bot {}", test_token(String::new())?));
    let guilds = http.current_user_guilds().await.map_err(|e| e.to_string())?.model().await.map_err(|e| e.to_string())?;
    Ok(guilds.into_iter().map(|g| g.name).collect())
}

// ── Tests de diagnostic depuis l'onglet Bot ───────────────────────────────────

/// Résultat d'un test : `message` est affiché tel quel dans le Journal.
#[derive(serde::Serialize)]
pub struct TestResult {
    pub ok: bool,
    pub message: String,
}

fn ok(message: impl Into<String>) -> TestResult {
    let message = message.into();
    eprintln!("[Discord test] OK : {message}");
    TestResult { ok: true, message }
}

fn fail(message: impl Into<String>) -> TestResult {
    let message = message.into();
    eprintln!("[Discord test] ÉCHEC : {message}");
    TestResult { ok: false, message }
}

/// Traduit une erreur HTTP Discord en message exploitable.
fn explain(err: impl std::fmt::Display) -> String {
    let raw = err.to_string();
    let hint = if raw.contains("401") {
        " → token invalide ou révoqué"
    } else if raw.contains("403") {
        " → permissions manquantes (Voir le salon / Envoyer des messages / Intégrer des liens)"
    } else if raw.contains("404") {
        " → ID introuvable (le bot est-il sur le serveur ?)"
    } else if raw.contains("429") {
        " → trop de requêtes, réessayez dans quelques secondes"
    } else {
        ""
    };
    format!("{raw}{hint}")
}

/// Token à tester : celui du formulaire s'il est rempli, sinon celui sauvegardé.
/// Même nettoyage défensif que le bot (`discord_bot::clean_token`).
fn test_token(form_token: String) -> Result<String, String> {
    let raw = if form_token.trim().is_empty() {
        crate::utils::resolve_config(load_config()).discord_bot_token
    } else {
        form_token
    };
    let t = crate::services::discord_bot::clean_token(&raw);
    if t.is_empty() {
        Err("Token manquant".to_string())
    } else {
        Ok(t)
    }
}

fn parse_channel(raw: &str) -> Result<u64, String> {
    match raw.trim().parse::<u64>() {
        Ok(n) if n != 0 => Ok(n),
        _ => Err(format!("ID de salon invalide : « {} »", raw.trim())),
    }
}

/// Vérifie que le token est accepté par Discord.
#[tauri::command]
pub async fn test_discord_token(token: String) -> TestResult {
    let token = match test_token(token) {
        Ok(t) => t,
        Err(e) => return fail(e),
    };
    let http = twilight_http::Client::new(format!("Bot {token}"));
    match http.current_user().await {
        Ok(resp) => match resp.model().await {
            Ok(u) => ok(format!("Token valide — bot « {} » (id {})", u.name, u.id)),
            Err(e) => fail(format!("Réponse illisible : {e}")),
        },
        Err(e) => fail(format!("Token refusé : {}", explain(e))),
    }
}

/// Envoie un message de test dans un salon (`label` : « commandes » / « logs »).
#[tauri::command]
pub async fn test_discord_channel(token: String, channel_id: String, label: String) -> TestResult {
    use twilight_model::id::{marker::ChannelMarker, Id};

    let token = match test_token(token) {
        Ok(t) => t,
        Err(e) => return fail(e),
    };
    let n = match parse_channel(&channel_id) {
        Ok(n) => n,
        Err(e) => return fail(format!("Salon {label} : {e}")),
    };
    let id = Id::<ChannelMarker>::new(n);
    let http = twilight_http::Client::new(format!("Bot {token}"));

    match http
        .create_message(id)
        .content("🧪 Test RenCodeX — message envoyé depuis l'onglet Bot.")
        .await
    {
        Ok(_) => ok(format!("Salon {label} : message de test envoyé ({n})")),
        Err(e) => fail(format!("Salon {label} ({n}) : {}", explain(e))),
    }
}

/// Envoie le panneau interactif (embed + boutons) dans le salon de commandes.
#[tauri::command]
pub async fn test_discord_panel(token: String, channel_id: String) -> TestResult {
    use twilight_model::id::{marker::ChannelMarker, Id};

    let token = match test_token(token) {
        Ok(t) => t,
        Err(e) => return fail(e),
    };
    let n = match parse_channel(&channel_id) {
        Ok(n) => n,
        Err(e) => return fail(format!("Panneau : {e}")),
    };
    let http = twilight_http::Client::new(format!("Bot {token}"));
    match crate::services::discord_bot::send_panel(&http, Id::<ChannelMarker>::new(n)).await {
        Ok(()) => ok("Panneau envoyé — cliquez sur un bouton pour tester les interactions"),
        Err(e) => fail(format!("Panneau : {}", explain(e))),
    }
}

/// Simule le contrôle d'accès du bot pour un ID, avec la config sauvegardée.
#[tauri::command]
pub fn test_discord_access(user_id: String) -> TestResult {
    let id = match user_id.trim().parse::<u64>() {
        Ok(n) if n != 0 => n,
        _ => return fail(format!("ID utilisateur invalide : « {} »", user_id.trim())),
    };
    let cfg = load_config();
    let mode = if cfg.restrict_access {
        format!("restriction active, {} ID autorisé(s)", cfg.allowed_user_ids.len())
    } else {
        "restriction désactivée".to_string()
    };
    if crate::services::discord_bot::is_user_allowed(id) {
        ok(format!("Accès : {id} AUTORISÉ ({mode})"))
    } else {
        // Un refus est le comportement attendu pour un ID hors liste : ce n'est pas une panne.
        eprintln!("[Discord test] {id} refusé ({mode})");
        TestResult { ok: true, message: format!("Accès : {id} REFUSÉ ({mode})") }
    }
}