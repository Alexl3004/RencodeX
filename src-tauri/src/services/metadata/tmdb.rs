//! Client TMDB : `/search/multi`, `/search/movie`, `/search/tv`, `/movie/{id}`, `/tv/{id}`, `/authentication`.
//!
//! ⚠ Champs lus (recoupés dans des clients tiers, pas dans la doc officielle) :
//!   film : `title`, `original_title`, `release_date`, `genre_ids`, `original_language`, `popularity`
//!   série: `name`, `original_name`, `first_air_date`, `genre_ids`, `original_language`,
//!          `origin_country`, `popularity`
//!   multi: ajoute `media_type` (`movie` | `tv` | `person`).
//! `origin_country` n'est PAS attendu sur les films (vide → `[]`) ; tout champ absent est toléré.
//!
//! La clé API passe en paramètre d'URL (exigence TMDB v3) : elle ne doit jamais apparaître dans un
//! message d'erreur ni un journal. Les erreurs reqwest sont donc toujours passées par `without_url`.

use crate::models::RemoteMediaType;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{Mutex, Semaphore};
use tokio::time::Instant;

pub const PROVIDER: &str = "tmdb";
pub const DEFAULT_BASE_URL: &str = "https://api.themoviedb.org/3";
/// Identifiant du genre « Animation » (identique pour les films et les séries).
pub const GENRE_ANIMATION: u32 = 16;

/// Candidat compact, tel que stocké dans le cache (clés courtes : 5 à 8 par ligne).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Candidate {
    pub id: u64,
    pub mt: RemoteMediaType,
    pub title: String,
    pub original_title: String,
    pub year: Option<u16>,
    pub genres: Vec<u32>,
    pub lang: Option<String>,
    pub countries: Vec<String>,
    pub popularity: f32,
    /// Alternative titles (TMDB `/alternative_titles`), fetched only when the translated and the
    /// original titles do not match. Absent in rows cached before schema 2.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub aliases: Vec<String>,
}

impl Candidate {
    pub fn is_animation(&self) -> bool {
        self.genres.contains(&GENRE_ANIMATION)
    }
    /// Origine japonaise : langue originale `ja` ou pays d'origine `JP`.
    pub fn is_japanese(&self) -> bool {
        self.lang.as_deref() == Some("ja") || self.countries.iter().any(|c| c == "JP")
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum TmdbError {
    /// 401 : clé refusée. Définitif pour le lot.
    InvalidKey,
    /// 404 : l'identifiant n'existe pas pour ce type d'œuvre (lecture d'une fiche par identifiant).
    NotFound,
    /// 429 persistant après les essais.
    RateLimited,
    Timeout,
    Network(String),
    Server(u16),
    Malformed(String),
}

impl std::fmt::Display for TmdbError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidKey => write!(f, "Clé API TMDB refusée (401)."),
            Self::NotFound => write!(f, "Identifiant introuvable sur TMDB (404)."),
            Self::RateLimited => write!(f, "Trop de requêtes vers TMDB (429), réessayez plus tard."),
            Self::Timeout => write!(f, "TMDB n'a pas répondu à temps."),
            Self::Network(e) => write!(f, "TMDB injoignable : {e}"),
            Self::Server(c) => write!(f, "Erreur serveur TMDB ({c})."),
            Self::Malformed(e) => write!(f, "Réponse TMDB illisible : {e}"),
        }
    }
}

impl TmdbError {
    /// Erreur qui rend inutile toute requête suivante du lot (on bascule en `unreachable`).
    pub fn is_fatal_for_batch(&self) -> bool {
        !matches!(self, Self::Malformed(_) | Self::NotFound)
    }
}

// ── Parsing ─────────────────────────────────────────────────────────────────

fn year_of(date: Option<&str>) -> Option<u16> {
    let d = date?;
    let y: String = d.chars().take(4).collect();
    if y.len() == 4 { y.parse::<u16>().ok().filter(|v| *v > 0) } else { None }
}

fn str_field(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(Value::as_str).map(str::to_owned)
}

fn parse_item(item: &Value, forced: Option<RemoteMediaType>) -> Option<Candidate> {
    let mt = match forced {
        Some(m) => m,
        None => match item.get("media_type").and_then(Value::as_str)? {
            "movie" => RemoteMediaType::Movie,
            "tv" => RemoteMediaType::Tv,
            _ => return None, // `person` et inconnus
        },
    };
    let id = item.get("id").and_then(Value::as_u64)?;
    let (title_k, orig_k, date_k) = match mt {
        RemoteMediaType::Movie => ("title", "original_title", "release_date"),
        RemoteMediaType::Tv => ("name", "original_name", "first_air_date"),
    };
    let title = str_field(item, title_k).unwrap_or_default();
    let original_title = str_field(item, orig_k).unwrap_or_default();
    if title.trim().is_empty() && original_title.trim().is_empty() {
        return None;
    }
    let genres = item
        .get("genre_ids")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(|g| g.as_u64().map(|n| n as u32)).collect())
        .unwrap_or_default();
    let countries = item
        .get("origin_country")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(|c| c.as_str().map(str::to_owned)).collect())
        .unwrap_or_default();
    Some(Candidate {
        id,
        mt,
        title,
        original_title,
        year: year_of(item.get(date_k).and_then(Value::as_str)),
        genres,
        lang: str_field(item, "original_language").filter(|s| !s.is_empty()),
        countries,
        popularity: item.get("popularity").and_then(Value::as_f64).unwrap_or(0.0) as f32,
        aliases: Vec::new(),
    })
}

/// Parses `/{movie|tv}/{id}/alternative_titles`. Movies answer `{"titles": [...]}`, series
/// `{"results": [...]}`; each entry has a `title`. Unusable entries are skipped, duplicates dropped.
pub fn parse_alternative_titles(body: &str, mt: RemoteMediaType) -> Result<Vec<String>, TmdbError> {
    let v: Value = serde_json::from_str(body).map_err(|e| TmdbError::Malformed(e.to_string()))?;
    let key = match mt {
        RemoteMediaType::Movie => "titles",
        RemoteMediaType::Tv => "results",
    };
    let list = v
        .get(key)
        .and_then(Value::as_array)
        .ok_or_else(|| TmdbError::Malformed(format!("champ `{key}` absent")))?;
    let mut out: Vec<String> = Vec::new();
    for t in list.iter().filter_map(|i| str_field(i, "title")) {
        let t = t.trim().to_string();
        if !t.is_empty() && !out.contains(&t) {
            out.push(t);
        }
    }
    Ok(out)
}

/// Parse une réponse de recherche. `forced` = type imposé par l'endpoint (`/search/movie|tv`).
/// Corps non JSON ou sans tableau `results` → `Malformed` ; éléments inexploitables → ignorés.
pub fn parse_search(body: &str, forced: Option<RemoteMediaType>) -> Result<Vec<Candidate>, TmdbError> {
    let v: Value = serde_json::from_str(body).map_err(|e| TmdbError::Malformed(e.to_string()))?;
    Ok(search_results(&v)?.iter().filter_map(|i| parse_item(i, forced)).collect())
}

fn search_results(v: &Value) -> Result<&Vec<Value>, TmdbError> {
    v.get("results").and_then(Value::as_array).ok_or_else(|| TmdbError::Malformed("champ `results` absent".into()))
}

/// Fiche d'une œuvre : le candidat utilisé par le rapprochement, plus ce qu'il faut pour la reconnaître d'un coup d'œil.
/// Complète depuis `/movie/{id}` ou `/tv/{id}` ; une recherche ne donne ni genres nommés, ni saisons, ni épisodes.
#[derive(Clone, Debug, PartialEq)]
pub struct TmdbDetails {
    pub candidate: Candidate,
    pub overview: String,
    /// Chemin relatif de l'affiche (« /abc.jpg »), tel que renvoyé par TMDB.
    pub poster_path: Option<String>,
    pub genres: Vec<String>,
    pub seasons: Option<u32>,
    pub episodes: Option<u32>,
}

fn overview_of(v: &Value) -> String {
    str_field(v, "overview").map(|s| s.trim().to_string()).unwrap_or_default()
}

fn poster_of(v: &Value) -> Option<String> {
    str_field(v, "poster_path").filter(|s| !s.is_empty())
}

/// Comme `parse_search`, en gardant le résumé et l'affiche de chaque résultat (choix de l'œuvre par l'utilisateur).
pub fn parse_search_details(body: &str, forced: Option<RemoteMediaType>) -> Result<Vec<TmdbDetails>, TmdbError> {
    let v: Value = serde_json::from_str(body).map_err(|e| TmdbError::Malformed(e.to_string()))?;
    let details = |item: &Value| {
        Some(TmdbDetails {
            candidate: parse_item(item, forced)?,
            overview: overview_of(item),
            poster_path: poster_of(item),
            genres: Vec::new(),
            seasons: None,
            episodes: None,
        })
    };
    Ok(search_results(&v)?.iter().filter_map(details).collect())
}

/// Parse une fiche `/movie/{id}` ou `/tv/{id}` (type imposé par l'endpoint). Différences avec une recherche :
/// `genres` est une liste d'objets `{id, name}` (pas `genre_ids`), et les films n'ont que `production_countries`
/// (`iso_3166_1`) au lieu d'`origin_country`. Corps non JSON ou sans identifiant / titre → `Malformed`.
pub fn parse_details(body: &str, mt: RemoteMediaType) -> Result<TmdbDetails, TmdbError> {
    let v: Value = serde_json::from_str(body).map_err(|e| TmdbError::Malformed(e.to_string()))?;
    let mut c = parse_item(&v, Some(mt)).ok_or_else(|| TmdbError::Malformed("fiche sans identifiant ni titre".into()))?;
    c.genres = v
        .get("genres")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(|g| g.get("id").and_then(Value::as_u64).map(|n| n as u32)).collect())
        .unwrap_or_default();
    if c.countries.is_empty() {
        c.countries = v
            .get("production_countries")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(|p| str_field(p, "iso_3166_1")).collect())
            .unwrap_or_default();
    }
    let count = |k: &str| v.get(k).and_then(Value::as_u64).map(|n| n as u32).filter(|n| *n > 0);
    Ok(TmdbDetails {
        candidate: c,
        overview: overview_of(&v),
        poster_path: poster_of(&v),
        genres: v
            .get("genres")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(|g| str_field(g, "name")).collect())
            .unwrap_or_default(),
        seasons: if mt == RemoteMediaType::Tv { count("number_of_seasons") } else { None },
        episodes: if mt == RemoteMediaType::Tv { count("number_of_episodes") } else { None },
    })
}

// ── Client ──────────────────────────────────────────────────────────────────

#[derive(Clone, Debug)]
pub struct TmdbConfig {
    pub base_url: String,
    pub timeout: Duration,
    pub max_in_flight: usize,
    pub min_interval: Duration,
    /// Nombre d'essais total (1re tentative comprise) sur 429 / 5xx / réseau.
    pub attempts: u32,
    /// Plafond d'une attente `Retry-After`.
    pub retry_cap: Duration,
    /// Base du backoff exponentiel quand `Retry-After` est absent.
    pub backoff_base: Duration,
}

impl Default for TmdbConfig {
    fn default() -> Self {
        Self {
            base_url: DEFAULT_BASE_URL.to_string(),
            timeout: Duration::from_secs(8),
            max_in_flight: 4,
            min_interval: Duration::from_millis(250),
            attempts: 3,
            retry_cap: Duration::from_secs(10),
            backoff_base: Duration::from_millis(500),
        }
    }
}

pub struct TmdbClient {
    http: reqwest::Client,
    cfg: TmdbConfig,
    key: String,
    permits: Arc<Semaphore>,
    next_slot: Mutex<Instant>,
}

// Pas de `derive(Debug)` : la clé ne doit pas fuiter.
impl std::fmt::Debug for TmdbClient {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("TmdbClient").field("base_url", &self.cfg.base_url).finish()
    }
}

impl TmdbClient {
    pub fn new(api_key: &str, cfg: TmdbConfig) -> Result<Self, String> {
        let http = reqwest::Client::builder()
            .user_agent("RenCodeX")
            .timeout(cfg.timeout)
            .build()
            .map_err(|e| e.without_url().to_string())?;
        Ok(Self {
            http,
            permits: Arc::new(Semaphore::new(cfg.max_in_flight.max(1))),
            next_slot: Mutex::new(Instant::now()),
            key: api_key.trim().to_string(),
            cfg,
        })
    }

    /// Espacement global ≥ `min_interval` entre deux départs de requête.
    async fn wait_slot(&self) {
        let slot = {
            let mut next = self.next_slot.lock().await;
            let now = Instant::now();
            let slot = if *next > now { *next } else { now };
            *next = slot + self.cfg.min_interval;
            slot
        };
        tokio::time::sleep_until(slot).await;
    }

    fn backoff(&self, attempt: u32) -> Duration {
        self.cfg.backoff_base.saturating_mul(1u32 << attempt.min(6))
    }

    /// GET avec retry (429 : `Retry-After` ; 5xx/réseau : backoff). Renvoie le corps en cas de 200.
    async fn get(&self, path: &str, extra: &[(&str, &str)]) -> Result<String, TmdbError> {
        let url = format!("{}{}", self.cfg.base_url.trim_end_matches('/'), path);
        let mut last = TmdbError::Network("aucune tentative".into());
        for attempt in 0..self.cfg.attempts.max(1) {
            let _permit = self.permits.acquire().await.map_err(|e| TmdbError::Network(e.to_string()))?;
            self.wait_slot().await;
            let sent = self
                .http
                .get(&url)
                .query(&[("api_key", self.key.as_str())])
                .query(extra)
                .send()
                .await;
            let mut wait = self.backoff(attempt);
            match sent {
                Err(e) => {
                    last = if e.is_timeout() { TmdbError::Timeout } else { TmdbError::Network(e.without_url().to_string()) };
                }
                Ok(resp) => {
                    let status = resp.status().as_u16();
                    match status {
                        200 => {
                            return resp.text().await.map_err(|e| {
                                if e.is_timeout() { TmdbError::Timeout } else { TmdbError::Network(e.without_url().to_string()) }
                            });
                        }
                        401 => return Err(TmdbError::InvalidKey),
                        404 => return Err(TmdbError::NotFound),
                        429 => {
                            last = TmdbError::RateLimited;
                            if let Some(s) = resp
                                .headers()
                                .get("retry-after")
                                .and_then(|h| h.to_str().ok())
                                .and_then(|s| s.trim().parse::<u64>().ok())
                            {
                                wait = Duration::from_secs(s);
                            }
                        }
                        500..=599 => last = TmdbError::Server(status),
                        other => return Err(TmdbError::Server(other)),
                    }
                }
            }
            drop(_permit);
            if attempt + 1 < self.cfg.attempts.max(1) {
                tokio::time::sleep(wait.min(self.cfg.retry_cap)).await;
            }
        }
        Err(last)
    }

    /// Recherche par titre. `kind` connu → endpoint dédié, sinon `/search/multi`.
    pub async fn search(&self, kind: Option<RemoteMediaType>, query: &str) -> Result<Vec<Candidate>, TmdbError> {
        parse_search(&self.search_body(kind, query).await?, kind)
    }

    /// Même recherche, avec résumé et affiche.
    pub async fn search_details(&self, kind: Option<RemoteMediaType>, query: &str) -> Result<Vec<TmdbDetails>, TmdbError> {
        parse_search_details(&self.search_body(kind, query).await?, kind)
    }

    async fn search_body(&self, kind: Option<RemoteMediaType>, query: &str) -> Result<String, TmdbError> {
        let path = match kind {
            Some(RemoteMediaType::Movie) => "/search/movie",
            Some(RemoteMediaType::Tv) => "/search/tv",
            None => "/search/multi",
        };
        self.get(path, &[("query", query), ("language", "fr-FR"), ("include_adult", "false")]).await
    }

    /// Fiche d'une œuvre par identifiant TMDB (`/movie/{id}` ou `/tv/{id}`). 404 → `TmdbError::NotFound`.
    pub async fn details(&self, mt: RemoteMediaType, id: u64) -> Result<TmdbDetails, TmdbError> {
        let path = match mt {
            RemoteMediaType::Movie => format!("/movie/{id}"),
            RemoteMediaType::Tv => format!("/tv/{id}"),
        };
        let body = self.get(&path, &[("language", "fr-FR")]).await?;
        parse_details(&body, mt)
    }

    /// Alternative titles of one work (other languages, romanisations, English release names).
    pub async fn alternative_titles(&self, mt: RemoteMediaType, id: u64) -> Result<Vec<String>, TmdbError> {
        let path = match mt {
            RemoteMediaType::Movie => format!("/movie/{id}/alternative_titles"),
            RemoteMediaType::Tv => format!("/tv/{id}/alternative_titles"),
        };
        let body = self.get(&path, &[]).await?;
        parse_alternative_titles(&body, mt)
    }

    /// Appel léger qui valide la clé (`/authentication`).
    pub async fn check_key(&self) -> Result<(), TmdbError> {
        self.get("/authentication", &[]).await.map(|_| ())
    }
}
