use tauri::{AppHandle, Emitter};
use std::sync::atomic::Ordering;
use std::sync::Mutex;
use std::collections::HashMap;
use std::time::Instant;
use tokio_util::sync::CancellationToken;
use crate::state::{
    ENCODING, snapshot,
    resume_ffmpeg_process, skip_ffmpeg_process, PauseAttempt, PauseRequest,
};
use crate::commands::encoding::cancel_encoding_and_cleanup;
use crate::services::discord_panel::{self as panel, DiskInfo, PanelView};
use crate::services::discord_reply::{self as reply, Tone};
use crate::services::discord_relay;
use crate::services::end_action::{self, EndAction};

use twilight_gateway::{Event, EventTypeFlags, Intents, Shard, ShardId, StreamExt as _};
use twilight_http::Client as HttpClient;
use twilight_model::application::command::{Command, CommandType};
use twilight_model::application::interaction::application_command::CommandOptionValue;
use twilight_model::application::interaction::{
    Interaction, InteractionContextType, InteractionData, InteractionType,
};
use twilight_model::channel::message::component::{ActionRow, Button, ButtonStyle, Component};
use twilight_model::channel::message::{Embed, MessageFlags};
use twilight_model::http::interaction::{
    InteractionResponse, InteractionResponseData, InteractionResponseType,
};
use twilight_model::id::marker::{ApplicationMarker, ChannelMarker, MessageMarker};
use twilight_model::id::Id;
use twilight_util::builder::command::{CommandBuilder, IntegerBuilder, StringBuilder};
use twilight_util::builder::InteractionResponseDataBuilder;

// ── Rate limiting ─────────────────────────────────────────────────────────────

/// Fenêtre glissante : max 2 commandes par utilisateur sur 10 secondes.
const RATE_LIMIT_MAX: usize = 2;
const RATE_LIMIT_WINDOW_SECS: u64 = 10;

type RateLimitMap = Mutex<HashMap<u64, Vec<Instant>>>;

fn check_rate_limit(map: &RateLimitMap, user_id: u64) -> bool {
    check_rate_limit_at(map, user_id, Instant::now())
}

/// Les utilisateurs dont la fenêtre est écoulée sont retirés : la table ne grossit pas avec le temps.
fn check_rate_limit_at(map: &RateLimitMap, user_id: u64, now: Instant) -> bool {
    let mut guard = map.lock().unwrap_or_else(|e| e.into_inner());
    let window = std::time::Duration::from_secs(RATE_LIMIT_WINDOW_SECS);
    guard.retain(|_, ts| {
        ts.retain(|t| now.saturating_duration_since(*t) < window);
        !ts.is_empty()
    });
    let timestamps = guard.entry(user_id).or_default();
    if timestamps.len() >= RATE_LIMIT_MAX {
        return false;
    }
    timestamps.push(now);
    true
}

// ── Token ─────────────────────────────────────────────────────────────────────

/// Nettoyage défensif d'un token collé : espaces, retours à la ligne, guillemets et préfixe `Bot `,
/// dans n'importe quel ordre. Partagé avec les tests de connexion des réglages.
pub fn clean_token(raw: &str) -> String {
    let t = raw.trim().trim_matches('"').trim_matches('\'').trim();
    t.strip_prefix("Bot ").unwrap_or(t).trim().to_string()
}

// ── Fin de session ────────────────────────────────────────────────────────────

/// Pourquoi une session du bot s'est terminée : la supervision en déduit s'il faut réessayer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SessionEnd {
    /// Refus définitif (token refusé, fermeture sans reconnexion possible) : compte comme un échec.
    Fatal(String),
    /// Discord injoignable avant la connexion (réseau absent, panne) : à réessayer sans limite.
    Unreachable(String),
    /// Session terminée ; `was_ready` : le bot avait réussi à se connecter.
    Ended { was_ready: bool },
}

/// Statut HTTP d'une erreur de réponse Discord ; `None` pour une erreur réseau ou interne.
fn http_status(e: &twilight_http::Error) -> Option<u16> {
    match e.kind() {
        twilight_http::error::ErrorType::Response { status, .. } => Some(status.get()),
        _ => None,
    }
}

/// Classe l'échec de validation du token : seul un 401 est un refus définitif.
fn classify_auth_error(status: Option<u16>, message: String) -> SessionEnd {
    if status == Some(401) {
        SessionEnd::Fatal("Token refusé par Discord (401) : vérifie le token du bot.".to_string())
    } else {
        SessionEnd::Unreachable(message)
    }
}

fn set_disconnected() {
    crate::state::BOT_CONNECTED.store(false, Ordering::Release);
    *crate::state::BOT_NAME.lock().unwrap_or_else(|e| e.into_inner()) = String::new();
}

// ── Contrôle d'accès (whitelist) ──────────────────────────────────────────────

/// Relit la config à chaque commande pour que la whitelist s'applique sans
/// redémarrage. Seuls les champs d'accès sont lus (le token n'est pas déchiffré).
/// Échec fermé : si le fichier existe mais est illisible, on refuse.
#[derive(serde::Deserialize, Default)]
struct Access {
    #[serde(default)]
    restrict_access: bool,
    #[serde(default, with = "crate::models::u64_list_as_strings")]
    allowed_user_ids: Vec<u64>,
}

impl Access {
    fn allows(&self, user_id: u64) -> bool {
        !self.restrict_access || self.allowed_user_ids.contains(&user_id)
    }

    /// Liste blanche réellement active (cochée et non vide).
    fn whitelist_active(&self) -> bool {
        self.restrict_access && !self.allowed_user_ids.is_empty()
    }
}

/// `Ok(None)` : pas de fichier de config (rien n'a pu être restreint). `Err` : fichier illisible.
fn read_access() -> Result<Option<Access>, String> {
    let path = crate::utils::config_path();
    let Ok(data) = std::fs::read_to_string(&path) else {
        return if path.exists() { Err("config illisible".into()) } else { Ok(None) };
    };
    serde_json::from_str::<Access>(&data).map(Some).map_err(|e| e.to_string())
}

/// Fonction « Encodage » coupée dans les réglages : relu à chaque fois, sans redémarrage ni déchiffrement du token.
fn encoding_off() -> bool {
    #[derive(serde::Deserialize)]
    struct Switch {
        #[serde(default)]
        discord_encoding_off: bool,
    }
    std::fs::read_to_string(crate::utils::config_path())
        .ok()
        .and_then(|s| serde_json::from_str::<Switch>(&s).ok())
        .is_some_and(|s| s.discord_encoding_off)
}

pub fn is_user_allowed(user_id: u64) -> bool {
    match read_access() {
        Ok(None) => true,
        Ok(Some(a)) => a.allows(user_id),
        Err(e) => {
            eprintln!("[Discord bot] Config d'accès illisible, accès refusé : {e}");
            false
        }
    }
}

/// `true` si la liste blanche est active : condition pour programmer la veille ou l'arrêt depuis Discord.
fn whitelist_active() -> bool {
    matches!(read_access(), Ok(Some(a)) if a.whitelist_active())
}

// ── Commandes slash ───────────────────────────────────────────────────────────

/// Commandes slash (nom, description) : source unique de l'enregistrement auprès de Discord et de `/help`.
/// Garder la liste du front (`src/ui/setting/bot/botModel.ts`) alignée.
pub const SLASH_COMMANDS: &[(&str, &str)] = &[
    ("status", "Progression de l'encodage en cours"),
    ("queue",  "Liste des fichiers en attente"),
    ("skip",   "Passer au fichier suivant"),
    ("pause",  "Mettre l'encodage en pause"),
    ("resume", "Reprendre l'encodage"),
    ("cancel", "Annuler l'encodage (avec confirmation)"),
    ("panel",  "Publier le panneau de contrôle en direct"),
    ("history", "Derniers encodages terminés"),
    ("fin",    "Action à la fin du lot : veille, arrêt du PC…"),
    ("stats",  "Bilan global des encodages"),
    ("help",   "Afficher l'aide"),
];

/// Commande `/history` et son option facultative « nombre » (1 à 25).
const HISTORY_COMMAND: &str = "history";
const HISTORY_COUNT_OPTION: &str = "nombre";

/// Commande `/fin` et son option obligatoire « action ».
const END_COMMAND: &str = "fin";
const END_ACTION_OPTION: &str = "action";
/// Choix proposés par Discord : (libellé, identifiant `EndAction`).
const END_CHOICES: [(&str, &str); 4] = [
    ("Rien", "none"),
    ("Mise en veille", "sleep"),
    ("Veille prolongée", "hibernate"),
    ("Arrêt du PC", "shutdown"),
];
/// Bouton « Annuler » du message de compte à rebours.
const END_CANCEL_ID: &str = "end_cancel";

/// Commande ouvrant le panneau (réponse avec embed + boutons, traitée à part).
const PANEL_COMMAND: &str = "panel";

/// Définitions envoyées à Discord, utilisables uniquement sur un serveur.
fn slash_commands() -> Vec<Command> {
    SLASH_COMMANDS
        .iter()
        .map(|(name, desc)| {
            let mut b = CommandBuilder::new(*name, *desc, CommandType::ChatInput)
                .contexts([InteractionContextType::Guild]);
            if *name == END_COMMAND {
                b = b.option(
                    StringBuilder::new(END_ACTION_OPTION, "Ce que fait le PC une fois le lot terminé")
                        .required(true)
                        .choices(END_CHOICES),
                );
            }
            if *name == HISTORY_COMMAND {
                b = b.option(
                    IntegerBuilder::new(
                        HISTORY_COUNT_OPTION,
                        format!("Nombre d'encodages à afficher ({} par défaut)", reply::HISTORY_DEFAULT),
                    )
                    .min_value(1)
                    .max_value(reply::HISTORY_MAX as i64),
                );
            }
            b.build()
        })
        .collect()
}

/// Action commune aux commandes slash et aux boutons du panneau (même nom des deux côtés).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Action { Status, Queue, Help, History, Stats, Skip, Pause, Resume, Cancel }

impl Action {
    fn parse(name: &str) -> Option<Self> {
        Some(match name {
            "status" => Self::Status,
            "queue"  => Self::Queue,
            "help"   => Self::Help,
            "history" => Self::History,
            "stats"  => Self::Stats,
            "skip"   => Self::Skip,
            "pause"  => Self::Pause,
            "resume" => Self::Resume,
            "cancel" => Self::Cancel,
            _ => return None,
        })
    }

    /// Réponse visible par tout le salon pour les actions qui modifient l'encodage (on voit qui a agi) ;
    /// les consultations restent éphémères pour ne pas encombrer le salon.
    fn is_public(self) -> bool {
        matches!(self, Self::Skip | Self::Pause | Self::Resume | Self::Cancel)
    }
}

/// Embed de la réponse et boutons éventuels (confirmation d'annulation).
struct Reply {
    embed: Embed,
    components: Vec<Component>,
}

impl From<Embed> for Reply {
    fn from(embed: Embed) -> Self {
        Self { embed, components: Vec::new() }
    }
}

fn no_encoding() -> Embed {
    reply::feedback(Tone::Neutral, "ℹ️ Aucun encodage en cours", None)
}

/// Où activer la liste blanche, avec les noms affichés par l'app (voir `BotAccess.svelte`).
const WHITELIST_HINT: &str = "Pour programmer la veille ou l'arrêt depuis Discord, limitez d'abord le bot à des personnes \
    choisies : Paramètres › Bot Discord › Connexion et accès › Qui peut piloter.";

/// Réponse à `/fin` et sa visibilité (publique quand le choix est enregistré : on voit qui l'a programmé).
fn end_command(app: &AppHandle, choice: Option<&str>, by: &str) -> (Embed, bool) {
    if !whitelist_active() {
        return (reply::feedback(Tone::Warning, "🔒 Liste blanche requise", Some(
            WHITELIST_HINT,
        )), false);
    }
    let Some(action) = choice.and_then(EndAction::parse) else {
        return (reply::feedback(Tone::Neutral, "ℹ️ Action inconnue", Some("Choisissez une action dans la liste.")), false);
    };
    match end_action::set_choice(app, action) {
        Ok(()) => (reply::end_choice(action, by), true),
        Err(e) => (reply::feedback(Tone::Danger, "⚠️ Action indisponible", Some(&e)), false),
    }
}

/// Bouton « Annuler » du message de compte à rebours.
fn end_cancel_components() -> Vec<Component> {
    vec![Component::ActionRow(ActionRow {
        components: vec![btn(END_CANCEL_ID, "↩ Annuler", ButtonStyle::Primary)],
    })]
}

/// Nombre d'encodages demandé à `/history`, ramené dans les bornes.
fn history_count(requested: Option<i64>) -> usize {
    requested
        .map(|n| n.clamp(1, reply::HISTORY_MAX as i64) as usize)
        .unwrap_or(reply::HISTORY_DEFAULT)
}

/// Attente d'une pause avant de répondre : Discord veut une réponse en moins de 3 s.
const PAUSE_REPLY_WAIT: std::time::Duration = std::time::Duration::from_millis(1500);

/// Met l'encodage en pause. Entre deux fichiers il n'y a rien à suspendre : on attend le suivant et, s'il tarde, on
/// répond tout de suite et la pause s'applique dès qu'il démarre.
async fn pause(app: &AppHandle) -> Embed {
    let request = PauseRequest::ask();
    match request.wait(Some(PAUSE_REPLY_WAIT)).await {
        PauseAttempt::Paused => {
            let _ = app.emit("encode-paused", true);
            reply::feedback(Tone::Warning, "⏸ Encodage mis en pause", None)
        }
        PauseAttempt::Waiting => {
            let app = app.clone();
            tokio::spawn(async move {
                if request.wait(None).await == PauseAttempt::Paused {
                    let _ = app.emit("encode-paused", true);
                }
            });
            reply::feedback(Tone::Warning, "⏸ Pause demandée", Some("Elle s'appliquera dès que le fichier suivant démarre."))
        }
        PauseAttempt::Refused => reply::feedback(Tone::Neutral, "ℹ️ Impossible de mettre en pause",
            Some("Aucun encodage actif, ou déjà en pause.")),
    }
}

/// `count` : option « nombre » de `/history` (ignorée par les autres actions).
async fn run_action(action: Action, app: &AppHandle, count: Option<i64>) -> Reply {
    match action {
        Action::Status => {
            let snap = snapshot();
            reply::status(&snap, DiskInfo::read(&snap).as_ref(), end_action::choice()).into()
        }
        Action::History => match crate::db::load_encoded_files_from_db(history_count(count) as u64).await {
            Ok(rows) => reply::history(&rows).into(),
            Err(e) => reply::feedback(Tone::Danger, "⚠️ Historique illisible", Some(&e.to_string())).into(),
        },
        Action::Stats => match crate::db::load_stats_from_db().await {
            Ok(st) => reply::stats(&st).into(),
            Err(e) => reply::feedback(Tone::Danger, "⚠️ Statistiques illisibles", Some(&e.to_string())).into(),
        },
        Action::Queue  => reply::queue(&snapshot()).into(),
        Action::Help   => reply::help(SLASH_COMMANDS, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_SECS).into(),
        Action::Skip => {
            if skip_ffmpeg_process() {
                reply::feedback(Tone::Info, "⏭ Fichier actuel ignoré", Some("Passage au fichier suivant.")).into()
            } else {
                no_encoding().into()
            }
        }
        Action::Pause => pause(app).await.into(),
        Action::Resume => {
            if resume_ffmpeg_process() {
                let _ = app.emit("encode-paused", false);
                reply::feedback(Tone::Success, "▶️ Encodage repris", None).into()
            } else {
                reply::feedback(Tone::Neutral, "ℹ️ Impossible de reprendre", Some("Aucune pause active.")).into()
            }
        }
        Action::Cancel => {
            if ENCODING.load(Ordering::Acquire) {
                Reply { embed: cancel_confirm_embed(), components: cancel_confirm_components() }
            } else {
                no_encoding().into()
            }
        }
    }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/// Message d'une fermeture du gateway sans reconnexion possible (règle de Twilight, `can_reconnect`) ;
/// `None` si Twilight se reconnecte tout seul.
fn fatal_close_message(code: u16) -> Option<String> {
    use twilight_model::gateway::CloseCode;
    let close = CloseCode::try_from(code).ok().filter(|c| !c.can_reconnect())?;
    Some(match code {
        4004 => "Token refusé par Discord (4004) : vérifie le token du bot.".to_string(),
        4014 => "Intent non autorisé (4014) : active-le dans le portail développeur Discord.".to_string(),
        _ => format!("Connexion refusée par Discord ({code} : {close})."),
    })
}

// ── Réponses aux interactions ─────────────────────────────────────────────────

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

/// Réponse visible uniquement par l'auteur de l'interaction.
fn ephemeral(embed: Embed) -> InteractionResponseData {
    InteractionResponseDataBuilder::new()
        .embeds([embed])
        .flags(MessageFlags::EPHEMERAL)
        .build()
}

/// Remplace le message d'origine (confirmation d'annulation) et retire ses boutons.
fn replace_message(embed: Embed) -> InteractionResponseData {
    InteractionResponseDataBuilder::new()
        .embeds([embed])
        .components([])
        .build()
}

async fn respond(
    http: &HttpClient,
    app_id: Id<ApplicationMarker>,
    interaction: &Interaction,
    kind: InteractionResponseType,
    data: InteractionResponseData,
) {
    let resp = InteractionResponse { kind, data: Some(data) };
    if let Err(e) = http
        .interaction(app_id)
        .create_response(interaction.id, &interaction.token, &resp)
        .await
    {
        eprintln!("[Discord bot] Erreur réponse interaction : {e}");
    }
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

fn cancel_confirm_embed() -> Embed {
    reply::feedback(
        Tone::Warning,
        "⚠️ Annuler l'encodage en cours ?",
        Some(&format!(
            "Le fichier partiel sera supprimé et la file interrompue.\nConfirmez dans les {CANCEL_CONFIRM_TTL_SECS} secondes."
        )),
    )
}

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
async fn do_cancel(app: &AppHandle) -> Embed {
    if ENCODING.load(Ordering::Acquire) {
        // BUG-02 : passe par le nettoyage partagé pour que le fichier partiel soit supprimé.
        cancel_encoding_and_cleanup(app.clone()).await;
        let _ = app.emit("encode-cancelled", ());
        // La suppression du partiel se fait juste après, en arrière-plan, et peut échouer.
        reply::feedback(Tone::Danger, "⏹ Encodage annulé depuis Discord",
            Some("Le fichier partiel va être supprimé."))
    } else {
        no_encoding()
    }
}

// ── Panneau de contrôle en direct ─────────────────────────────────────────────

/// Fréquence de lecture de l'état de l'encodeur par la tâche du panneau.
const PANEL_POLL: std::time::Duration = std::time::Duration::from_secs(2);
/// Intervalle minimal entre deux modifications pour un simple avancement (changement d'état : immédiat).
const PANEL_MIN_EDIT: std::time::Duration = std::time::Duration::from_secs(15);

/// Panneau suivi (un seul à la fois) et réveil de sa tâche de mise à jour.
#[derive(Default)]
struct LivePanel {
    message: Mutex<Option<Id<MessageMarker>>>,
    wake: tokio::sync::Notify,
}

impl LivePanel {
    fn get(&self) -> Option<Id<MessageMarker>> {
        *self.message.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Remplace le panneau suivi ; renvoie l'ancien.
    fn replace(&self, message: Option<Id<MessageMarker>>) -> Option<Id<MessageMarker>> {
        std::mem::replace(&mut *self.message.lock().unwrap_or_else(|e| e.into_inner()), message)
    }

    /// Mise à jour immédiate (après un clic ou une commande qui change l'état).
    fn refresh(&self) {
        self.wake.notify_one();
    }
}

/// Envoie un panneau reflétant l'état actuel ; renvoie l'identifiant du message.
async fn post_panel(http: &HttpClient, channel_id: Id<ChannelMarker>) -> Result<Id<MessageMarker>, String> {
    let snap = snapshot();
    let view = PanelView::of(&snap)
        .with_disk(DiskInfo::read(&snap).as_ref())
        .with_end_action(end_action::choice());
    let msg = http
        .create_message(channel_id)
        .embeds(&[view.embed(&panel::now_clock())])
        .components(&panel::components(view.state))
        .await
        .map_err(|e| e.to_string())?
        .model()
        .await
        .map_err(|e| e.to_string())?;
    Ok(msg.id)
}

/// Envoie le panneau dans un salon sans le suivre (test du panneau depuis les réglages).
pub async fn send_panel(http: &HttpClient, channel_id: Id<ChannelMarker>) -> Result<(), String> {
    post_panel(http, channel_id).await.map(|_| ()).map_err(|e| {
        eprintln!("[Discord bot] Erreur envoi panneau : {e}");
        e
    })
}

/// `true` si Discord répond que le message n'existe plus (supprimé à la main).
fn is_not_found(e: &twilight_http::Error) -> bool {
    http_status(e) == Some(404)
}

/// Intervalle de relecture de l'espace disque pendant un encodage.
const DISK_POLL: std::time::Duration = std::time::Duration::from_secs(30);

/// Espace disque du lot en cours : relu toutes les 30 s, alerte publiée une seule fois par lot.
#[derive(Default)]
struct DiskWatch {
    last_read: Option<Instant>,
    disk: Option<DiskInfo>,
    alerted: bool,
}

impl DiskWatch {
    /// Met la mesure à jour si besoin ; `true` quand l'alerte « espace faible » doit être publiée.
    fn update(
        &mut self,
        s: &crate::state::EncoderSnapshot,
        now: Instant,
        read: impl FnOnce(&crate::state::EncoderSnapshot) -> Option<DiskInfo>,
    ) -> bool {
        if !s.encoding {
            // Fin du lot : le prochain lot pourra de nouveau alerter.
            *self = Self::default();
            return false;
        }
        if self.last_read.is_none_or(|t| now.saturating_duration_since(t) >= DISK_POLL) {
            self.disk = read(s);
            self.last_read = Some(now);
        }
        if !self.alerted && self.disk.as_ref().is_some_and(DiskInfo::is_low) {
            self.alerted = true;
            return true;
        }
        false
    }
}

/// Remplace le message du compte à rebours par son issue (annulé, en cours, échec) une fois celui-ci terminé.
async fn close_end_message(
    http: &HttpClient,
    channel: Id<ChannelMarker>,
    end_msg: &mut Option<(u64, Id<MessageMarker>, EndAction)>,
) {
    if let Some((id, message, action)) = *end_msg {
        if let Some(outcome) = end_action::finished(id) {
            let embeds = [reply::end_finished(action, &outcome)];
            let _ = http.update_message(channel, message).embeds(Some(&embeds)).components(Some(&[])).await;
            *end_msg = None;
        }
    }
}

/// Publie le message du compte à rebours de fin de file, avec son bouton « Annuler ».
async fn open_end_message(
    http: &HttpClient,
    channel: Id<ChannelMarker>,
    end_msg: &mut Option<(u64, Id<MessageMarker>, EndAction)>,
) {
    let Some(cd) = end_action::countdown() else { return };
    if end_msg.is_some_and(|(id, _, _)| id == cd.id) {
        return;
    }
    let sent = http
        .create_message(channel)
        .embeds(&[reply::end_countdown(cd.action, cd.deadline_unix)])
        .components(&end_cancel_components())
        .await;
    match sent {
        Ok(resp) => match resp.model().await {
            Ok(msg) => *end_msg = Some((cd.id, msg.id, cd.action)),
            Err(e) => eprintln!("[Discord bot] Message de fin de file illisible : {e}"),
        },
        Err(e) => {
            eprintln!("[Discord bot] Message de fin de file non envoyé : {e}");
            // Pas de nouvel essai toutes les 2 s : ce compte à rebours reste sans message.
            *end_msg = Some((cd.id, Id::new(1), cd.action));
        }
    }
}

/// Garde le panneau suivi à jour tant que le bot tourne, et surveille l'espace disque.
async fn run_live_panel(
    http: std::sync::Arc<HttpClient>,
    channel: Id<ChannelMarker>,
    live: std::sync::Arc<LivePanel>,
    cancel: CancellationToken,
) {
    let mut shown: Option<(Id<MessageMarker>, PanelView)> = None;
    let mut last_edit: Option<Instant> = None;
    let mut disk_watch = DiskWatch::default();
    // Message « ⏻ … dans 60 s » publié pour le compte à rebours en cours : (id, message, action).
    let mut end_msg: Option<(u64, Id<MessageMarker>, EndAction)> = None;
    loop {
        tokio::select! {
            _ = cancel.cancelled() => break,
            _ = live.wake.notified() => {}
            _ = tokio::time::sleep(PANEL_POLL) => {}
        }
        // Même « Encodage » coupé : un compte à rebours déjà annoncé doit montrer son issue.
        close_end_message(&http, channel, &mut end_msg).await;
        // Fonction « Encodage » coupée : le panneau garde son dernier état, aucun message ne part.
        if encoding_off() {
            continue;
        }
        let snap = snapshot();
        if disk_watch.update(&snap, Instant::now(), DiskInfo::read) {
            if let Some(disk) = &disk_watch.disk {
                eprintln!("[Discord bot] Espace disque faible : {}", disk.label());
                if let Err(e) = http.create_message(channel).embeds(&[reply::disk_alert(disk)]).await {
                    eprintln!("[Discord bot] Alerte disque non envoyée : {e}");
                }
            }
        }
        open_end_message(&http, channel, &mut end_msg).await;
        let Some(message) = live.get() else {
            shown = None;
            continue;
        };
        let view = PanelView::of(&snap)
            .with_disk(disk_watch.disk.as_ref())
            .with_end_action(end_action::choice());
        let due = match &shown {
            Some((id, prev)) if *id == message => {
                *prev != view
                    && (prev.is_transition_to(&view)
                        || last_edit.is_none_or(|t| t.elapsed() >= PANEL_MIN_EDIT))
            }
            _ => true, // nouveau panneau (ou reprise après redémarrage) : à afficher tout de suite
        };
        if !due {
            continue;
        }
        let embeds = [view.embed(&panel::now_clock())];
        let components = panel::components(view.state);
        let res = http
            .update_message(channel, message)
            .embeds(Some(&embeds))
            .components(Some(&components))
            .await;
        last_edit = Some(Instant::now());
        match res {
            Ok(_) => shown = Some((message, view)),
            Err(e) if is_not_found(&e) => {
                eprintln!("[Discord bot] Panneau supprimé dans Discord, il n'est plus suivi.");
                // Ne pas oublier un panneau plus récent publié entre-temps.
                let mut guard = live.message.lock().unwrap_or_else(|e| e.into_inner());
                if *guard == Some(message) {
                    *guard = None;
                    panel::forget();
                }
                shown = None;
            }
            Err(e) => eprintln!("[Discord bot] Mise à jour du panneau impossible : {e}"),
        }
    }
}

// ── Enregistrement des commandes ──────────────────────────────────────────────

/// Enregistre les commandes slash sur le serveur du salon de commandes. Commandes de serveur : disponibles
/// immédiatement. La liste est écrasée à chaque fois, relancer ne crée donc pas de doublon.
async fn register_commands(
    http: &HttpClient,
    app_id: Id<ApplicationMarker>,
    channel: Id<ChannelMarker>,
) -> Result<usize, String> {
    let ch = http
        .channel(channel)
        .await
        .map_err(|e| format!("salon de commandes inaccessible ({e})"))?
        .model()
        .await
        .map_err(|e| e.to_string())?;
    let guild_id = ch
        .guild_id
        .ok_or_else(|| "le salon de commandes n'appartient à aucun serveur".to_string())?;
    let commands = slash_commands();
    http.interaction(app_id)
        .set_guild_commands(guild_id, &commands)
        .await
        .map_err(|e| format!("{e} — réinvite le bot avec le scope « applications.commands »"))?;
    Ok(commands.len())
}

/// `true` si l'interaction vient du salon de commandes.
fn in_command_channel(interaction: &Interaction, channel: Id<ChannelMarker>) -> bool {
    interaction.channel.as_ref().map(|c| c.id) == Some(channel)
}

/// Origine d'une interaction acceptée par le bot.
/// Options reçues avec une commande slash.
#[derive(Default)]
struct CommandArgs {
    /// « nombre » de `/history`.
    count: Option<i64>,
    /// « action » de `/fin`.
    end_action: Option<String>,
}

enum Trigger {
    Command(String, CommandArgs),
    Button(String),
}

impl Trigger {
    /// Accepté même quand la fonction « Encodage » est coupée : annuler la veille ou l'arrêt du PC, sinon il
    /// s'éteindrait malgré le clic.
    fn works_when_off(&self) -> bool {
        matches!(self, Trigger::Button(id) if id == END_CANCEL_ID)
    }
}

/// Ce qu'il faut pour répondre à une interaction, qu'elle arrive par la gateway ou par le relais du Worker.
struct Session {
    http: std::sync::Arc<HttpClient>,
    app_id: Id<ApplicationMarker>,
    app: AppHandle,
    channel: Id<ChannelMarker>,
    rate_limits: RateLimitMap,
    live: std::sync::Arc<LivePanel>,
}

impl Session {
    async fn handle(&self, interaction: &Interaction) {
        let Session { http, app, rate_limits, live, .. } = self;
        let (app_id, channel) = (self.app_id, self.channel);
        let trigger = match (interaction.kind, &interaction.data) {
            (InteractionType::ApplicationCommand, Some(InteractionData::ApplicationCommand(d))) => {
                let mut args = CommandArgs::default();
                for o in &d.options {
                    match (o.name.as_str(), &o.value) {
                        (HISTORY_COUNT_OPTION, CommandOptionValue::Integer(n)) => args.count = Some(*n),
                        (END_ACTION_OPTION, CommandOptionValue::String(v)) => args.end_action = Some(v.clone()),
                        _ => {}
                    }
                }
                Trigger::Command(d.name.clone(), args)
            }
            (InteractionType::MessageComponent, Some(InteractionData::MessageComponent(d))) => {
                Trigger::Button(d.custom_id.clone())
            }
            _ => return,
        };

        let user_id = interaction.author_id().map(|id| id.get()).unwrap_or(0);

        if !is_user_allowed(user_id) {
            eprintln!("[Discord bot] Interaction refusée (utilisateur {user_id} non autorisé).");
            // user_id en chaîne : un snowflake dépasse 2^53 côté JS.
            let _ = app.emit("discord-unauthorized", serde_json::json!({
                "user_id": user_id.to_string(),
                "name": interaction.author().map(|u| u.name.clone()),
                "source": if matches!(trigger, Trigger::Button(_)) { "button" } else { "command" },
            }));
            respond(http, app_id, interaction, InteractionResponseType::ChannelMessageWithSource,
                ephemeral(reply::feedback(Tone::Danger, "⛔ Accès refusé",
                    Some("Vous n'êtes pas autorisé à utiliser ce bot.")))).await;
            return;
        }

        if !check_rate_limit(rate_limits, user_id) {
            respond(http, app_id, interaction, InteractionResponseType::ChannelMessageWithSource,
                ephemeral(reply::feedback(Tone::Warning, "⏱️ Trop de commandes",
                    Some(&format!("Limite : {RATE_LIMIT_MAX} commandes / {RATE_LIMIT_WINDOW_SECS} s."))))).await;
            return;
        }

        if !trigger.works_when_off() && encoding_off() {
            respond(http, app_id, interaction, InteractionResponseType::ChannelMessageWithSource,
                ephemeral(reply::feedback(Tone::Neutral, "Encodage désactivé",
                    Some("Réactivez-le dans RenCodeX : Paramètres › Bot Discord.")))).await;
            return;
        }

        match trigger {
            Trigger::Command(name, args) => {
                if !in_command_channel(interaction, channel) {
                    respond(http, app_id, interaction, InteractionResponseType::ChannelMessageWithSource,
                        ephemeral(reply::feedback(Tone::Warning, "ℹ️ Mauvais salon",
                            Some(&format!("Utilisez cette commande dans <#{channel}>."))))).await;
                    return;
                }

                // Ancien panneau à supprimer une fois la réponse envoyée (délai de 3 s de Discord).
                let mut replaced = None;
                let data = if name == PANEL_COMMAND {
                    match post_panel(http, channel).await {
                        Ok(id) => {
                            replaced = live.replace(Some(id)).filter(|old| *old != id);
                            panel::save(channel, id);
                            ephemeral(reply::feedback(Tone::Success, "📌 Panneau publié",
                                Some("Il se met à jour tout seul.")))
                        }
                        Err(e) => ephemeral(reply::feedback(Tone::Danger, "⚠️ Panneau impossible à publier", Some(&e))),
                    }
                } else if name == END_COMMAND {
                    let by = interaction.author().map(|u| u.name.clone()).unwrap_or_default();
                    let (embed, public) = end_command(app, args.end_action.as_deref(), &by);
                    let builder = InteractionResponseDataBuilder::new().embeds([embed]);
                    if public { builder.build() } else { builder.flags(MessageFlags::EPHEMERAL).build() }
                } else if let Some(action) = Action::parse(&name) {
                    let reply = run_action(action, app, args.count).await;
                    let builder = InteractionResponseDataBuilder::new()
                        .embeds([reply.embed])
                        .components(reply.components);
                    if action.is_public() { builder.build() }
                    else { builder.flags(MessageFlags::EPHEMERAL).build() }
                } else {
                    // Ancienne commande encore en cache côté Discord.
                    ephemeral(reply::feedback(Tone::Neutral, "ℹ️ Commande inconnue", Some("Tapez `/help`.")))
                };
                respond(http, app_id, interaction, InteractionResponseType::ChannelMessageWithSource, data).await;
                if let Some(old) = replaced {
                    let _ = http.delete_message(channel, old).await;
                }
                live.refresh();
            }

            Trigger::Button(custom_id) => {
                // Les boutons de confirmation remplacent le message de confirmation (boutons retirés) ;
                // les autres répondent par un nouveau message éphémère.
                let (kind, data) = if custom_id == END_CANCEL_ID {
                    // Annuler est l'action sûre : ouverte à tout utilisateur autorisé.
                    let who = interaction.author().map(|u| u.name.clone()).unwrap_or_default();
                    let pending = end_action::countdown();
                    let embed = match pending {
                        Some(cd) if end_action::cancel_countdown(app, &format!("Discord ({who})")) => {
                            reply::end_finished(cd.action, &end_action::Finished::Cancelled {
                                by: format!("Discord ({who})"),
                            })
                        }
                        _ => reply::feedback(Tone::Neutral, "ℹ️ Plus rien à annuler",
                            Some("Le compte à rebours est déjà terminé.")),
                    };
                    (InteractionResponseType::UpdateMessage, replace_message(embed))
                } else if custom_id == CANCEL_ABORT_ID {
                    (InteractionResponseType::UpdateMessage, replace_message(reply::feedback(
                        Tone::Success, "↩ Annulation abandonnée", Some("L'encodage continue."))))
                } else if custom_id.starts_with(CANCEL_CONFIRM_PREFIX) {
                    let embed = if cancel_confirm_valid(&custom_id) {
                        do_cancel(app).await
                    } else {
                        reply::feedback(Tone::Neutral, "⌛ Confirmation expirée",
                            Some("Rien n'a été annulé. Relancez `/cancel`."))
                    };
                    (InteractionResponseType::UpdateMessage, replace_message(embed))
                } else if let Some(action) = Action::parse(&custom_id) {
                    let reply = run_action(action, app, None).await;
                    (InteractionResponseType::ChannelMessageWithSource, InteractionResponseDataBuilder::new()
                        .embeds([reply.embed])
                        .components(reply.components)
                        .flags(MessageFlags::EPHEMERAL)
                        .build())
                } else {
                    return;
                };
                respond(http, app_id, interaction, kind, data).await;
                live.refresh();
            }
        }
    }
}

// ── Boucle principale ─────────────────────────────────────────────────────────

pub async fn start(
    token: String,
    channel_id: u64,
    app: AppHandle,
    cancel: CancellationToken,
) -> SessionEnd {
    let token = clean_token(&token);

    // Les interactions (commandes slash, boutons) arrivent sans intent : aucun intent privilégié requis.
    let intents = Intents::empty();

    let http = std::sync::Arc::new(HttpClient::new(format!("Bot {}", token)));

    // Valider le token et récupérer l'app_id via /users/@me.
    // On utilise current_user() (pas current_user_application() qui exige OAuth2).
    // Pour les bots, user.id == application_id.
    let app_id: Id<ApplicationMarker> = match http.current_user().await {
        Ok(resp) => match resp.model().await {
            Ok(user) => Id::new(user.id.get()),
            Err(e) => {
                eprintln!("[Discord bot] Réponse de Discord illisible : {e}");
                return SessionEnd::Unreachable(e.to_string());
            }
        },
        Err(e) => {
            let end = classify_auth_error(http_status(&e), e.to_string());
            match &end {
                SessionEnd::Fatal(msg) => {
                    eprintln!("[Discord bot] {msg}");
                    let _ = app.emit("discord-bot-error", serde_json::json!({ "message": msg }));
                }
                _ => eprintln!("[Discord bot] Discord injoignable : {e}"),
            }
            return end;
        }
    };

    let channel = Id::<ChannelMarker>::new(channel_id);

    // Non bloquant : sans commandes enregistrées, les boutons d'un panneau existant marchent encore.
    match register_commands(&http, app_id, channel).await {
        Ok(n) => eprintln!("[Discord bot] {n} commandes slash enregistrées."),
        Err(e) => {
            eprintln!("[Discord bot] Enregistrement des commandes slash impossible : {e}");
            let _ = app.emit("discord-bot-warning", serde_json::json!({
                "message": format!("Commandes slash non enregistrées : {e}"),
            }));
        }
    }

    // Infaillible dans twilight 0.16+ ; se reconnecte seul après une fermeture récupérable.
    let mut shard = Shard::new(ShardId::ONE, format!("Bot {}", token), intents);

    // Panneau en direct : reprend celui mémorisé avant un redémarrage. La tâche s'arrête avec cette session
    // (garde : quelle que soit la sortie de la fonction).
    let live = std::sync::Arc::new(LivePanel::default());
    live.replace(panel::load(channel));
    let panel_cancel = cancel.child_token();
    let _panel_guard = panel_cancel.clone().drop_guard();
    tokio::spawn(run_live_panel(http.clone(), channel, live.clone(), panel_cancel));

    // Bot unique avec le calendrier : Discord envoie les interactions au Worker, qui les transmet ici.
    let relay_cancel = cancel.child_token();
    let _relay_guard = relay_cancel.clone().drop_guard();
    let mut relayed = discord_relay::open(app_id, relay_cancel);
    let ctx = Session { http, app_id, app: app.clone(), channel, rate_limits: Mutex::new(HashMap::new()), live };

    let wanted = EventTypeFlags::READY | EventTypeFlags::RESUMED | EventTypeFlags::INTERACTION_CREATE;
    let mut bot_name: Option<String> = None;

    loop {
        let event = tokio::select! {
            _ = cancel.cancelled() => {
                eprintln!("[Discord bot] Arrêt gracieux demandé.");
                shard.close(twilight_gateway::CloseFrame::NORMAL);
                break;
            }
            Some(interaction) = relayed.recv() => {
                ctx.handle(&interaction).await;
                continue;
            }
            // `GatewayClose` arrive toujours, sans filtre.
            ev = shard.next_event(wanted) => {
                match ev {
                    Some(Ok(ev)) => ev,
                    // Jamais fatal avec Twilight (reconnexion, événement illisible) : les refus définitifs
                    // arrivent par `GatewayClose`.
                    Some(Err(e)) => {
                        eprintln!("[Discord bot] Erreur gateway : {e}");
                        continue;
                    }
                    None => {
                        eprintln!("[Discord bot] Connexion terminée.");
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
                bot_name = Some(name);
            }

            // Reprise de session après une fermeture récupérable : pas de nouveau `Ready`.
            Event::Resumed => {
                let name = bot_name.clone().unwrap_or_default();
                eprintln!("[Discord bot] Session reprise.");
                crate::state::BOT_CONNECTED.store(true, Ordering::Release);
                *crate::state::BOT_NAME.lock().unwrap_or_else(|e| e.into_inner()) = name.clone();
                let _ = app.emit("discord-bot-connected", serde_json::json!({ "name": name }));
            }

            Event::InteractionCreate(interaction) => ctx.handle(&interaction.0).await,

            Event::GatewayClose(frame) => {
                let code = frame.as_ref().map(|f| f.code);
                if let Some(msg) = code.and_then(fatal_close_message) {
                    eprintln!("[Discord bot] {msg}");
                    set_disconnected();
                    let _ = app.emit("discord-bot-error", serde_json::json!({ "message": msg }));
                    return SessionEnd::Fatal(msg);
                }
                // Fermeture récupérable (Discord demande une reconnexion, coupure réseau) : Twilight se
                // reconnecte seul, `Ready` ou `Resumed` signalera le retour.
                eprintln!("[Discord bot] Connexion fermée ({}), reconnexion automatique…",
                    code.map_or_else(|| "sans code".to_string(), |c| c.to_string()));
                set_disconnected();
                let _ = app.emit("discord-bot-disconnected", ());
            }

            _ => {}
        }
    }

    set_disconnected();
    let _ = app.emit("discord-bot-disconnected", ());
    SessionEnd::Ended { was_ready: bot_name.is_some() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slash_commands_are_valid_and_unique() {
        let mut names: Vec<&str> = SLASH_COMMANDS.iter().map(|(n, _)| *n).collect();
        for (name, desc) in SLASH_COMMANDS {
            let _ = CommandBuilder::new(*name, *desc, CommandType::ChatInput)
                .validate()
                .unwrap_or_else(|e| panic!("commande /{name} refusée par Discord : {e}"));
        }
        names.sort_unstable();
        names.dedup();
        assert_eq!(names.len(), SLASH_COMMANDS.len(), "noms de commandes en double");
        assert_eq!(slash_commands().len(), SLASH_COMMANDS.len());
    }

    #[test]
    fn only_the_shutdown_cancel_button_works_when_encoding_is_off() {
        assert!(Trigger::Button(END_CANCEL_ID.into()).works_when_off());
        for id in [CANCEL_ABORT_ID, CANCEL_CONFIRM_PREFIX, "pause", "skip"] {
            assert!(!Trigger::Button(id.into()).works_when_off(), "{id}");
        }
        for name in [END_COMMAND, PANEL_COMMAND, END_CANCEL_ID] {
            assert!(!Trigger::Command(name.into(), CommandArgs::default()).works_when_off(), "/{name}");
        }
    }

    /// Le chemin donné par le bot doit exister à l'écran.
    #[test]
    fn whitelist_hint_names_the_real_panel() {
        let page = include_str!("../../../src/ui/setting/bot/BotAccess.svelte");
        assert!(page.contains("title=\"Qui peut piloter\""));
        let tabs = include_str!("../../../src/lib/ui/windowTabs.ts");
        assert!(tabs.contains("label: \"Connexion et accès\""));
        assert!(WHITELIST_HINT.contains("Paramètres › Bot Discord › Connexion et accès › Qui peut piloter"));
    }

    #[test]
    fn every_command_is_handled() {
        for (name, _) in SLASH_COMMANDS {
            assert!(
                *name == PANEL_COMMAND || *name == END_COMMAND || Action::parse(name).is_some(),
                "/{name} sans action",
            );
        }
        assert_eq!(Action::parse("inconnue"), None);
    }

    #[test]
    fn every_panel_button_maps_to_an_action() {
        for row in panel::components(panel::PanelState::Running)
            .into_iter()
            .chain(panel::components(panel::PanelState::Paused))
        {
            let Component::ActionRow(row) = row else { panic!("rangée attendue") };
            for c in row.components {
                let Component::Button(b) = c else { panic!("bouton attendu") };
                let id = b.custom_id.expect("bouton sans custom_id");
                assert!(Action::parse(&id).is_some(), "bouton {id} sans action");
            }
        }
    }

    #[test]
    fn whitelist_must_be_checked_and_filled() {
        let a = |restrict_access, ids: Vec<u64>| Access { restrict_access, allowed_user_ids: ids };
        assert!(a(true, vec![42]).whitelist_active());
        assert!(!a(true, vec![]).whitelist_active(), "liste vide : restriction inactive");
        assert!(!a(false, vec![42]).whitelist_active());
        assert!(a(true, vec![42]).allows(42) && !a(true, vec![42]).allows(7));
        assert!(a(false, vec![]).allows(7));
    }

    #[test]
    fn end_command_offers_every_action() {
        let cmd = slash_commands().into_iter().find(|c| c.name == END_COMMAND).expect("/fin");
        assert_eq!(cmd.options.len(), 1);
        assert_eq!(cmd.options[0].required, Some(true));
        for (_, id) in END_CHOICES {
            assert!(EndAction::parse(id).is_some(), "choix {id} inconnu du module de fin de file");
        }
    }

    #[test]
    fn history_count_is_bounded() {
        assert_eq!(history_count(None), reply::HISTORY_DEFAULT);
        assert_eq!(history_count(Some(3)), 3);
        assert_eq!(history_count(Some(0)), 1);
        assert_eq!(history_count(Some(500)), reply::HISTORY_MAX);
    }

    #[test]
    fn history_command_has_count_option() {
        let cmd = slash_commands().into_iter().find(|c| c.name == HISTORY_COMMAND).expect("/history");
        assert_eq!(cmd.options.len(), 1);
        assert_eq!(cmd.options[0].name, HISTORY_COUNT_OPTION);
        assert!(slash_commands().iter()
            .filter(|c| c.name != HISTORY_COMMAND && c.name != END_COMMAND)
            .all(|c| c.options.is_empty()));
    }

    fn snap(encoding: bool) -> crate::state::EncoderSnapshot {
        crate::state::EncoderSnapshot {
            encoding, cancel: false, skip: false, pause: false, child_pid: None, percent: 0.0, speed: 0.0,
            remaining: 0.0, file_index: 0, file_total: 1, current_file: String::new(),
            current_out: Some("D:/out/film.mkv".into()), queue_names: vec![], elapsed_secs: 0,
            done_original_mb: 0.0, done_encoded_mb: 0.0,
        }
    }

    #[test]
    fn disk_alert_once_per_batch() {
        let low = || Some(DiskInfo { free: 1 << 30, total: 1 << 40, volume: "D:".into() });
        let mut w = DiskWatch::default();
        let t0 = Instant::now();
        assert!(w.update(&snap(true), t0, |_| low()), "1re mesure sous le seuil : alerte");
        assert!(!w.update(&snap(true), t0 + DISK_POLL, |_| low()), "déjà alerté pour ce lot");
        assert!(!w.update(&snap(false), t0 + DISK_POLL * 2, |_| low()), "pas d'alerte hors encodage");
        assert!(w.disk.is_none());
        assert!(w.update(&snap(true), t0 + DISK_POLL * 3, |_| low()), "nouveau lot : nouvelle alerte");
    }

    #[test]
    fn disk_is_read_every_30_seconds() {
        let mut w = DiskWatch::default();
        let t0 = Instant::now();
        let mut reads = 0;
        let mut read = |_: &crate::state::EncoderSnapshot| { reads += 1; None };
        w.update(&snap(true), t0, &mut read);
        w.update(&snap(true), t0 + std::time::Duration::from_secs(2), &mut read);
        w.update(&snap(true), t0 + DISK_POLL, &mut read);
        assert_eq!(reads, 2);
    }

    #[test]
    fn only_encoding_changes_are_public() {
        assert!(Action::Pause.is_public() && Action::Skip.is_public() && Action::Cancel.is_public());
        assert!(!Action::Status.is_public() && !Action::Queue.is_public() && !Action::Help.is_public());
        assert!(!Action::History.is_public() && !Action::Stats.is_public());
    }

    #[test]
    fn help_lists_every_slash_command() {
        let help = reply::help(SLASH_COMMANDS, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_SECS)
            .description
            .expect("aide sans description");
        for (name, _) in SLASH_COMMANDS {
            assert!(help.contains(&format!("`/{name}`")), "/{name} absent de l'aide");
        }
        assert!(!help.contains('!'), "l'aide mentionne encore une commande « ! »");
    }

    #[test]
    fn fatal_close_codes_follow_twilight() {
        assert!(fatal_close_message(4004).unwrap().contains("Token refusé"));
        assert!(fatal_close_message(4014).unwrap().contains("Intent"));
        assert!(fatal_close_message(4010).is_some(), "shard invalide : fatal");
        assert!(fatal_close_message(4011).is_some(), "sharding requis : fatal");
        // Récupérables : Twilight se reconnecte seul.
        for code in [1000, 1001, 1006, 4000, 4007, 4008, 4009] {
            assert!(fatal_close_message(code).is_none(), "{code} devrait être récupérable");
        }
    }

    #[test]
    fn only_401_is_a_definitive_auth_failure() {
        assert!(matches!(classify_auth_error(Some(401), "x".into()), SessionEnd::Fatal(_)));
        assert!(matches!(classify_auth_error(None, "dns".into()), SessionEnd::Unreachable(_)));
        assert!(matches!(classify_auth_error(Some(503), "x".into()), SessionEnd::Unreachable(_)));
        assert!(matches!(classify_auth_error(Some(429), "x".into()), SessionEnd::Unreachable(_)));
    }

    #[test]
    fn clean_token_strips_paste_noise() {
        assert_eq!(clean_token("  \"Bot abc.def\"\n"), "abc.def");
        assert_eq!(clean_token("'abc'"), "abc");
        assert_eq!(clean_token("Bot   abc "), "abc");
        assert_eq!(clean_token("abc"), "abc");
        assert_eq!(clean_token("   "), "");
    }

    #[test]
    fn rate_limit_blocks_then_forgets_idle_users() {
        let map: RateLimitMap = Mutex::new(HashMap::new());
        let t0 = Instant::now();
        assert!(check_rate_limit_at(&map, 1, t0));
        assert!(check_rate_limit_at(&map, 1, t0));
        assert!(!check_rate_limit_at(&map, 1, t0), "3e commande dans la fenêtre : refusée");
        assert!(check_rate_limit_at(&map, 2, t0), "limite par utilisateur");

        let later = t0 + std::time::Duration::from_secs(RATE_LIMIT_WINDOW_SECS + 1);
        assert!(check_rate_limit_at(&map, 3, later));
        let guard = map.lock().unwrap();
        assert_eq!(guard.len(), 1, "utilisateurs inactifs retirés : {:?}", guard.keys());
    }
}
