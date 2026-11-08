//! Commandes OpenSubtitles (phase 1) : `test_opensubtitles_connection` (1a), `search_subtitles`,
//! `download_subtitle`, `get_opensubtitles_quota`, `clear_subtitle_search_cache` (1b), `compute_moviehash` (phase 3 UI).
//!
//! Événements de la recherche (le TS ignore ceux d'une époque révolue ; un lot plus récent interrompt le précédent) :
//! - `opensubtitles-search-result` : `SearchEvent` (un par requête distincte)
//! - `opensubtitles-search-done`   : `SearchSummary` (fin du lot)

use crate::models::OpenSubtitlesConfig;
use crate::services::subtitles::cache;
use crate::services::subtitles::opensubtitles::{compute_moviehash as hash_file, DownloadResult, OpenSubtitlesClient, OsConfig, OsError, SearchRequest, SearchResult, UserInfo};
use sea_orm::DatabaseConnection;
use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct OsUserSummary {
    pub quota_remaining: Option<u32>,
    pub level: Option<String>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct OsTestResult {
    pub ok: bool,
    /// Message lisible (jamais la clé, l'identifiant, le mot de passe ni le jeton).
    pub message: String,
    pub user: Option<OsUserSummary>,
}

/// Valeurs effectives du test : chaque argument non vide l'emporte sur la valeur enregistrée, champ par champ.
#[derive(Clone, PartialEq)]
pub struct TestInputs {
    pub api_key: String,
    pub username: String,
    pub password: String,
}

// Pas de `derive(Debug)` : trois secrets.
impl std::fmt::Debug for TestInputs {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("TestInputs").finish_non_exhaustive()
    }
}

pub fn resolve_inputs(
    api_key: Option<String>,
    username: Option<String>,
    password: Option<String>,
    stored: &OpenSubtitlesConfig,
) -> TestInputs {
    let pick = |arg: Option<String>, fallback: &Option<String>, trim: bool| -> String {
        let arg = arg.map(|v| if trim { v.trim().to_string() } else { v }).filter(|v| !v.is_empty());
        arg.or_else(|| fallback.clone()).unwrap_or_default()
    };
    TestInputs {
        api_key: pick(api_key, &stored.api_key, true),
        username: pick(username, &stored.username, true),
        password: pick(password, &stored.password, false),
    }
}

fn failure(message: &str) -> OsTestResult {
    OsTestResult { ok: false, message: message.to_string(), user: None }
}

/// Message lisible pour une erreur : jamais le texte brut de l'erreur réseau (il pourrait contenir un détail sensible).
fn message_for(e: &OsError) -> String {
    match e {
        OsError::Forbidden => "Clé invalide ou non autorisée (403).".into(),
        OsError::InvalidCredentials | OsError::Unauthorized => "Identifiants invalides.".into(),
        OsError::RateLimited { retry_after: Some(s) } => format!("Trop de requêtes, réessayez dans {s} s."),
        OsError::RateLimited { retry_after: None } => "Trop de requêtes, réessayez plus tard.".into(),
        OsError::Timeout | OsError::Network(_) => "Injoignable : OpenSubtitles n'a pas répondu.".into(),
        OsError::Malformed(_) => "Réponse illisible.".into(),
        OsError::Server(c) => format!("Erreur serveur OpenSubtitles ({c})."),
        OsError::NotFound => "Service OpenSubtitles introuvable (404).".into(),
        OsError::QuotaExceeded { .. } => "Quota de téléchargements épuisé.".into(),
    }
}

fn summary(u: &UserInfo) -> OsUserSummary {
    OsUserSummary { quota_remaining: u.remaining_downloads, level: u.level.clone() }
}

/// Cœur testable : login, puis lecture du quota (`/infos/user`), avec repli sur les infos du login.
pub async fn run_connection_test(cfg: OsConfig, inputs: &TestInputs) -> OsTestResult {
    if inputs.api_key.trim().is_empty() {
        return failure("Aucune clé API OpenSubtitles renseignée.");
    }
    if inputs.username.trim().is_empty() || inputs.password.is_empty() {
        return failure("Identifiant et mot de passe requis pour tester la connexion.");
    }
    let client = match OpenSubtitlesClient::new(&inputs.api_key, &inputs.username, &inputs.password, cfg) {
        Ok(c) => c,
        Err(_) => return failure("Client réseau indisponible."),
    };
    let login_user = match client.login().await {
        Ok(u) => u,
        Err(e) => return failure(&message_for(&e)),
    };
    let user = client.user_info().await.unwrap_or(login_user);
    OsTestResult { ok: true, message: "Connexion à OpenSubtitles réussie.".into(), user: Some(summary(&user)) }
}

/// Teste la clé API et le compte. Les arguments permettent de tester une saisie non enregistrée ;
/// absents, ce sont les valeurs enregistrées qui servent.
#[tauri::command]
pub async fn test_opensubtitles_connection(
    api_key: Option<String>,
    username: Option<String>,
    password: Option<String>,
) -> OsTestResult {
    let stored = super::settings::load_config().opensubtitles.unwrap_or_default();
    let inputs = resolve_inputs(api_key, username, password, &stored);
    run_connection_test(OsConfig::default(), &inputs).await
}

// ── Recherche, téléchargement, quota (1b) ───────────────────────────────────

static LATEST_EPOCH: AtomicU64 = AtomicU64::new(0);
/// Un téléchargement à la fois (chaque `/download` consomme du quota ; le second voit alors le cache disque).
static DOWNLOAD_GATE: once_cell::sync::Lazy<tokio::sync::Mutex<()>> = once_cell::sync::Lazy::new(|| tokio::sync::Mutex::new(()));

fn now_secs() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

/// Client prêt à servir, d'après la configuration enregistrée. Erreur lisible si elle est incomplète.
fn client_from_config() -> Result<OpenSubtitlesClient, String> {
    let stored = super::settings::load_config().opensubtitles.unwrap_or_default();
    let i = resolve_inputs(None, None, None, &stored);
    if i.api_key.is_empty() || i.username.is_empty() || i.password.is_empty() {
        return Err("OpenSubtitles n'est pas configuré (clé API, identifiant et mot de passe requis).".into());
    }
    OpenSubtitlesClient::new(&i.api_key, &i.username, &i.password, OsConfig::default()).map_err(|_| "Client réseau indisponible.".to_string())
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct SearchEvent {
    pub epoch: u64,
    pub key: String,
    pub request: SearchRequest,
    /// `found`, `not_found` ou `error`.
    pub status: String,
    pub results: Vec<SearchResult>,
    pub from_cache: bool,
    /// Message lisible, uniquement si `status == "error"`.
    pub error: Option<String>,
}

#[derive(Serialize, Debug, Clone, Default, PartialEq)]
pub struct SearchSummary {
    pub epoch: u64,
    pub requests: usize,
    pub found: usize,
    pub not_found: usize,
    pub errors: usize,
    /// Requêtes non traitées (lot interrompu : époque révolue ou erreur bloquante).
    pub skipped: usize,
}

/// Erreur qui rendrait toutes les requêtes suivantes inutiles (quota, limite, clé ou compte refusés).
fn is_blocking(e: &OsError) -> bool {
    matches!(e, OsError::QuotaExceeded { .. } | OsError::RateLimited { .. } | OsError::Forbidden | OsError::Unauthorized | OsError::InvalidCredentials)
}

/// Message lisible d'une erreur de recherche/téléchargement (jamais de détail réseau brut).
fn user_message(e: &OsError) -> String {
    match e {
        OsError::Timeout | OsError::Network(_) => "OpenSubtitles est injoignable.".into(),
        OsError::Malformed(_) => "Réponse OpenSubtitles illisible.".into(),
        other => other.to_string(),
    }
}

/// Cœur testable de `search_subtitles` : dédoublonne par clé, lit le cache, interroge, écrit le cache (succès seulement).
pub async fn run_search_batch(
    db: &DatabaseConnection,
    client: &OpenSubtitlesClient,
    requests: Vec<SearchRequest>,
    epoch: u64,
    cancelled: Arc<dyn Fn() -> bool + Send + Sync>,
    emit: Arc<dyn Fn(SearchEvent) + Send + Sync>,
) -> SearchSummary {
    let mut seen = std::collections::HashSet::new();
    let unique: Vec<(String, SearchRequest)> = requests.into_iter().map(|r| (cache::request_key(&r), r)).filter(|(k, _)| seen.insert(k.clone())).collect();
    let mut sum = SearchSummary { epoch, requests: unique.len(), ..Default::default() };
    let mut blocked: Option<String> = None;
    let mut done = 0usize;
    for (key, request) in unique {
        if cancelled() {
            break;
        }
        done += 1;
        let ev = |status: &str, results: Vec<SearchResult>, from_cache: bool, error: Option<String>| SearchEvent {
            epoch,
            key: key.clone(),
            request: request.clone(),
            status: status.into(),
            results,
            from_cache,
            error,
        };
        if let Some(msg) = &blocked {
            sum.errors += 1;
            emit(ev("error", vec![], false, Some(msg.clone())));
            continue;
        }
        if let Ok(Some(hit)) = cache::get(db, &key, now_secs()).await {
            if hit.found { sum.found += 1 } else { sum.not_found += 1 }
            emit(ev(if hit.found { "found" } else { "not_found" }, hit.results, true, None));
            continue;
        }
        match client.search_subtitles(request.clone()).await {
            Ok(results) => {
                let _ = cache::put(db, &key, &request, &results, now_secs()).await;
                if results.is_empty() { sum.not_found += 1 } else { sum.found += 1 }
                emit(ev(if results.is_empty() { "not_found" } else { "found" }, results, false, None));
            }
            Err(e) => {
                sum.errors += 1;
                let msg = user_message(&e);
                if is_blocking(&e) {
                    blocked = Some(msg.clone());
                }
                emit(ev("error", vec![], false, Some(msg)));
            }
        }
    }
    sum.skipped = sum.requests - done;
    sum
}

/// Lance la recherche en tâche de fond (retour immédiat) ; résultats par événements.
#[tauri::command]
pub async fn search_subtitles(app: AppHandle, requests: Vec<SearchRequest>, epoch: u64) -> Result<(), String> {
    LATEST_EPOCH.fetch_max(epoch, Ordering::SeqCst);
    if requests.is_empty() {
        let _ = app.emit("opensubtitles-search-done", SearchSummary { epoch, ..Default::default() });
        return Ok(());
    }
    let client = client_from_config()?;
    tauri::async_runtime::spawn(async move {
        let emit_app = app.clone();
        let summary = run_search_batch(
            crate::db::conn(),
            &client,
            requests,
            epoch,
            Arc::new(move || LATEST_EPOCH.load(Ordering::SeqCst) > epoch),
            Arc::new(move |ev| {
                let _ = emit_app.emit("opensubtitles-search-result", ev);
            }),
        )
        .await;
        let _ = app.emit("opensubtitles-search-done", summary);
    });
    Ok(())
}

/// Télécharge un sous-titre (bloquant, un à la fois). `file_id` = identifiant de `files[]`, pas `subtitle_id`.
#[tauri::command]
pub async fn download_subtitle(file_id: u64) -> Result<DownloadResult, String> {
    let _gate = DOWNLOAD_GATE.lock().await;
    let client = client_from_config()?;
    client.download_subtitle(file_id).await.map_err(|e| user_message(&e))
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct OsQuota {
    pub remaining: Option<u32>,
    /// `/infos/user` ne donne pas l'instant de remise à zéro (⚠ non vérifié) : renseigné seulement par un 406.
    pub reset_at: Option<String>,
}

#[tauri::command]
pub async fn get_opensubtitles_quota() -> Result<OsQuota, String> {
    let client = client_from_config()?;
    let u = client.user_info().await.map_err(|e| user_message(&e))?;
    Ok(OsQuota { remaining: u.remaining_downloads, reset_at: None })
}

/// Vide le cache des recherches (pas les `.srt` déjà téléchargés). Renvoie le nombre d'entrées supprimées.
#[tauri::command]
pub async fn clear_subtitle_search_cache() -> Result<u64, String> {
    cache::clear(crate::db::conn()).await
}

/// Retire du cache les recherches expirées depuis plus de 7 jours (démarrage, jamais bloquant).
pub async fn purge_subtitle_cache_on_startup() {
    if let Err(e) = cache::purge_expired(crate::db::conn(), now_secs()).await {
        log::warn!("[subtitles] purge du cache de recherche impossible : {e}");
    }
}

/// Cœur testable de `compute_moviehash` : hash du fichier, message lisible en cas d'échec.
pub fn hash_path(path: &str) -> Result<String, String> {
    hash_file(std::path::Path::new(path)).map_err(|e| e.to_string())
}

/// `moviehash` OpenSubtitles d'un fichier vidéo (lit 2 × 64 Ko, jamais le fichier entier).
/// Hors du fil principal : un disque réseau lent ne gèle pas l'interface.
#[tauri::command]
pub async fn compute_moviehash(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || hash_path(&path)).await.map_err(|e| e.to_string())?
}
