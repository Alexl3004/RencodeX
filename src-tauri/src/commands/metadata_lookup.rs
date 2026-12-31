//! Commandes de la détection distante (phase 2, lots 2 et 5b) : `lookup_kinds`, `refresh_kind`, `preview_tmdb_id`,
//! `search_tmdb`, `test_metadata_connection`.
//!
//! Aucune UI ni décision de profil ici : le TS reçoit des verdicts (`KindLookup`) par événements.
//! - `kind-lookup-result` : `KindLookupEvent` (un par clé/année résolue, avec les chemins concernés)
//! - `kind-lookup-done`   : `LookupSummary` (fin du lot)
//! L'annulation passe par `epoch` : le TS ignore les événements d'une époque révolue, et un lot
//! plus récent interrompt côté Rust les requêtes du précédent.

use crate::models::{DetectionConfig, RemoteKindResult, RemoteMediaType};
use crate::services::metadata::cache::{self, CacheRow, CacheStats};
use crate::services::metadata::engine::{exact_result_for, purge_at_startup, Engine, Health, KindLookupEvent, LookupQuery, LookupSummary, RunOpts};
use crate::services::metadata::matching::choice_rank;
use crate::services::metadata::tmdb::{TmdbClient, TmdbConfig, TmdbDetails, TmdbError};
use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

/// Budget global d'un lot avant bascule du reste en `unreachable`.
const BATCH_BUDGET: Duration = Duration::from_secs(60);
/// Délai pendant lequel une base injoignable n'est pas réinterrogée.
const UNREACHABLE_COOLDOWN: Duration = Duration::from_secs(60);

static LATEST_EPOCH: AtomicU64 = AtomicU64::new(0);
static HEALTH: once_cell::sync::Lazy<Arc<Health>> = once_cell::sync::Lazy::new(|| Arc::new(Health::new(UNREACHABLE_COOLDOWN)));

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct TestResult {
    pub ok: bool,
    /// Message lisible (jamais la clé).
    pub message: String,
}

fn detection_config() -> DetectionConfig {
    super::settings::load_config().detection.unwrap_or_default()
}

/// Retire les entrées expirées du cache. À appeler une fois la base initialisée (démarrage).
pub async fn purge_cache_on_startup() {
    purge_at_startup(crate::db::conn()).await;
}

/// Un lot normal doit-il être traité ? Détection active, OU option « utiliser le cache même désactivée » (lecture du
/// cache local seulement : le moteur n'a alors pas de client, donc aucune requête ne peut partir).
pub fn lookup_allowed(active: bool, use_cache_when_disabled: bool) -> bool {
    active || use_cache_when_disabled
}

#[tauri::command]
pub async fn lookup_kinds(app: AppHandle, queries: Vec<LookupQuery>, epoch: u64) -> Result<(), String> {
    LATEST_EPOCH.fetch_max(epoch, Ordering::SeqCst);
    if queries.is_empty() {
        let _ = app.emit("kind-lookup-done", LookupSummary { epoch, ..Default::default() });
        return Ok(());
    }
    let cfg = detection_config();
    if !lookup_allowed(cfg.is_active(), cfg.use_cache_when_disabled) {
        let _ = app.emit("kind-lookup-done", LookupSummary { epoch, files: queries.len(), ..Default::default() });
        return Ok(());
    }
    let client = if cfg.is_active() {
        Some(Arc::new(TmdbClient::new(&cfg.tmdb_api_key, TmdbConfig::default())?))
    } else {
        None
    };
    let engine = Engine::new(crate::db::conn().clone(), client, cfg.ttl_found_days, cfg.ttl_miss_days, HEALTH.clone());
    spawn_run(app, engine, queries, epoch);
    Ok(())
}

/// La demande peut-elle interroger TMDB ? Détection active, OU `force` (détection forcée sur des fichiers choisis, même
/// désactivée) avec une clé présente : sans clé, rien ne part jamais.
pub fn refresh_allowed(active: bool, has_key: bool, force: bool) -> bool {
    active || (force && has_key)
}

/// Contrôle de la demande « Actualiser les métadonnées » : erreur lisible (affichée telle quelle) sinon `Ok`.
/// Le Rust ne connaît pas la liste des fichiers : le TS envoie les recherches déjà préparées (titre, année, type).
pub fn validate_refresh_request(queries: &[LookupQuery], active: bool) -> Result<(), String> {
    if queries.is_empty() {
        return Err("Aucun fichier à actualiser.".into());
    }
    if queries.iter().all(|q| q.title.trim().is_empty()) {
        return Err("Impossible de déterminer le titre de l'œuvre pour ce fichier.".into());
    }
    if !active {
        return Err("La détection distante est désactivée ou sans clé API (Paramètres › Détection).".into());
    }
    Ok(())
}

/// « Actualiser les métadonnées » : relance la recherche de ces titres en ignorant le cache (voir
/// `Engine::with_refresh`). Même contrat d'événements que `lookup_kinds` (`kind-lookup-result`, `kind-lookup-done`),
/// retour immédiat. Une base marquée injoignable est réessayée tout de suite : l'utilisateur le demande explicitement.
#[tauri::command]
pub async fn refresh_kind(app: AppHandle, queries: Vec<LookupQuery>, epoch: u64, force: Option<bool>) -> Result<(), String> {
    let cfg = detection_config();
    let allowed = refresh_allowed(cfg.is_active(), !cfg.tmdb_api_key.trim().is_empty(), force.unwrap_or(false));
    validate_refresh_request(&queries, allowed)?;
    LATEST_EPOCH.fetch_max(epoch, Ordering::SeqCst);
    HEALTH.reset();
    let client = Some(Arc::new(TmdbClient::new(&cfg.tmdb_api_key, TmdbConfig::default())?));
    let engine = Engine::with_refresh(crate::db::conn().clone(), client, cfg.ttl_found_days, cfg.ttl_miss_days, HEALTH.clone());
    spawn_run(app, engine, queries, epoch);
    Ok(())
}

/// Contrôle de la demande « Identifier par ID TMDB » : erreur lisible (affichée telle quelle) sinon `Ok`.
/// Saisie manuelle d'un identifiant : fonctionne même détection automatique désactivée, mais exige une clé.
pub fn validate_identify_request(tmdb_id: u64, has_key: bool) -> Result<(), String> {
    if tmdb_id == 0 {
        return Err("Identifiant TMDB invalide.".into());
    }
    require_key(has_key)
}

fn require_key(has_key: bool) -> Result<(), String> {
    if !has_key {
        return Err("Il faut une clé API TMDB (Paramètres › Détection).".into());
    }
    Ok(())
}

/// Contrôle de la demande « Choisir l'œuvre » : mêmes règles que l'identification par ID, avec un titre.
pub fn validate_search_request(title: &str, has_key: bool) -> Result<(), String> {
    if title.trim().is_empty() {
        return Err("Saisissez un titre à chercher.".into());
    }
    require_key(has_key)
}

/// Message d'erreur lisible quand la fiche demandée n'existe pas.
pub fn not_found_message(mt: RemoteMediaType, tmdb_id: u64) -> String {
    let kind = match mt {
        RemoteMediaType::Tv => "série",
        RemoteMediaType::Movie => "film",
    };
    format!("Aucun(e) {kind} TMDB avec l'identifiant {tmdb_id}.")
}

/// Taille d'affiche demandée au CDN d'images TMDB (largeur en px) : assez nette pour une vignette, légère.
const POSTER_SIZE: &str = "w185";

/// Adresse de l'affiche à partir du chemin renvoyé par TMDB. Refuse tout chemin qui ne ressemble pas à
/// « /fichier.jpg » (caractères sûrs seulement, ni « .. » ni « // ») : l'adresse finale est toujours sur `image.tmdb.org`.
pub fn poster_url(path: &str) -> Option<String> {
    let ok = path.starts_with('/')
        && path.len() > 1
        && path.len() <= 128
        && !path.contains("..")
        && !path.contains("//")
        && path.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '.' | '_' | '-'));
    ok.then(|| format!("https://image.tmdb.org/t/p/{POSTER_SIZE}{path}"))
}

/// Aperçu d'une fiche TMDB (désignée par identifiant, ou trouvée par titre), montré à l'utilisateur AVANT de valider.
/// `remote` est le verdict « exact » prêt à être rangé sur les fichiers une fois l'aperçu confirmé.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct TmdbPreview {
    pub remote: RemoteKindResult,
    pub original_title: String,
    pub overview: String,
    pub poster_url: Option<String>,
    pub genres: Vec<String>,
    pub seasons: Option<u32>,
    pub episodes: Option<u32>,
}

impl From<TmdbDetails> for TmdbPreview {
    fn from(d: TmdbDetails) -> Self {
        Self {
            remote: exact_result_for(&d.candidate),
            original_title: d.candidate.original_title,
            overview: d.overview,
            poster_url: d.poster_path.as_deref().and_then(poster_url),
            genres: d.genres,
            seasons: d.seasons,
            episodes: d.episodes,
        }
    }
}

/// « Identifier par ID TMDB », étape 1 : lit la fiche `/tv/{id}` ou `/movie/{id}` et renvoie de quoi la reconnaître
/// (titre, année, résumé, affiche, saisons) avec le verdict à appliquer. Une seule requête, attendue ici (≤ 8 s) ;
/// aucun fichier n'est modifié et rien n'est écrit dans le cache : le TS range le verdict seulement après confirmation.
/// Erreur lisible si l'identifiant n'existe pas, la clé est refusée ou le réseau coupé.
#[tauri::command]
pub async fn preview_tmdb_id(tmdb_id: u64, media_type: RemoteMediaType) -> Result<TmdbPreview, String> {
    let cfg = detection_config();
    validate_identify_request(tmdb_id, !cfg.tmdb_api_key.trim().is_empty())?;
    let client = TmdbClient::new(&cfg.tmdb_api_key, TmdbConfig::default())?;
    match client.details(media_type, tmdb_id).await {
        Ok(d) => Ok(d.into()),
        Err(TmdbError::NotFound) => Err(not_found_message(media_type, tmdb_id)),
        Err(e) => Err(e.to_string()),
    }
}

/// « Choisir l'œuvre » : toutes les fiches que TMDB propose pour ce titre, la plus proche d'abord (voir `choice_rank`).
/// Une seule requête ; aucun fichier n'est modifié, rien n'est écrit dans le cache et la détection automatique n'est pas
/// concernée. Fonctionne même détection désactivée : la demande vient de l'utilisateur.
#[tauri::command]
pub async fn search_tmdb(title: String, year: Option<u16>, media_type: Option<RemoteMediaType>) -> Result<Vec<TmdbPreview>, String> {
    let cfg = detection_config();
    validate_search_request(&title, !cfg.tmdb_api_key.trim().is_empty())?;
    let client = TmdbClient::new(&cfg.tmdb_api_key, TmdbConfig::default())?;
    let mut found = client.search_details(media_type, title.trim()).await.map_err(|e| e.to_string())?;
    found.sort_by_key(|d| choice_rank(&title, year, &d.candidate));
    Ok(found.into_iter().map(TmdbPreview::from).collect())
}

/// Retour immédiat : le travail se poursuit en tâche de fond ; les résultats arrivent par événements.
fn spawn_run(app: AppHandle, engine: Arc<Engine>, queries: Vec<LookupQuery>, epoch: u64) {
    tauri::async_runtime::spawn(async move {
        let emit_app = app.clone();
        let summary = engine
            .run(
                queries,
                RunOpts { epoch, budget: BATCH_BUDGET },
                Arc::new(move || LATEST_EPOCH.load(Ordering::SeqCst) > epoch),
                Arc::new(move |ev: KindLookupEvent| {
                    let _ = emit_app.emit("kind-lookup-result", ev);
                }),
            )
            .await;
        let _ = app.emit("kind-lookup-done", summary);
        engine.flush().await; // écritures de cache et last_used_at : après le `done`
    });
}

/// Valide la clé TMDB (`/authentication`). `api_key` permet de tester une clé saisie mais pas
/// encore enregistrée ; absent → clé enregistrée. Ne retourne ni ne journalise jamais la clé.
#[tauri::command]
pub async fn test_metadata_connection(api_key: Option<String>) -> TestResult {
    let key = match api_key.map(|k| k.trim().to_string()).filter(|k| !k.is_empty()) {
        Some(k) => k,
        None => detection_config().tmdb_api_key,
    };
    if key.trim().is_empty() {
        return TestResult { ok: false, message: "Aucune clé API TMDB renseignée.".into() };
    }
    let client = match TmdbClient::new(&key, TmdbConfig::default()) {
        Ok(c) => c,
        Err(e) => return TestResult { ok: false, message: e },
    };
    match client.check_key().await {
        Ok(()) => {
            HEALTH.reset();
            TestResult { ok: true, message: "Connexion à TMDB réussie, clé valide.".into() }
        }
        Err(e) => TestResult { ok: false, message: e.to_string() },
    }
}

/// Statistiques du cache (entrées, taille approximative) pour Paramètres › Détection.
#[tauri::command]
pub async fn get_metadata_cache_stats() -> Result<CacheStats, String> {
    cache::stats(crate::db::conn()).await
}

/// Recherches gardées, de la plus récente à la plus ancienne (au plus `MAX_ROWS` lignes).
#[tauri::command]
pub async fn list_metadata_cache() -> Result<Vec<CacheRow>, String> {
    cache::list(crate::db::conn()).await
}

/// Supprime les recherches choisies : TMDB sera interrogé de nouveau pour ces titres. Renvoie le nombre de lignes supprimées.
#[tauri::command]
pub async fn delete_metadata_cache_entries(keys: Vec<String>) -> Result<u64, String> {
    cache::delete_keys(crate::db::conn(), &keys).await
}

/// Vide le cache des métadonnées. Renvoie le nombre d'entrées supprimées. Les fichiers déjà
/// détectés gardent leur verdict (stocké sur `AppFile`) ; seules les prochaines recherches repartent du réseau.
#[tauri::command]
pub async fn clear_metadata_cache() -> Result<u64, String> {
    cache::clear(crate::db::conn()).await
}
