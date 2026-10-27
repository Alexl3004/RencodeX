//! Orchestration d'un lot de recherches : dédoublonnage, cache puis réseau, repli, budget.
//!
//! Garanties :
//! - un titre normalisé (+ type) n'est interrogé qu'UNE fois par lot, quel que soit le nombre de fichiers ;
//! - le réseau n'est jamais sur le chemin d'écriture du cache (écritures en tâches de fond) ;
//! - une erreur réseau n'est jamais écrite en base : elle mémorise un état `unreachable` en mémoire
//!   (`Health`, avec délai de grâce) pour ne pas relancer en boucle ;
//! - une entrée expirée est servie en dernier recours (`stale: true`) quand le réseau est coupé ;
//! - au-delà du budget du lot, le reste bascule en `unreachable` ;
//! - détection désactivée (pas de client) : le cache local reste lu (aucun réseau) ; un titre sans entrée donne `Disabled` ;
//! - si rien ne correspond, les titres alternatifs des premiers résultats sont demandés (meilleur effort,
//!   jamais fatal) puis mis en cache avec les candidats.

use super::cache::{self, CacheRead, TouchBuffer, MAX_CANDIDATES};
use super::matching::{match_candidates, name_equals, year_ok, MatchOutcome};
use super::normalize::{cache_key, media_type_str, normalize_title};
use super::tmdb::{Candidate, TmdbClient, TmdbError, PROVIDER};
use crate::models::{KindLookup, LookupState, RemoteConfidence, RemoteKindResult, RemoteMediaType};
use sea_orm::DatabaseConnection;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::task::{JoinHandle, JoinSet};
use tokio::time::Instant;

/// Une recherche demandée par le TS : le titre est BRUT (la normalisation est faite ici).
#[derive(Deserialize, Clone, Debug)]
pub struct LookupQuery {
    pub path: String,
    pub title: String,
    pub year: Option<u16>,
    pub media_type: Option<RemoteMediaType>,
}

/// Événement `kind-lookup-result` : un par (clé, année) résolue, avec les fichiers concernés.
/// `key` est la clé de cache « simple » (sans année) ; `year` distingue les sous-groupes.
#[derive(Serialize, Clone, Debug)]
pub struct KindLookupEvent {
    pub epoch: u64,
    pub key: String,
    pub year: Option<u16>,
    pub paths: Vec<String>,
    pub lookup: KindLookup,
}

/// Événement `kind-lookup-done` : fin du lot.
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct LookupSummary {
    pub epoch: u64,
    pub files: usize,
    pub groups: usize,
    pub resolved: usize,
    pub unreachable: usize,
    pub from_cache: usize,
    pub cancelled: bool,
}

pub struct RunOpts {
    pub epoch: u64,
    /// Budget global du lot ; au-delà, le reste passe en `unreachable`.
    pub budget: Duration,
}

/// Mémoire de joignabilité : après une erreur fatale, plus aucune requête pendant `cooldown`.
pub struct Health {
    until: Mutex<Option<Instant>>,
    cooldown: Duration,
}

impl Health {
    pub fn new(cooldown: Duration) -> Self {
        Self { until: Mutex::new(None), cooldown }
    }
    pub fn mark_down(&self) {
        if let Ok(mut g) = self.until.lock() {
            *g = Some(Instant::now() + self.cooldown);
        }
    }
    pub fn reset(&self) {
        if let Ok(mut g) = self.until.lock() {
            *g = None;
        }
    }
    pub fn is_down(&self) -> bool {
        self.until.lock().map(|g| g.is_some_and(|t| Instant::now() < t)).unwrap_or(false)
    }
}

pub struct Engine {
    db: DatabaseConnection,
    /// `None` : détection désactivée (opt-in non activé ou clé absente).
    client: Option<Arc<TmdbClient>>,
    ttl_found_days: u32,
    ttl_miss_days: u32,
    health: Arc<Health>,
    touches: TouchBuffer,
    writes: Mutex<Vec<JoinHandle<()>>>,
    requests: AtomicUsize,
    /// « Actualiser » : le cache n'est pas lu en premier (le réseau décide), il ne sert que de repli.
    refresh: bool,
}

type Cancelled = Arc<dyn Fn() -> bool + Send + Sync>;
type Emit = Arc<dyn Fn(KindLookupEvent) + Send + Sync>;

struct RunCtx {
    epoch: u64,
    deadline: Instant,
    cancelled: Cancelled,
    emit: Emit,
}

struct Group {
    key: String,
    mt: Option<RemoteMediaType>,
    norm: String,
    raw_title: String,
    /// (année, chemins) par année distincte.
    subs: Vec<(Option<u16>, Vec<String>)>,
}

struct Loaded {
    candidates: Vec<Candidate>,
    homonyms: u32,
    from_cache: bool,
    stale: bool,
    fetched_at: i64,
    /// Réponse brute si elle vient d'être téléchargée (sert aux sous-groupes par année).
    raw: Option<Vec<Candidate>>,
}

/// Search results (in TMDB order) whose alternative titles are fetched when nothing matched.
const ALIAS_LOOKUPS: usize = 3;
/// Alternative titles kept per candidate (cache size).
const MAX_ALIASES: usize = 40;

pub fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn iso(secs: i64) -> Option<String> {
    chrono::DateTime::<chrono::Utc>::from_timestamp(secs, 0).map(|d| d.format("%Y-%m-%dT%H:%M:%SZ").to_string())
}

/// Candidats à conserver en cache : homonymes d'abord (ordre TMDB conservé), puis le reste.
fn compact(raw: &[Candidate], norm: &str) -> (Vec<Candidate>, u32) {
    let homonyms = raw.iter().filter(|c| name_equals(norm, c)).count() as u32;
    let mut v = raw.to_vec();
    v.sort_by_key(|c| !name_equals(norm, c)); // tri stable
    v.truncate(MAX_CANDIDATES);
    (v, homonyms)
}

fn build_result(outcome: &MatchOutcome, from_cache: bool, stale: bool, fetched_at: i64) -> RemoteKindResult {
    let fetched = iso(fetched_at);
    match &outcome.best {
        Some(b) => RemoteKindResult {
            provider: PROVIDER.to_string(),
            provider_id: Some(b.id),
            media_type: Some(b.mt),
            title: if b.title.trim().is_empty() { b.original_title.clone() } else { b.title.clone() },
            year: b.year,
            is_animation: b.is_animation(),
            original_language: b.lang.clone(),
            origin_country: b.countries.clone(),
            confidence: outcome.confidence,
            from_cache,
            fetched_at: fetched,
            stale,
        },
        None => RemoteKindResult {
            provider: PROVIDER.to_string(),
            provider_id: None,
            media_type: None,
            title: String::new(),
            year: None,
            is_animation: false,
            original_language: None,
            origin_country: Vec::new(),
            confidence: RemoteConfidence::NoMatch,
            from_cache,
            fetched_at: fetched,
            stale,
        },
    }
}

/// Verdict « exact » pour une œuvre désignée par son identifiant TMDB (saisie manuelle) : aucune ambiguïté possible,
/// ni cache ni repli (`from_cache` et `stale` faux).
pub fn exact_result_for(c: &Candidate) -> RemoteKindResult {
    build_result(
        &MatchOutcome { best: Some(c.clone()), confidence: RemoteConfidence::Exact, reason: "identifiant TMDB saisi".into() },
        false,
        false,
        now_secs(),
    )
}

fn group_queries(queries: Vec<LookupQuery>) -> Vec<Group> {
    let mut index: HashMap<String, usize> = HashMap::new();
    let mut groups: Vec<Group> = Vec::new();
    for q in queries {
        let norm = normalize_title(&q.title);
        let key = cache_key(PROVIDER, q.media_type, &norm, None);
        let gi = *index.entry(key.clone()).or_insert_with(|| {
            groups.push(Group { key, mt: q.media_type, norm: norm.clone(), raw_title: q.title.clone(), subs: Vec::new() });
            groups.len() - 1
        });
        let g = &mut groups[gi];
        match g.subs.iter_mut().find(|(y, _)| *y == q.year) {
            Some((_, paths)) => paths.push(q.path),
            None => g.subs.push((q.year, vec![q.path])),
        }
    }
    groups
}

impl Engine {
    pub fn new(
        db: DatabaseConnection,
        client: Option<Arc<TmdbClient>>,
        ttl_found_days: u32,
        ttl_miss_days: u32,
        health: Arc<Health>,
    ) -> Arc<Self> {
        Self::build(db, client, ttl_found_days, ttl_miss_days, health, false)
    }

    /// Moteur « Actualiser » : pour chaque titre, une entrée de cache même fraîche est ignorée tant que le
    /// réseau répond. Si la recherche réussit, la ligne du titre est réécrite et ses lignes « année » sont
    /// supprimées ; si le réseau est coupé, l'ancienne entrée (marquée `stale`) est servie et RIEN n'est effacé.
    pub fn with_refresh(
        db: DatabaseConnection,
        client: Option<Arc<TmdbClient>>,
        ttl_found_days: u32,
        ttl_miss_days: u32,
        health: Arc<Health>,
    ) -> Arc<Self> {
        Self::build(db, client, ttl_found_days, ttl_miss_days, health, true)
    }

    fn build(
        db: DatabaseConnection,
        client: Option<Arc<TmdbClient>>,
        ttl_found_days: u32,
        ttl_miss_days: u32,
        health: Arc<Health>,
        refresh: bool,
    ) -> Arc<Self> {
        Arc::new(Self {
            db,
            client,
            ttl_found_days,
            ttl_miss_days,
            health,
            touches: TouchBuffer::default(),
            writes: Mutex::new(Vec::new()),
            requests: AtomicUsize::new(0),
            refresh,
        })
    }

    /// Nombre de requêtes de recherche logiques parties vers le réseau (retries exclus).
    /// Lu par les tests (« N titres → N requêtes »), pas par le binaire.
    #[allow(dead_code)]
    pub fn network_requests(&self) -> usize {
        self.requests.load(Ordering::SeqCst)
    }

    /// Attend les écritures de cache en arrière-plan puis vide `last_used_at` (appelé APRÈS `done`).
    pub async fn flush(&self) {
        let handles: Vec<JoinHandle<()>> = self.writes.lock().map(|mut w| w.drain(..).collect()).unwrap_or_default();
        for h in handles {
            let _ = h.await;
        }
        if let Err(e) = self.touches.flush(&self.db, now_secs()).await {
            log::warn!("[metadata] last_used_at non mis à jour : {e}");
        }
    }

    fn network_usable(&self, ctx: &RunCtx) -> bool {
        self.client.is_some() && !self.health.is_down() && Instant::now() < ctx.deadline && !(ctx.cancelled)()
    }

    async fn fetch(&self, ctx: &RunCtx, mt: Option<RemoteMediaType>, title: &str) -> Result<Vec<Candidate>, TmdbError> {
        let client = self.client.as_ref().ok_or_else(|| TmdbError::Network("désactivé".into()))?;
        self.requests.fetch_add(1, Ordering::SeqCst);
        let res = match tokio::time::timeout_at(ctx.deadline, client.search(mt, title)).await {
            Ok(r) => r,
            Err(_) => Err(TmdbError::Timeout),
        };
        if let Err(e) = &res {
            if e.is_fatal_for_batch() {
                self.health.mark_down();
            }
        }
        res
    }

    /// Nothing matched on the translated / original titles: TMDB may still have returned the work
    /// because of one of its alternative titles (e.g. English release name vs. « Reborn Goblin »).
    /// Fetch those titles for the first results so the matching can see them. Best effort: a failure
    /// here never marks the base unreachable and never fails the lookup.
    async fn enrich_aliases(&self, ctx: &RunCtx, g: &Group, raw: &mut [Candidate]) {
        if raw.is_empty() || match_candidates(&g.raw_title, None, raw).confidence != RemoteConfidence::NoMatch {
            return;
        }
        let Some(client) = self.client.as_ref() else { return };
        for c in raw.iter_mut().take(ALIAS_LOOKUPS) {
            if !self.network_usable(ctx) {
                break;
            }
            match tokio::time::timeout_at(ctx.deadline, client.alternative_titles(c.mt, c.id)).await {
                Ok(Ok(mut aliases)) => {
                    aliases.truncate(MAX_ALIASES);
                    c.aliases = aliases;
                }
                Ok(Err(e)) => log::warn!("[metadata] titres alternatifs indisponibles : {e}"),
                Err(_) => break,
            }
        }
    }

    fn spawn_write(&self, key: String, mt: Option<RemoteMediaType>, title: String, cands: Vec<Candidate>, homonyms: u32) {
        let db = self.db.clone();
        let (tf, tm) = (self.ttl_found_days, self.ttl_miss_days);
        let h = tokio::spawn(async move {
            let r = cache::put(&db, &key, PROVIDER, media_type_str(mt), &title, &cands, homonyms, tf, tm, now_secs()).await;
            if let Err(e) = r {
                log::warn!("[metadata] écriture du cache impossible : {e}");
            }
        });
        if let Ok(mut w) = self.writes.lock() {
            w.push(h);
        }
    }

    /// Entrée « simple » du groupe : cache frais, sinon réseau, sinon entrée périmée, sinon rien.
    async fn load_plain(&self, ctx: &RunCtx, g: &Group) -> Option<Loaded> {
        let read = cache::get(&self.db, &g.key, now_secs()).await.unwrap_or(CacheRead::Miss);
        let from_entry = |e: cache::CacheEntry, stale: bool| Loaded {
            candidates: e.candidates,
            homonyms: e.homonyms,
            from_cache: true,
            stale,
            fetched_at: e.fetched_at,
            raw: None,
        };
        let mut stale_entry = None;
        match read {
            CacheRead::Fresh(e) if !self.refresh => {
                self.touches.add(&g.key);
                return Some(from_entry(e, false));
            }
            // Actualiser : une entrée fraîche ne sert que de repli si le réseau ne répond pas.
            CacheRead::Fresh(e) | CacheRead::Stale(e) => stale_entry = Some(e),
            CacheRead::Miss => {}
        }
        if self.network_usable(ctx) {
            match self.fetch(ctx, g.mt, &g.raw_title).await {
                Ok(mut raw) => {
                    self.enrich_aliases(ctx, g, &mut raw).await;
                    let (kept, homonyms) = compact(&raw, &g.norm);
                    if self.refresh {
                        // Lignes « année » d'une ancienne recherche : périmées avec la nouvelle réponse.
                        if let Err(e) = cache::delete_year_keys(&self.db, &g.key).await {
                            log::warn!("[metadata] lignes « année » non supprimées : {e}");
                        }
                    }
                    self.spawn_write(g.key.clone(), g.mt, g.norm.clone(), kept.clone(), homonyms);
                    return Some(Loaded { candidates: kept, homonyms, from_cache: false, stale: false, fetched_at: now_secs(), raw: Some(raw) });
                }
                Err(e) => log::warn!("[metadata] recherche échouée : {e}"),
            }
        }
        stale_entry.map(|e| {
            self.touches.add(&g.key);
            from_entry(e, true)
        })
    }

    /// Candidats pour une année précise quand le titre a trop d'homonymes pour tenir dans la ligne
    /// « simple » (> `MAX_CANDIDATES`). `None` = injoignable.
    async fn load_year(
        &self,
        ctx: &RunCtx,
        g: &Group,
        raw_memo: &mut Option<Vec<Candidate>>,
        year: u16,
    ) -> Option<Loaded> {
        let key = cache_key(PROVIDER, g.mt, &g.norm, Some(year));
        let read = cache::get(&self.db, &key, now_secs()).await.unwrap_or(CacheRead::Miss);
        let mut stale_entry = None;
        match read {
            CacheRead::Fresh(e) => {
                self.touches.add(&key);
                return Some(Loaded { candidates: e.candidates, homonyms: 0, from_cache: true, stale: false, fetched_at: e.fetched_at, raw: None });
            }
            CacheRead::Stale(e) => stale_entry = Some(e),
            CacheRead::Miss => {}
        }
        if raw_memo.is_none() && self.network_usable(ctx) {
            match self.fetch(ctx, g.mt, &g.raw_title).await {
                Ok(raw) => *raw_memo = Some(raw),
                Err(e) => log::warn!("[metadata] recherche (année) échouée : {e}"),
            }
        }
        if let Some(raw) = raw_memo.as_ref() {
            let mut v: Vec<Candidate> = raw.iter().filter(|c| name_equals(&g.norm, c) && year_ok(year, c)).cloned().collect();
            v.truncate(MAX_CANDIDATES);
            self.spawn_write(key, g.mt, g.norm.clone(), v.clone(), 0);
            return Some(Loaded { candidates: v, homonyms: 0, from_cache: false, stale: false, fetched_at: now_secs(), raw: None });
        }
        stale_entry.map(|e| {
            self.touches.add(&key);
            Loaded { candidates: e.candidates, homonyms: 0, from_cache: true, stale: true, fetched_at: e.fetched_at, raw: None }
        })
    }

    async fn resolve_group(self: Arc<Self>, ctx: Arc<RunCtx>, g: Group) -> (usize, usize, usize) {
        // (résolus, injoignables, depuis le cache) en nombre de sous-groupes.
        let (mut ok, mut down, mut cached) = (0, 0, 0);
        let emit = |year: Option<u16>, paths: Vec<String>, lookup: KindLookup| {
            (ctx.emit)(KindLookupEvent { epoch: ctx.epoch, key: g.key.clone(), year, paths, lookup });
        };
        if g.norm.is_empty() {
            for (year, paths) in g.subs.iter().cloned() {
                let r = build_result(&MatchOutcome { confidence: RemoteConfidence::NoMatch, best: None, reason: "titre vide".into() }, false, false, now_secs());
                emit(year, paths, KindLookup { state: LookupState::Resolved, remote: Some(r) });
                ok += 1;
            }
            return (ok, down, cached);
        }
        let plain = self.load_plain(&ctx, &g).await;
        let mut raw_memo: Option<Vec<Candidate>> = plain.as_ref().and_then(|p| p.raw.clone());
        for (year, paths) in g.subs.iter().cloned() {
            if (ctx.cancelled)() {
                return (ok, down, cached);
            }
            let source: Option<Loaded> = match (&plain, year) {
                (Some(p), Some(y)) if p.homonyms as usize > MAX_CANDIDATES => self.load_year(&ctx, &g, &mut raw_memo, y).await,
                (Some(p), _) => Some(Loaded {
                    candidates: p.candidates.clone(),
                    homonyms: p.homonyms,
                    from_cache: p.from_cache,
                    stale: p.stale,
                    fetched_at: p.fetched_at,
                    raw: None,
                }),
                (None, _) => None,
            };
            match source {
                Some(s) => {
                    let outcome = match_candidates(&g.raw_title, year, &s.candidates);
                    log::debug!("[metadata] {} → {:?} ({})", g.norm, outcome.confidence, outcome.reason);
                    let r = build_result(&outcome, s.from_cache, s.stale, s.fetched_at);
                    if s.from_cache {
                        cached += 1;
                    }
                    ok += 1;
                    emit(year, paths, KindLookup { state: LookupState::Resolved, remote: Some(r) });
                }
                None if self.client.is_none() => {
                    // Détection désactivée et rien en cache pour ce titre : pas de verdict, pas d'erreur.
                    emit(year, paths, KindLookup { state: LookupState::Disabled, remote: None });
                }
                None => {
                    down += 1;
                    emit(year, paths, KindLookup { state: LookupState::Unreachable, remote: None });
                }
            }
        }
        (ok, down, cached)
    }

    /// Exécute un lot. Retourne quand tous les groupes sont résolus (ou annulés / hors budget).
    /// `emit` est appelé pour chaque groupe, au fil de l'eau.
    pub async fn run(self: &Arc<Self>, queries: Vec<LookupQuery>, opts: RunOpts, cancelled: Cancelled, emit: Emit) -> LookupSummary {
        let files = queries.len();
        let groups = group_queries(queries);
        let mut summary = LookupSummary { epoch: opts.epoch, files, groups: groups.len(), ..Default::default() };

        // « Actualiser » sans client : rien à faire (le réseau est le but). Un lot normal, lui, lit le cache même
        // détection désactivée : une série déjà identifiée est reconnue sans aucune requête.
        if self.client.is_none() && self.refresh {
            for g in groups {
                for (year, paths) in g.subs {
                    emit(KindLookupEvent {
                        epoch: opts.epoch,
                        key: g.key.clone(),
                        year,
                        paths,
                        lookup: KindLookup { state: LookupState::Disabled, remote: None },
                    });
                }
            }
            return summary;
        }

        let ctx = Arc::new(RunCtx { epoch: opts.epoch, deadline: Instant::now() + opts.budget, cancelled: cancelled.clone(), emit });
        let mut set = JoinSet::new();
        for g in groups {
            set.spawn(self.clone().resolve_group(ctx.clone(), g));
        }
        while let Some(joined) = set.join_next().await {
            if let Ok((ok, down, cached)) = joined {
                summary.resolved += ok;
                summary.unreachable += down;
                summary.from_cache += cached;
            }
        }
        summary.cancelled = cancelled();
        summary
    }
}

/// À appeler au démarrage : retire les entrées expirées.
pub async fn purge_at_startup(db: &DatabaseConnection) {
    match cache::purge_expired(db, now_secs()).await {
        Ok(n) if n > 0 => log::info!("[metadata] {n} entrée(s) de cache expirée(s) retirée(s)"),
        Ok(_) => {}
        Err(e) => log::warn!("[metadata] purge du cache impossible : {e}"),
    }
}
