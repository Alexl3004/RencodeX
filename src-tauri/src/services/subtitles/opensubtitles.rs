//! Client OpenSubtitles API v1 : `POST /login`, `GET /infos/user`, hash `moviehash` (1a),
//! `GET /subtitles` et `POST /download` (1b).
//!
//! Sécurité : la clé API, le mot de passe et le JWT ne doivent jamais apparaître dans un message
//! d'erreur, un journal ou un `Debug`. Les erreurs reqwest passent toujours par `without_url`, et le
//! JWT reste en mémoire (jamais écrit sur disque).
//!
//! ⚠ Non vérifié sans vraie clé : forme exacte de `base_url` dans la réponse de `/login` (tolérée avec
//! ou sans schéma, https uniquement), champs de `data` pour `/infos/user` (tous optionnels, repli sur
//! le bloc `user` du login), code HTTP renvoyé pour une clé API invalide (403 supposé).

use serde_json::Value;
use std::io::{Read, Seek, SeekFrom};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::Mutex;

pub const DEFAULT_BASE_URL: &str = "https://api.opensubtitles.com/api/v1";

/// Version de l'application, posée au démarrage depuis `tauri.conf.json` (source de vérité).
/// `Cargo.toml` n'est volontairement pas bumpé : on ne peut pas s'y fier pour le `User-Agent`.
static APP_VERSION: std::sync::OnceLock<String> = std::sync::OnceLock::new();

/// À appeler une fois au démarrage avec `app.package_info().version`.
pub fn set_app_version(version: &str) {
    let _ = APP_VERSION.set(version.to_string());
}

/// Version réelle de l'application, aussi lue par le client Discord (`notify`).
pub fn app_version() -> &'static str {
    APP_VERSION.get().map(String::as_str).unwrap_or(env!("CARGO_PKG_VERSION"))
}

// ── Erreurs ─────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq)]
pub enum OsError {
    /// `/login` : identifiants refusés (401). Définitif, jamais retenté.
    InvalidCredentials,
    /// 401 sur un appel authentifié, persistant après une reconnexion.
    Unauthorized,
    /// 403 : clé API refusée / non autorisée, ou `User-Agent` manquant.
    Forbidden,
    NotFound,
    /// Quota de téléchargements épuisé (406). `reset_at` : instant de remise à zéro si le serveur le donne.
    QuotaExceeded { reset_at: Option<String> },
    /// 429 ; `retry_after` en secondes si l'en-tête est présent.
    RateLimited { retry_after: Option<u64> },
    Timeout,
    Network(String),
    Server(u16),
    Malformed(String),
}

impl std::fmt::Display for OsError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidCredentials => write!(f, "Identifiants OpenSubtitles refusés (401)."),
            Self::Unauthorized => write!(f, "Session OpenSubtitles refusée (401)."),
            Self::Forbidden => write!(f, "Clé API OpenSubtitles refusée ou non autorisée (403)."),
            Self::NotFound => write!(f, "Ressource OpenSubtitles introuvable (404)."),
            Self::QuotaExceeded { reset_at: Some(r) } => write!(f, "Quota de téléchargements OpenSubtitles épuisé (remise à zéro : {r})."),
            Self::QuotaExceeded { reset_at: None } => write!(f, "Quota de téléchargements OpenSubtitles épuisé."),
            Self::RateLimited { retry_after: Some(s) } => write!(f, "Trop de requêtes vers OpenSubtitles (429), réessayez dans {s} s."),
            Self::RateLimited { retry_after: None } => write!(f, "Trop de requêtes vers OpenSubtitles (429)."),
            Self::Timeout => write!(f, "OpenSubtitles n'a pas répondu à temps."),
            Self::Network(e) => write!(f, "OpenSubtitles injoignable : {e}"),
            Self::Server(c) => write!(f, "Erreur serveur OpenSubtitles ({c})."),
            Self::Malformed(e) => write!(f, "Réponse OpenSubtitles illisible : {e}"),
        }
    }
}

fn map_send(e: reqwest::Error) -> OsError {
    if e.is_timeout() {
        OsError::Timeout
    } else if e.is_builder() {
        OsError::Malformed("en-tête de requête invalide".into())
    } else {
        OsError::Network(e.without_url().to_string())
    }
}

fn retry_after_of(headers: &reqwest::header::HeaderMap) -> Option<u64> {
    headers.get("retry-after")?.to_str().ok()?.trim().parse::<u64>().ok()
}

/// Statut HTTP non-200 → erreur typée (le 401 de `/login` est traité à part).
fn classify(status: u16, headers: &reqwest::header::HeaderMap) -> OsError {
    match status {
        400 => OsError::Malformed("requête refusée (400)".into()),
        401 => OsError::Unauthorized,
        403 => OsError::Forbidden,
        404 => OsError::NotFound,
        406 => OsError::QuotaExceeded { reset_at: None },
        429 => OsError::RateLimited { retry_after: retry_after_of(headers) },
        other => OsError::Server(other),
    }
}

// ── Utilisateur / session ───────────────────────────────────────────────────

/// Quota et niveau du compte. Aucun champ identifiant (nom, e-mail) n'est conservé.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct UserInfo {
    pub user_id: Option<u64>,
    pub level: Option<String>,
    pub allowed_downloads: Option<u32>,
    pub remaining_downloads: Option<u32>,
}

fn parse_user(v: &Value) -> UserInfo {
    let num = |k: &str| v.get(k).and_then(Value::as_u64);
    UserInfo {
        user_id: num("user_id"),
        level: v.get("level").and_then(Value::as_str).map(str::to_owned).filter(|s| !s.is_empty()),
        allowed_downloads: num("allowed_downloads").map(|n| n.min(u32::MAX as u64) as u32),
        remaining_downloads: num("remaining_downloads").map(|n| n.min(u32::MAX as u64) as u32),
    }
}

/// Lit `exp` (secondes Unix) dans la charge utile d'un JWT. La signature n'est pas vérifiée (le serveur s'en charge).
pub fn jwt_exp(token: &str) -> Option<u64> {
    use base64::Engine;
    let payload = token.split('.').nth(1)?;
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(payload.trim_end_matches('=')).ok()?;
    serde_json::from_slice::<Value>(&bytes).ok()?.get("exp")?.as_u64()
}

/// `base_url` renvoyé par `/login` : avec ou sans `https://`, avec ou sans chemin (défaut `/api/v1`).
/// `http://`, hôte vide ou caractères inattendus → `None` (on garde alors la base courante).
pub fn normalize_base_url(raw: &str) -> Option<String> {
    let t = raw.trim().trim_end_matches('/');
    let full = match t.strip_prefix("https://") {
        Some(rest) => rest.to_string(),
        None if t.contains("://") => return None,
        None => t.to_string(),
    };
    let (host, path) = match full.split_once('/') {
        Some((h, p)) => (h.to_string(), format!("/{p}")),
        None => (full.clone(), String::new()),
    };
    if host.is_empty() || !host.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == ':') {
        return None;
    }
    let path = if path.is_empty() { "/api/v1".to_string() } else { path };
    Some(format!("https://{host}{path}"))
}

struct Session {
    token: String,
    exp: Option<u64>,
    base_url: Option<String>,
    obtained: Instant,
}

impl Session {
    /// Valide avec 60 s de marge ; sans `exp` lisible, on suppose 23 h (le jeton en vaut 24).
    fn is_fresh(&self) -> bool {
        match self.exp {
            Some(e) => now_unix() + 60 < e,
            None => self.obtained.elapsed() < Duration::from_secs(23 * 3600),
        }
    }
}

fn now_unix() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn parse_login(body: &str) -> Result<(Session, UserInfo), OsError> {
    let v: Value = serde_json::from_str(body).map_err(|e| OsError::Malformed(e.to_string()))?;
    let token = v
        .get("token")
        .and_then(Value::as_str)
        .filter(|t| !t.is_empty())
        .ok_or_else(|| OsError::Malformed("champ `token` absent".into()))?
        .to_string();
    let session = Session {
        exp: jwt_exp(&token),
        base_url: v.get("base_url").and_then(Value::as_str).and_then(normalize_base_url),
        obtained: Instant::now(),
        token,
    };
    let user = v.get("user").map(parse_user).unwrap_or_default();
    Ok((session, user))
}

// ── Client ──────────────────────────────────────────────────────────────────

#[derive(Clone, Debug)]
pub struct OsConfig {
    pub base_url: String,
    pub timeout: Duration,
    /// Espacement minimal entre deux `/login` (limite : 1 requête / seconde).
    pub login_min_interval: Duration,
    /// Plafond d'une attente `Retry-After` (au-delà : l'erreur `RateLimited` est renvoyée telle quelle).
    pub retry_cap: Duration,
    /// Format `NomApp vX.Y.Z`.
    pub user_agent: String,
}

impl Default for OsConfig {
    fn default() -> Self {
        Self {
            base_url: DEFAULT_BASE_URL.to_string(),
            timeout: Duration::from_secs(8),
            login_min_interval: Duration::from_millis(1100),
            retry_cap: Duration::from_secs(5),
            user_agent: format!("RenCodeX v{}", app_version()),
        }
    }
}

pub struct OpenSubtitlesClient {
    http: reqwest::Client,
    cfg: OsConfig,
    api_key: String,
    username: String,
    password: String,
    session: Mutex<Option<Session>>,
    last_login: Mutex<Option<Instant>>,
    /// Instant de fin de la dernière recherche ; le verrou est tenu pendant tout l'appel (un seul à la fois).
    search_gate: Mutex<Option<Instant>>,
    search_min_interval: Duration,
    cache_dir: Option<PathBuf>,
}

// Pas de `derive(Debug)` : clé, mot de passe et jeton ne doivent pas fuiter.
impl std::fmt::Debug for OpenSubtitlesClient {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("OpenSubtitlesClient").field("base_url", &self.cfg.base_url).finish()
    }
}

impl OpenSubtitlesClient {
    pub fn new(api_key: &str, username: &str, password: &str, cfg: OsConfig) -> Result<Self, String> {
        let http = reqwest::Client::builder()
            .user_agent(cfg.user_agent.as_str())
            .timeout(cfg.timeout)
            .build()
            .map_err(|e| e.without_url().to_string())?;
        Ok(Self {
            http,
            api_key: api_key.trim().to_string(),
            username: username.trim().to_string(),
            password: password.to_string(),
            session: Mutex::new(None),
            last_login: Mutex::new(None),
            search_gate: Mutex::new(None),
            search_min_interval: Duration::from_millis(250),
            cache_dir: None,
            cfg,
        })
    }

    /// Pause minimale entre deux recherches (défaut 250 ms).
    #[allow(dead_code)] // utilisé par les tests d'intégration (lib), pas par le binaire
    pub fn with_search_interval(mut self, d: Duration) -> Self {
        self.search_min_interval = d;
        self
    }

    /// Dossier du cache disque des sous-titres (défaut : `<config>/RenCodeX/subtitle_cache`).
    #[allow(dead_code)] // idem
    pub fn with_cache_dir(mut self, dir: PathBuf) -> Self {
        self.cache_dir = Some(dir);
        self
    }

    async fn throttle_login(&self) {
        let mut last = self.last_login.lock().await;
        if let Some(t) = *last {
            let el = t.elapsed();
            if el < self.cfg.login_min_interval {
                tokio::time::sleep(self.cfg.login_min_interval - el).await;
            }
        }
        *last = Some(Instant::now());
    }

    /// `POST /login` (toujours sur la base configurée). Le jeton reste en mémoire ; `base_url` éventuel est retenu.
    pub async fn login(&self) -> Result<UserInfo, OsError> {
        if self.username.is_empty() || self.password.is_empty() {
            return Err(OsError::InvalidCredentials);
        }
        self.throttle_login().await;
        let url = format!("{}/login", self.cfg.base_url.trim_end_matches('/'));
        let resp = self
            .http
            .post(&url)
            .header("Api-Key", self.api_key.as_str())
            .header("Accept", "application/json")
            .json(&serde_json::json!({ "username": self.username, "password": self.password }))
            .send()
            .await
            .map_err(map_send)?;
        let status = resp.status().as_u16();
        if status != 200 {
            return Err(if status == 401 { OsError::InvalidCredentials } else { classify(status, resp.headers()) });
        }
        let body = resp.text().await.map_err(map_send)?;
        let (session, user) = parse_login(&body)?;
        *self.session.lock().await = Some(session);
        Ok(user)
    }

    /// Login si aucun jeton ou jeton expiré ; sinon ne fait rien.
    pub async fn ensure_authenticated(&self) -> Result<(), OsError> {
        let fresh = self.session.lock().await.as_ref().is_some_and(Session::is_fresh);
        if fresh {
            Ok(())
        } else {
            self.login().await.map(|_| ())
        }
    }

    /// GET authentifié sans paramètres (voir `authed`).
    async fn get_authed(&self, path: &str) -> Result<String, OsError> {
        self.authed(reqwest::Method::GET, path, &[], None).await
    }

    /// Requête authentifiée. 401 (ou 500, qui peut signaler un jeton invalide) → une seule reconnexion ;
    /// 429 avec `Retry-After` ≤ plafond → une seule attente puis un nouvel essai ; 406 → `QuotaExceeded`
    /// (avec l'instant de remise à zéro lu dans le corps s'il y est).
    async fn authed(&self, method: reqwest::Method, path: &str, query: &[(String, String)], json: Option<&Value>) -> Result<String, OsError> {
        let (mut relogged, mut waited) = (false, false);
        loop {
            self.ensure_authenticated().await?;
            let (token, base) = {
                let g = self.session.lock().await;
                let s = g.as_ref().ok_or(OsError::Unauthorized)?;
                (s.token.clone(), s.base_url.clone().unwrap_or_else(|| self.cfg.base_url.clone()))
            };
            let url = format!("{}{}", base.trim_end_matches('/'), path);
            let mut rb = self
                .http
                .request(method.clone(), &url)
                .header("Api-Key", self.api_key.as_str())
                .header("Accept", "application/json")
                .bearer_auth(&token);
            if !query.is_empty() {
                rb = rb.query(query);
            }
            if let Some(j) = json {
                rb = rb.json(j);
            }
            let resp = rb.send().await.map_err(map_send)?;
            let status = resp.status().as_u16();
            if status == 200 {
                return resp.text().await.map_err(map_send);
            }
            if status == 406 {
                let body = resp.text().await.unwrap_or_default();
                return Err(OsError::QuotaExceeded { reset_at: parse_reset(&body) });
            }
            match classify(status, resp.headers()) {
                OsError::Unauthorized | OsError::Server(500) if !relogged => {
                    *self.session.lock().await = None;
                    relogged = true;
                }
                OsError::RateLimited { retry_after: Some(s) } if !waited && Duration::from_secs(s) <= self.cfg.retry_cap => {
                    waited = true;
                    tokio::time::sleep(Duration::from_secs(s)).await;
                }
                e => return Err(e),
            }
        }
    }

    /// `GET /infos/user` : quota et niveau.
    pub async fn user_info(&self) -> Result<UserInfo, OsError> {
        let body = self.get_authed("/infos/user").await?;
        let v: Value = serde_json::from_str(&body).map_err(|e| OsError::Malformed(e.to_string()))?;
        Ok(parse_user(v.get("data").unwrap_or(&v)))
    }

    /// `GET /subtitles` (première page). Un seul appel à la fois, 250 ms minimum entre deux recherches.
    /// Le `file_id` de chaque résultat vient de `files[]`, jamais de l'`id` de niveau supérieur.
    pub async fn search_subtitles(&self, req: SearchRequest) -> Result<Vec<SearchResult>, OsError> {
        let query = build_query(&req);
        if query.is_empty() {
            return Err(OsError::Malformed("recherche sans identifiant, hash ni nom de fichier".into()));
        }
        let mut gate = self.search_gate.lock().await;
        if let Some(t) = *gate {
            let el = t.elapsed();
            if el < self.search_min_interval {
                tokio::time::sleep(self.search_min_interval - el).await;
            }
        }
        let res = self.authed(reqwest::Method::GET, "/subtitles", &query, None).await;
        *gate = Some(Instant::now());
        drop(gate);
        parse_search(&res?)
    }

    /// `POST /download` puis téléchargement immédiat du lien (temporaire, jamais conservé) dans le cache
    /// disque `<file_id>.srt`. Un fichier déjà en cache n'appelle PAS `/download` (économie de quota).
    pub async fn download_subtitle(&self, file_id: u64) -> Result<DownloadResult, OsError> {
        if file_id == 0 {
            return Err(OsError::Malformed("identifiant de fichier invalide".into()));
        }
        let dir = self.cache_dir.clone().unwrap_or_else(super::cache::default_cache_dir);
        if let Some(path) = super::cache::cached_file(&dir, file_id) {
            let file_name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            return Ok(DownloadResult { path, remaining: None, reset_at: None, file_name, from_cache: true });
        }
        let body = self
            .authed(reqwest::Method::POST, "/download", &[], Some(&serde_json::json!({ "file_id": file_id, "sub_format": "srt" })))
            .await?;
        let v: Value = serde_json::from_str(&body).map_err(|e| OsError::Malformed(e.to_string()))?;
        let link = v.get("link").and_then(Value::as_str).filter(|l| !l.is_empty()).ok_or_else(|| OsError::Malformed("champ `link` absent".into()))?;
        let allow_http = self.cfg.base_url.starts_with("http://"); // uniquement pour les tests locaux
        if !(link.starts_with("https://") || (allow_http && link.starts_with("http://"))) {
            return Err(OsError::Malformed("lien de téléchargement non https".into()));
        }
        let remaining = v.get("remaining").and_then(Value::as_u64).map(|n| n.min(u32::MAX as u64) as u32);
        let reset_at = parse_reset(&body);
        let file_name = v.get("file_name").and_then(Value::as_str).map(str::to_owned).unwrap_or_else(|| format!("{file_id}.srt"));
        // Le lien est une URL pré-signée : aucun en-tête d'authentification (clé, jeton) ne lui est envoyé.
        let resp = self.http.get(link).send().await.map_err(map_send)?;
        let status = resp.status().as_u16();
        if status != 200 {
            return Err(classify(status, resp.headers()));
        }
        let bytes = resp.bytes().await.map_err(map_send)?;
        if bytes.len() > super::cache::MAX_SRT_BYTES {
            return Err(OsError::Malformed("sous-titre anormalement volumineux".into()));
        }
        if !super::cache::looks_like_srt(&bytes) {
            return Err(OsError::Malformed("le contenu téléchargé n'est pas un SRT".into()));
        }
        let path = super::cache::write_atomic(&dir, file_id, &bytes).map_err(OsError::Malformed)?;
        Ok(DownloadResult { path, remaining, reset_at, file_name, from_cache: false })
    }
}

// ── Hash `moviehash` ────────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq)]
pub enum HashError {
    /// Moins de 8 octets : aucun mot de 64 bits à sommer.
    TooSmall(u64),
    Io(String),
}

impl std::fmt::Display for HashError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::TooSmall(n) => write!(f, "Fichier trop petit pour le hash OpenSubtitles ({n} octets)."),
            Self::Io(e) => write!(f, "Lecture du fichier impossible : {e}"),
        }
    }
}

const HASH_CHUNK: u64 = 64 * 1024;

fn sum_words(buf: &[u8]) -> u64 {
    buf.as_chunks::<8>().0.iter().fold(0u64, |acc, w| acc.wrapping_add(u64::from_le_bytes(*w)))
}

/// `moviehash` : taille + somme (mod 2^64) des mots u64 little-endian des 64 premiers et 64 derniers Ko.
/// Lecture par `seek` sur les deux extrémités, jamais du fichier entier. Sous 128 Ko les blocs se
/// recouvrent (chacun est borné à la taille du fichier). Résultat : 16 caractères hexadécimaux minuscules.
pub fn compute_moviehash(path: &Path) -> Result<String, HashError> {
    let io = |e: std::io::Error| HashError::Io(e.to_string());
    let mut f = std::fs::File::open(path).map_err(io)?;
    let size = f.metadata().map_err(io)?.len();
    if size < 8 {
        return Err(HashError::TooSmall(size));
    }
    let n = size.min(HASH_CHUNK) as usize;
    let mut buf = vec![0u8; n];
    f.read_exact(&mut buf).map_err(io)?;
    let mut hash = size.wrapping_add(sum_words(&buf));
    f.seek(SeekFrom::Start(size - n as u64)).map_err(io)?;
    f.read_exact(&mut buf).map_err(io)?;
    hash = hash.wrapping_add(sum_words(&buf));
    Ok(format!("{hash:016x}"))
}

// ── Recherche et téléchargement (1b) ────────────────────────────────────────

/// Critères d'une recherche. Seuls les champs renseignés sont envoyés.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct SearchRequest {
    pub tmdb_id: Option<u64>,
    pub parent_tmdb_id: Option<u64>,
    pub season_number: Option<u32>,
    pub episode_number: Option<u32>,
    /// 16 caractères hexadécimaux (voir `compute_moviehash`).
    pub moviehash: Option<String>,
    /// Nom du fichier vidéo (repli `query`).
    pub filename: Option<String>,
    pub year: Option<u16>,
    /// `movie`, `episode` ou `all`.
    #[serde(rename = "type")]
    pub kind: Option<String>,
    /// ISO 639-1 (`fr`, `en`…) ; normalisés et triés avant l'envoi.
    pub languages: Vec<String>,
}

/// Un résultat de recherche (contrat `shared/opensubtitles_result_contract.json`).
/// Une entrée de `files[]` = un résultat (multi-CD : un par fichier).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SearchResult {
    pub file_id: u64,
    pub subtitle_id: String,
    pub language: String,
    pub release: String,
    pub file_name: String,
    pub format: String,
    pub fps: f64,
    pub hearing_impaired: bool,
    pub foreign_parts_only: bool,
    pub ai_translated: bool,
    pub machine_translated: bool,
    pub from_trusted: bool,
    pub hd: bool,
    pub download_count: u64,
    pub votes: i64,
    pub ratings: f64,
    pub upload_date: String,
    pub moviehash_match: bool,
    pub feature_type: Option<String>,
    pub year: Option<u32>,
    pub title: Option<String>,
    pub imdb_id: Option<u64>,
    pub tmdb_id: Option<u64>,
    pub season_number: Option<u32>,
    pub episode_number: Option<u32>,
    pub parent_imdb_id: Option<u64>,
    pub parent_tmdb_id: Option<u64>,
    pub uploader_name: Option<String>,
    pub url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DownloadResult {
    pub path: PathBuf,
    /// `None` quand le fichier vient du cache disque (aucun appel `/download`, quota inconnu).
    pub remaining: Option<u32>,
    pub reset_at: Option<String>,
    pub file_name: String,
    pub from_cache: bool,
}

/// Codes de langue : minuscules, sans doublon, triés alphabétiquement.
pub fn normalize_languages(langs: &[String]) -> Vec<String> {
    let mut v: Vec<String> = langs.iter().map(|l| l.trim().to_lowercase()).filter(|l| !l.is_empty()).collect();
    v.sort();
    v.dedup();
    v
}

/// Paramètres de `GET /subtitles`, noms en minuscules triés alphabétiquement. Priorité :
/// identifiants (séries : `parent_tmdb_id` + saison + épisode) ; sinon `moviehash` + nom de fichier ;
/// sinon nom de fichier + année + type. `moviehash` accompagne aussi les identifiants (simple bonus de
/// classement, il ne filtre pas). Vide si rien d'exploitable.
pub fn build_query(req: &SearchRequest) -> Vec<(String, String)> {
    let mut q: Vec<(String, String)> = Vec::new();
    let text = |o: &Option<String>| o.as_deref().map(str::trim).filter(|t| !t.is_empty()).map(str::to_owned);
    let hash = text(&req.moviehash).map(|h| h.to_lowercase()).filter(|h| h.len() == 16 && h.chars().all(|c| c.is_ascii_hexdigit()));
    let name = text(&req.filename);
    let has_ids = req.parent_tmdb_id.is_some() || req.tmdb_id.is_some();
    if let Some(p) = req.parent_tmdb_id {
        q.push(("parent_tmdb_id".to_string(), p.to_string()));
        if let Some(n) = req.season_number {
            q.push(("season_number".to_string(), n.to_string()));
        }
        if let Some(n) = req.episode_number {
            q.push(("episode_number".to_string(), n.to_string()));
        }
    } else if let Some(id) = req.tmdb_id {
        q.push(("tmdb_id".to_string(), id.to_string()));
    }
    if let Some(h) = hash.clone() {
        q.push(("moviehash".to_string(), h));
    }
    if !has_ids && (hash.is_some() || name.is_some()) {
        if let Some(n) = name {
            q.push(("query".to_string(), n));
        }
        if hash.is_none() {
            if let Some(y) = req.year {
                q.push(("year".to_string(), y.to_string()));
            }
            if let Some(t) = text(&req.kind).filter(|t| matches!(t.as_str(), "movie" | "episode" | "all")) {
                q.push(("type".to_string(), t));
            }
        }
    }
    let langs = normalize_languages(&req.languages);
    if !langs.is_empty() && !q.is_empty() {
        q.push(("languages".to_string(), langs.join(",")));
    }
    q.sort();
    q
}

fn parse_reset(body: &str) -> Option<String> {
    let v: Value = serde_json::from_str(body).ok()?;
    ["reset_time_utc", "reset_time"].iter().find_map(|k| v.get(*k).and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_owned))
}

/// Lit la réponse de `GET /subtitles`. Un résultat sans `files[]` est ignoré : l'`id` de niveau supérieur
/// n'est PAS un `file_id` valide pour `/download`.
pub fn parse_search(body: &str) -> Result<Vec<SearchResult>, OsError> {
    let v: Value = serde_json::from_str(body).map_err(|e| OsError::Malformed(e.to_string()))?;
    let data = v.get("data").and_then(Value::as_array).ok_or_else(|| OsError::Malformed("champ `data` absent".into()))?;
    let mut out = Vec::new();
    for item in data {
        let Some(a) = item.get("attributes") else { continue };
        let st = |v: &Value, k: &str| v.get(k).and_then(Value::as_str).map(str::to_owned).filter(|s| !s.is_empty());
        let flag = |k: &str| a.get(k).and_then(Value::as_bool).unwrap_or(false);
        let fd = a.get("feature_details").cloned().unwrap_or(Value::Null);
        let n64 = |k: &str| fd.get(k).and_then(Value::as_u64);
        let n32 = |k: &str| n64(k).map(|n| n.min(u32::MAX as u64) as u32);
        let subtitle_id = st(a, "subtitle_id").or_else(|| st(item, "id")).unwrap_or_default();
        let release = st(a, "release").unwrap_or_default();
        let files = a.get("files").and_then(Value::as_array).cloned().unwrap_or_default();
        for f in &files {
            let Some(file_id) = f.get("file_id").and_then(Value::as_u64).filter(|n| *n > 0) else { continue };
            let file_name = st(f, "file_name").unwrap_or_else(|| release.clone());
            let format = Path::new(&file_name).extension().and_then(|e| e.to_str()).map(str::to_lowercase).filter(|e| matches!(e.as_str(), "srt" | "ass" | "ssa" | "sub" | "vtt")).unwrap_or_else(|| "srt".into());
            out.push(SearchResult {
                file_id,
                subtitle_id: subtitle_id.clone(),
                language: st(a, "language").unwrap_or_default(),
                release: release.clone(),
                file_name,
                format,
                fps: a.get("fps").and_then(Value::as_f64).unwrap_or(0.0),
                hearing_impaired: flag("hearing_impaired"),
                foreign_parts_only: flag("foreign_parts_only"),
                ai_translated: flag("ai_translated"),
                machine_translated: flag("machine_translated"),
                from_trusted: flag("from_trusted"),
                hd: flag("hd"),
                download_count: a.get("download_count").and_then(Value::as_u64).unwrap_or(0),
                votes: a.get("votes").and_then(Value::as_i64).unwrap_or(0),
                ratings: a.get("ratings").and_then(Value::as_f64).unwrap_or(0.0),
                upload_date: st(a, "upload_date").unwrap_or_default(),
                moviehash_match: flag("moviehash_match"),
                feature_type: st(&fd, "feature_type"),
                year: n32("year"),
                title: st(&fd, "title").or_else(|| st(&fd, "movie_name")),
                imdb_id: n64("imdb_id"),
                tmdb_id: n64("tmdb_id"),
                season_number: n32("season_number"),
                episode_number: n32("episode_number"),
                parent_imdb_id: n64("parent_imdb_id"),
                parent_tmdb_id: n64("parent_tmdb_id"),
                uploader_name: a.get("uploader").and_then(|u| st(u, "name")),
                url: st(a, "url"),
            });
        }
    }
    Ok(out)
}
