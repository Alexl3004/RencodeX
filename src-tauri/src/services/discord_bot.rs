use tauri::{AppHandle, Emitter};
use std::sync::atomic::Ordering;
use std::sync::Mutex;
use std::collections::HashMap;
use std::time::Instant;
use tokio_util::sync::CancellationToken;
use crate::state::{
    ENCODING, snapshot,
    pause_ffmpeg_process, resume_ffmpeg_process, skip_ffmpeg_process,
};
use crate::commands::encoding::cancel_encoding_and_cleanup;

use twilight_gateway::{Event, EventTypeFlags, Intents, Shard, ShardId, StreamExt as _};
use twilight_http::Client as HttpClient;
use twilight_model::application::interaction::{
    InteractionData, InteractionType,
};
use twilight_model::channel::message::component::{ActionRow, Button, ButtonStyle, Component};
use twilight_model::channel::message::MessageFlags;
use twilight_model::http::interaction::{
    InteractionResponse, InteractionResponseType,
};
use twilight_model::id::marker::ChannelMarker;
use twilight_model::id::Id;
use twilight_util::builder::embed::{EmbedBuilder, EmbedFieldBuilder, EmbedFooterBuilder};
use twilight_util::builder::InteractionResponseDataBuilder;

// ── Rate limiting ─────────────────────────────────────────────────────────────

/// Fenêtre glissante : max 2 commandes par utilisateur sur 10 secondes.
const RATE_LIMIT_MAX: usize = 2;
const RATE_LIMIT_WINDOW_SECS: u64 = 10;

type RateLimitMap = Mutex<HashMap<u64, Vec<Instant>>>;

fn check_rate_limit(map: &RateLimitMap, user_id: u64) -> bool {
    let mut guard = map.lock().unwrap_or_else(|e| e.into_inner());
    let now = Instant::now();
    let window = std::time::Duration::from_secs(RATE_LIMIT_WINDOW_SECS);
    let timestamps = guard.entry(user_id).or_default();
    timestamps.retain(|t| now.duration_since(*t) < window);
    if timestamps.len() >= RATE_LIMIT_MAX {
        return false;
    }
    timestamps.push(now);
    true
}

// ── Contrôle d'accès (whitelist) ──────────────────────────────────────────────

/// Relit la config à chaque commande pour que la whitelist s'applique sans
/// redémarrage. Seuls les champs d'accès sont lus (le token n'est pas déchiffré).
/// Échec fermé : si le fichier existe mais est illisible, on refuse.
pub fn is_user_allowed(user_id: u64) -> bool {
    #[derive(serde::Deserialize, Default)]
    struct Access {
        #[serde(default)]
        restrict_access: bool,
        #[serde(default, with = "crate::models::u64_list_as_strings")]
        allowed_user_ids: Vec<u64>,
    }

    let path = crate::utils::config_path();
    let Ok(data) = std::fs::read_to_string(&path) else {
        // Pas de fichier de config : aucune restriction n'a pu être configurée.
        return !path.exists();
    };
    match serde_json::from_str::<Access>(&data) {
        Ok(a) => !a.restrict_access || a.allowed_user_ids.contains(&user_id),
        Err(e) => {
            eprintln!("[Discord bot] Config d'accès illisible, accès refusé : {e}");
            false
        }
    }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

fn format_help() -> String {
    "**RenCodeX — Commandes disponibles**\n\
     `!status`  — Progression de l'encodage en cours\n\
     `!queue`   — Liste des fichiers en attente\n\
     `!skip`    — Passer au fichier suivant\n\
     `!pause`   — Mettre en pause\n\
     `!resume`  — Reprendre\n\
     `!cancel`  — Annuler l'encodage (avec confirmation)\n\
     `!panel`   — Ouvrir le panneau de contrôle interactif\n\
     `!help`    — Afficher cette aide"
        .to_string()
}

/// Taille lisible : Mo en dessous de 1 Go, Go au-dessus.
fn fmt_mb(mb: f64) -> String {
    let mb = mb.max(0.0);
    if mb >= 1024.0 { format!("{:.2} Go", mb / 1024.0) } else { format!("{:.0} Mo", mb) }
}

/// Durée lisible : `1h12`, `12m05s`, `45s`.
fn fmt_dur(secs: u64) -> String {
    let (h, m, s) = (secs / 3600, (secs % 3600) / 60, secs % 60);
    if h > 0 { format!("{h}h{m:02}") } else if m > 0 { format!("{m}m{s:02}s") } else { format!("{s}s") }
}

/// Heure de fin estimée (heure locale). « demain »/date si elle tombe un autre jour.
/// `None` tant que l'ETA est inconnue (vitesse pas encore mesurée).
fn fmt_eta_clock(remaining_secs: f64) -> Option<String> {
    if !remaining_secs.is_finite() || remaining_secs < 1.0 {
        return None;
    }
    let now = chrono::Local::now();
    let end = now + chrono::Duration::seconds(remaining_secs as i64);
    let clock = end.format("%H:%M").to_string();
    let days = (end.date_naive() - now.date_naive()).num_days();
    let when = match days {
        0 => clock,
        1 => format!("demain {clock}"),
        _ => format!("{} {clock}", end.format("%d/%m")),
    };
    Some(format!("{when} (dans {})", fmt_dur(remaining_secs as u64)))
}

/// Ligne « économie cumulée » des fichiers déjà terminés ; `None` si aucun n'est terminé.
fn fmt_saved(original_mb: f64, encoded_mb: f64) -> Option<String> {
    if original_mb <= 0.0 {
        return None;
    }
    let saved = original_mb - encoded_mb;
    let pct = 100.0 * saved / original_mb;
    Some(if saved >= 0.0 {
        format!("{} économisés ({:.1}%)", fmt_mb(saved), pct)
    } else {
        format!("{} de plus que les sources ({:.1}%)", fmt_mb(-saved), -pct)
    })
}

fn format_status() -> String {
    let s = snapshot();
    if !s.encoding {
        return "💤 Aucun encodage en cours.".to_string();
    }
    let filled = ((s.percent / 100.0 * 20.0) as usize).min(20);
    let bar = format!("[{}{}]", "█".repeat(filled), "░".repeat(20 - filled));
    let mut out = format!(
        "**📦 Encodage en cours{}**\n\
         Fichier : `{}` ({}/{})\n\
         {} **{:.1}%**\n\
         Vitesse : `{:.2}x`  |  Restant : `{}`\n\
         Temps écoulé : `{}`",
        if s.pause { " — ⏸ en pause" } else { "" },
        s.current_file, s.file_index + 1, s.file_total,
        bar, s.percent, s.speed,
        fmt_dur(s.remaining as u64), fmt_dur(s.elapsed_secs),
    );
    if let Some(eta) = fmt_eta_clock(s.remaining) {
        out.push_str(&format!("\n🏁 Fin estimée : `{eta}`"));
    }
    if let Some(saved) = fmt_saved(s.done_original_mb, s.done_encoded_mb) {
        out.push_str(&format!("\n💾 Déjà terminés : `{saved}`"));
    }
    out
}

/// Nombre max de lignes de fichiers listées (limite Discord : 2000 caractères par message).
const QUEUE_MAX_LINES: usize = 15;

fn format_queue() -> String {
    let s = snapshot();
    if s.queue_names.is_empty() {
        return "📭 File vide.".to_string();
    }
    let mut out = format!(
        "**📋 File d'attente — {}/{} fichiers**\n",
        (s.file_index + 1).min(s.file_total.max(1)), s.file_total
    );
    if s.encoding {
        if let Some(eta) = fmt_eta_clock(s.remaining) {
            out.push_str(&format!("🏁 Fin estimée : `{eta}`\n"));
        }
    }
    if let Some(saved) = fmt_saved(s.done_original_mb, s.done_encoded_mb) {
        out.push_str(&format!("💾 Déjà terminés : `{saved}`\n"));
    }

    // Fenêtre autour du fichier en cours : les 15 lignes max restent sous 2000 caractères
    // même avec de longs noms (tronqués).
    let total = s.queue_names.len();
    let start = if total <= QUEUE_MAX_LINES { 0 }
        else { s.file_index.saturating_sub(2).min(total - QUEUE_MAX_LINES) };
    let end = (start + QUEUE_MAX_LINES).min(total);
    if start > 0 {
        out.push_str(&format!("… {start} fichier(s) déjà traité(s)\n"));
    }
    for (i, name) in s.queue_names.iter().enumerate().skip(start).take(end - start) {
        let prefix = if i < s.file_index { "✅" }
            else if i == s.file_index && s.encoding { "⏳" }
            else { "⏸" };
        let short: String = if name.chars().count() > 60 {
            format!("{}…", name.chars().take(59).collect::<String>())
        } else { name.clone() };
        out.push_str(&format!("{} `{}`\n", prefix, short));
    }
    if end < total {
        out.push_str(&format!("… +{} autre(s) en attente\n", total - end));
    }
    out
}

// ── Envoi de messages / interactions via HTTP ─────────────────────────────────

async fn say(http: &HttpClient, channel_id: Id<ChannelMarker>, text: &str) {
    if let Err(e) = http
        .create_message(channel_id)
        .content(text)
        .await
    {
        eprintln!("[Discord bot] Erreur envoi message : {e}");
    }
}


fn btn(id: &str, label: &str, style: ButtonStyle) -> Component {
    Component::Button(Button {
        custom_id: Some(id.to_string()),
        disabled: false,
        emoji: None,
        label: Some(label.to_string()),
        style,
        url: None,
        sku_id: None,
    })
}

// ── Confirmation d'annulation ─────────────────────────────────────────────────

/// Durée de validité du bouton « Confirmer » : passé ce délai, un clic tardif est refusé
/// (évite d'annuler par erreur un autre encodage lancé entre-temps).
const CANCEL_CONFIRM_TTL_SECS: u64 = 30;
const CANCEL_CONFIRM_PREFIX: &str = "cancel_confirm:";
const CANCEL_ABORT_ID: &str = "cancel_abort";

fn unix_now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

const CANCEL_CONFIRM_TEXT: &str =
    "⚠️ **Annuler l'encodage en cours ?** Le fichier partiel sera supprimé et la file interrompue.\n\
     Confirmez dans les 30 secondes.";

fn cancel_confirm_components() -> Vec<Component> {
    vec![Component::ActionRow(ActionRow {
        components: vec![
            btn(&format!("{CANCEL_CONFIRM_PREFIX}{}", unix_now()), "🛑 Confirmer l'annulation", ButtonStyle::Danger),
            btn(CANCEL_ABORT_ID, "↩ Garder l'encodage", ButtonStyle::Secondary),
        ],
    })]
}

/// `true` si l'ID est un bouton « Confirmer » encore dans sa fenêtre de validité.
fn cancel_confirm_valid(custom_id: &str) -> bool {
    custom_id
        .strip_prefix(CANCEL_CONFIRM_PREFIX)
        .and_then(|t| t.parse::<u64>().ok())
        .map(|t| unix_now().saturating_sub(t) <= CANCEL_CONFIRM_TTL_SECS)
        .unwrap_or(false)
}

/// Exécute réellement l'annulation (après confirmation).
async fn do_cancel(app: &AppHandle) -> String {
    if ENCODING.load(Ordering::Acquire) {
        // BUG-02 : passe par le nettoyage partagé pour que le fichier partiel soit supprimé.
        cancel_encoding_and_cleanup(app.clone()).await;
        let _ = app.emit("encode-cancelled", ());
        "⏹ Encodage annulé depuis Discord.".to_string()
    } else {
        "ℹ️ Aucun encodage en cours.".to_string()
    }
}

/// Envoie (dans le salon) la demande de confirmation d'annulation avec ses boutons.
async fn send_cancel_confirm(http: &HttpClient, channel_id: Id<ChannelMarker>) {
    if let Err(e) = http
        .create_message(channel_id)
        .content(CANCEL_CONFIRM_TEXT)
        .components(&cancel_confirm_components())
        .await
    {
        eprintln!("[Discord bot] Erreur envoi confirmation d'annulation : {e}");
    }
}

/// Envoie le panneau de contrôle avec embed + boutons.
pub async fn send_panel(http: &HttpClient, channel_id: Id<ChannelMarker>) -> Result<(), String> {
    let embed = EmbedBuilder::new()
        .title("🤖 RenCodeX — Panneau de Contrôle")
        .description("Utilisez les boutons ci-dessous pour gérer vos encodages.")
        .color(0x3498db)
        .field(EmbedFieldBuilder::new("📊 Status", "Voir la progression en cours").inline())
        .field(EmbedFieldBuilder::new("📋 Queue", "Fichiers en attente").inline())
        .footer(EmbedFooterBuilder::new("RenCodeX Bot • Rust Edition"))
        .build();

    let row1 = Component::ActionRow(ActionRow {
        components: vec![
            btn("status",  "📊 Status",    ButtonStyle::Primary),
            btn("queue",   "📋 Queue",     ButtonStyle::Secondary),
            btn("pause",   "⏸️ Pause",    ButtonStyle::Secondary),
            btn("resume",  "▶️ Reprendre", ButtonStyle::Success),
        ],
    });

    let row2 = Component::ActionRow(ActionRow {
        components: vec![
            btn("skip",   "⏭️ Skip",    ButtonStyle::Primary),
            btn("cancel", "🛑 Annuler", ButtonStyle::Danger),
        ],
    });

    if let Err(e) = http
        .create_message(channel_id)
        .embeds(&[embed])
        .components(&[row1, row2])
        .await
    {
        eprintln!("[Discord bot] Erreur envoi panneau : {e}");
        return Err(e.to_string());
    }
    Ok(())
}

// ── Boucle principale ─────────────────────────────────────────────────────────

pub async fn start(
    token: String,
    channel_id: u64,
    app: AppHandle,
    cancel: CancellationToken,
) -> Option<String> {
    // Nettoyage défensif du token : supprime espaces, guillemets, retours
    // à la ligne et le préfixe "Bot " éventuel, dans n'importe quel ordre.
    let token = token
        .trim()
        .trim_matches('"')   // guillemets JSON parasites
        .trim_matches('\'')  // guillemets simples
        .trim()
        .to_string();
    let token = token.strip_prefix("Bot ").unwrap_or(&token).trim().to_string();



    let intents = Intents::GUILD_MESSAGES
        | Intents::DIRECT_MESSAGES
        | Intents::MESSAGE_CONTENT;

    // Construire le client HTTP
    let http = std::sync::Arc::new(HttpClient::new(format!("Bot {}", token)));

    // Valider le token et récupérer l'app_id via /users/@me.
    // On utilise current_user() (pas current_user_application() qui exige OAuth2).
    // Pour les bots, user.id == application_id.
    let app_id = match http.current_user().await {
        Ok(resp) => match resp.model().await {
            Ok(user) => {
                // Convertir UserId → ApplicationId (même valeur numérique)
                twilight_model::id::Id::new(user.id.get())
            }
            Err(e) => {
                eprintln!("[Discord bot] Impossible de lire l'utilisateur : {e}");
                return Some(e.to_string());
            }
        },
        Err(e) => {
            eprintln!("[Discord bot] Erreur auth (token invalide ?) : {e}");
            return Some(e.to_string());
        }
    };

    // Construire le shard (infaillible dans twilight 0.16+)
    let mut shard = Shard::new(ShardId::ONE, format!("Bot {}", token), intents);

    let channel = Id::<ChannelMarker>::new(channel_id);
    let rate_limits: std::sync::Arc<RateLimitMap> =
        std::sync::Arc::new(Mutex::new(HashMap::new()));


    loop {
        let event = tokio::select! {
            _ = cancel.cancelled() => {
                eprintln!("[Discord bot] Arrêt gracieux demandé.");
                shard.close(twilight_gateway::CloseFrame::NORMAL);
                break;
            }
            ev = shard.next_event(EventTypeFlags::all()) => {
                match ev {
                    Some(Ok(ev)) => ev,
                    Some(Err(e)) => {
                        let err_str = e.to_string();
                        eprintln!("[Discord bot] Erreur gateway : {err_str}");
                        // twilight 0.16 : pas de is_fatal(), on détecte via les
                        // close codes Discord (4004 = auth failed, 4010/4011 = shard)
                        let is_fatal = err_str.contains("4004")
                            || err_str.contains("4010")
                            || err_str.contains("4011")
                            || err_str.contains("invalid token")
                            || err_str.contains("authentication failed");
                        if is_fatal {
                            eprintln!("[Discord bot] Erreur fatale, arrêt.");
                            crate::state::BOT_CONNECTED.store(false, Ordering::Release);
                            *crate::state::BOT_NAME.lock().unwrap_or_else(|e| e.into_inner()) = String::new();
                            let _ = app.emit("discord-bot-error", serde_json::json!({ "message": err_str }));
                            return None;
                        }
                        continue;
                    }
                    None => {
                        eprintln!("[Discord bot] Stream fermé.");
                        break;
                    }
                }
            }
        };

        match event {
            Event::Ready(ready) => {
                let name = ready.user.name.clone();
                eprintln!("[Discord bot] Connecté en tant que {name}");
                crate::state::BOT_CONNECTED.store(true, Ordering::Release);
                *crate::state::BOT_NAME.lock().unwrap_or_else(|e| e.into_inner()) = name.clone();
                let _ = app.emit("discord-bot-connected", serde_json::json!({ "name": name }));
            }

            Event::MessageCreate(msg) => {
                if msg.channel_id != channel { continue; }
                if msg.author.bot { continue; }

                let content = msg.content.trim().to_lowercase();
                if !content.starts_with('!') { continue; }

                let user_id = msg.author.id.get();
                if !is_user_allowed(user_id) {
                    eprintln!("[Discord bot] Commande ignorée (utilisateur {user_id} non autorisé).");
                    // user_id en chaîne : un snowflake dépasse 2^53 côté JS.
                    let _ = app.emit("discord-unauthorized", serde_json::json!({
                        "user_id": user_id.to_string(),
                        "name": msg.author.name,
                        "source": "message",
                    }));
                    continue;
                }
                if !check_rate_limit(&rate_limits, user_id) {
                    let text = format!(
                        "⏱️ Trop de commandes. Limite : {} commandes / {}s.",
                        RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_SECS
                    );
                    say(&http, channel, &text).await;
                    continue;
                }

                if content.as_str() == "!panel" {
                    let _ = send_panel(&http, channel).await;
                    continue;
                }

                let reply = match content.as_str() {
                    "!help"   => format_help(),
                    "!status" => format_status(),
                    "!queue"  => format_queue(),
                    "!skip" => {
                        if skip_ffmpeg_process() {
                            "⏭ Fichier actuel ignoré, passage au suivant.".to_string()
                        } else {
                            "ℹ️ Aucun encodage en cours.".to_string()
                        }
                    }
                    "!cancel" => {
                        if ENCODING.load(Ordering::Acquire) {
                            send_cancel_confirm(&http, channel).await;
                            continue;
                        } else {
                            "ℹ️ Aucun encodage en cours.".to_string()
                        }
                    }
                    "!pause" => {
                        if pause_ffmpeg_process() {
                            let _ = app.emit("encode-paused", true);
                            "⏸ Encodage mis en pause.".to_string()
                        } else {
                            "ℹ️ Impossible de mettre en pause (aucun encodage actif ou déjà en pause).".to_string()
                        }
                    }
                    "!resume" => {
                        if resume_ffmpeg_process() {
                            let _ = app.emit("encode-paused", false);
                            "▶️ Encodage repris.".to_string()
                        } else {
                            "ℹ️ Impossible de reprendre (aucune pause active).".to_string()
                        }
                    }
                    _ => continue,
                };

                say(&http, channel, &reply).await;
            }

            Event::InteractionCreate(interaction) => {
                if interaction.kind != InteractionType::MessageComponent { continue; }

                let user_id = interaction
                    .author_id()
                    .map(|id| id.get())
                    .unwrap_or(0);

                if !is_user_allowed(user_id) {
                    eprintln!("[Discord bot] Interaction refusée (utilisateur {user_id} non autorisé).");
                    let _ = app.emit("discord-unauthorized", serde_json::json!({
                        "user_id": user_id.to_string(),
                        "name": interaction.author().map(|u| u.name.clone()),
                        "source": "button",
                    }));
                    let data = InteractionResponseDataBuilder::new()
                        .content("⛔ Vous n'êtes pas autorisé à utiliser ce bot.")
                        .flags(MessageFlags::EPHEMERAL)
                        .build();
                    let resp = InteractionResponse {
                        kind: InteractionResponseType::ChannelMessageWithSource,
                        data: Some(data),
                    };
                    let _ = http
                        .interaction(app_id)
                        .create_response(interaction.id, &interaction.token, &resp)
                        .await;
                    continue;
                }

                if !check_rate_limit(&rate_limits, user_id) {
                    let data = InteractionResponseDataBuilder::new()
                        .content(format!(
                            "⏱️ Trop de commandes. Limite : {} commandes / {}s.",
                            RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_SECS
                        ))
                        .flags(MessageFlags::EPHEMERAL)
                        .build();
                    let resp = InteractionResponse {
                        kind: InteractionResponseType::ChannelMessageWithSource,
                        data: Some(data),
                    };
                    let _ = http
                        .interaction(app_id)
                        .create_response(interaction.id, &interaction.token, &resp)
                        .await;
                    continue;
                }

                let custom_id = match &interaction.data {
                    Some(InteractionData::MessageComponent(d)) => d.custom_id.clone(),
                    _ => continue,
                };

                // Par défaut : nouveau message éphémère. Les boutons de confirmation
                // remplacent au contraire le message de confirmation (boutons retirés).
                let mut kind = InteractionResponseType::ChannelMessageWithSource;
                let mut components: Vec<Component> = Vec::new();

                let response_text = match custom_id.as_str() {
                    "status" => format_status(),
                    "queue"  => format_queue(),
                    "skip" => {
                        if skip_ffmpeg_process() {
                            "⏭ Fichier actuel ignoré, passage au suivant.".to_string()
                        } else {
                            "ℹ️ Aucun encodage en cours.".to_string()
                        }
                    }
                    "pause" => {
                        if pause_ffmpeg_process() {
                            let _ = app.emit("encode-paused", true);
                            "⏸ Encodage mis en pause.".to_string()
                        } else {
                            "ℹ️ Impossible de mettre en pause (aucun encodage actif ou déjà en pause).".to_string()
                        }
                    }
                    "resume" => {
                        if resume_ffmpeg_process() {
                            let _ = app.emit("encode-paused", false);
                            "▶️ Encodage repris.".to_string()
                        } else {
                            "ℹ️ Impossible de reprendre (aucune pause active).".to_string()
                        }
                    }
                    "cancel" => {
                        if ENCODING.load(Ordering::Acquire) {
                            components = cancel_confirm_components();
                            CANCEL_CONFIRM_TEXT.to_string()
                        } else {
                            "ℹ️ Aucun encodage en cours.".to_string()
                        }
                    }
                    CANCEL_ABORT_ID => {
                        kind = InteractionResponseType::UpdateMessage;
                        "↩ Annulation abandonnée, l'encodage continue.".to_string()
                    }
                    id if id.starts_with(CANCEL_CONFIRM_PREFIX) => {
                        kind = InteractionResponseType::UpdateMessage;
                        if cancel_confirm_valid(id) {
                            do_cancel(&app).await
                        } else {
                            "⌛ Confirmation expirée, rien n'a été annulé. Relancez `!cancel`.".to_string()
                        }
                    }
                    _ => continue,
                };

                let mut builder = InteractionResponseDataBuilder::new()
                    .content(response_text)
                    .components(components);
                // Éphémère uniquement pour une nouvelle réponse ; une mise à jour garde
                // la visibilité du message d'origine.
                if kind == InteractionResponseType::ChannelMessageWithSource {
                    builder = builder.flags(MessageFlags::EPHEMERAL);
                }
                let data = builder.build();
                let resp = InteractionResponse {
                    kind,
                    data: Some(data),
                };
                if let Err(e) = http
                    .interaction(app_id)
                    .create_response(interaction.id, &interaction.token, &resp)
                    .await
                {
                    eprintln!("[Discord bot] Erreur réponse interaction : {e}");
                }
            }

            Event::GatewayClose(_) => {
                eprintln!("[Discord bot] Gateway fermée.");
                break;
            }

            _ => {}
        }
    }

    crate::state::BOT_CONNECTED.store(false, Ordering::Release);
    *crate::state::BOT_NAME.lock().unwrap_or_else(|e| e.into_inner()) = String::new();
    let _ = app.emit("discord-bot-disconnected", ());
    None
}