//! Caches des sous-titres (phase 1b).
//!
//! - **Recherches** : table SQLite `subtitle_search_cache` (`m20240101_000006_subtitle_cache.sql`).
//!   `found` : 7 jours ; `not_found` : 24 h. Les erreurs ne sont JAMAIS écrites. Une ligne illisible vaut un miss.
//! - **Fichiers** : `<config>/RenCodeX/subtitle_cache/<file_id>.srt`, écrits en `.part` puis renommés.
//!   Un fichier présent n'est jamais re-téléchargé (chaque téléchargement consomme du quota).

use super::opensubtitles::{normalize_languages, SearchRequest, SearchResult};
use sea_orm::{ConnectionTrait, DatabaseConnection, DbBackend, Statement, Value};
use std::io::Write;
use std::path::{Path, PathBuf};

pub const TTL_FOUND_SECS: i64 = 7 * 86_400;
pub const TTL_NOT_FOUND_SECS: i64 = 86_400;
/// Une entrée n'est purgée au démarrage que si elle est expirée depuis plus longtemps que cela.
pub const PURGE_GRACE_SECS: i64 = 7 * 86_400;
/// Plafond d'un fichier de sous-titres (un SRT fait quelques dizaines de Ko).
pub const MAX_SRT_BYTES: usize = 5 * 1024 * 1024;

fn err(e: sea_orm::DbErr) -> String {
    e.to_string()
}

fn stmt(sql: &str, values: Vec<Value>) -> Statement {
    Statement::from_sql_and_values(DbBackend::Sqlite, sql, values)
}

// ── Clé ─────────────────────────────────────────────────────────────────────

/// Clé canonique et stable d'une recherche : champs dans l'ordre alphabétique, valeurs normalisées
/// (casse, espaces, langues triées), aucune dépendance de hachage.
pub fn request_key(r: &SearchRequest) -> String {
    let n = |o: Option<u64>| o.map(|v| v.to_string()).unwrap_or_default();
    let t = |o: &Option<String>| o.as_deref().map(|s| s.trim().to_lowercase()).unwrap_or_default();
    format!(
        "os1|episode_number={}|filename={}|languages={}|moviehash={}|parent_tmdb_id={}|season_number={}|tmdb_id={}|type={}|year={}",
        n(r.episode_number.map(u64::from)),
        t(&r.filename),
        normalize_languages(&r.languages).join(","),
        t(&r.moviehash),
        n(r.parent_tmdb_id),
        n(r.season_number.map(u64::from)),
        n(r.tmdb_id),
        t(&r.kind),
        n(r.year.map(u64::from)),
    )
}

// ── Cache des recherches ────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq)]
pub struct CachedSearch {
    pub found: bool,
    pub results: Vec<SearchResult>,
    pub fetched_at: i64,
    pub expires_at: i64,
}

/// Lecture : `None` si absent, expiré ou illisible.
pub async fn get(db: &DatabaseConnection, key: &str, now: i64) -> Result<Option<CachedSearch>, String> {
    let row = db
        .query_one(stmt("SELECT status, result_json, fetched_at, expires_at FROM subtitle_search_cache WHERE cache_key = ?", vec![key.into()]))
        .await
        .map_err(err)?;
    let Some(row) = row else { return Ok(None) };
    let expires_at: i64 = row.try_get("", "expires_at").map_err(err)?;
    if expires_at <= now {
        return Ok(None);
    }
    let status: String = row.try_get("", "status").map_err(err)?;
    let json: String = row.try_get("", "result_json").map_err(err)?;
    let fetched_at: i64 = row.try_get("", "fetched_at").map_err(err)?;
    let Ok(results) = serde_json::from_str::<Vec<SearchResult>>(&json) else { return Ok(None) };
    Ok(Some(CachedSearch { found: status == "found", results, fetched_at, expires_at }))
}

/// Écrit (ou remplace) une recherche aboutie. Liste vide ⇒ `not_found`. À n'appeler que sur succès réseau.
pub async fn put(db: &DatabaseConnection, key: &str, req: &SearchRequest, results: &[SearchResult], now: i64) -> Result<(), String> {
    let found = !results.is_empty();
    let ttl = if found { TTL_FOUND_SECS } else { TTL_NOT_FOUND_SECS };
    let req_json = serde_json::to_string(req).map_err(|e| e.to_string())?;
    let res_json = serde_json::to_string(results).map_err(|e| e.to_string())?;
    db.execute(stmt(
        "INSERT INTO subtitle_search_cache (cache_key, request_json, result_json, status, fetched_at, expires_at) \
         VALUES (?, ?, ?, ?, ?, ?) \
         ON CONFLICT(cache_key) DO UPDATE SET request_json = excluded.request_json, result_json = excluded.result_json, \
           status = excluded.status, fetched_at = excluded.fetched_at, expires_at = excluded.expires_at",
        vec![key.into(), req_json.into(), res_json.into(), (if found { "found" } else { "not_found" }).into(), now.into(), (now + ttl).into()],
    ))
    .await
    .map_err(err)?;
    Ok(())
}

/// Retire les entrées expirées depuis plus de `PURGE_GRACE_SECS`.
pub async fn purge_expired(db: &DatabaseConnection, now: i64) -> Result<u64, String> {
    let r = db.execute(stmt("DELETE FROM subtitle_search_cache WHERE expires_at < ?", vec![(now - PURGE_GRACE_SECS).into()])).await.map_err(err)?;
    Ok(r.rows_affected())
}

/// Vide le cache des recherches (les `.srt` déjà téléchargés sont conservés : les retélécharger coûterait du quota).
pub async fn clear(db: &DatabaseConnection) -> Result<u64, String> {
    let r = db.execute(stmt("DELETE FROM subtitle_search_cache", vec![])).await.map_err(err)?;
    Ok(r.rows_affected())
}

#[allow(dead_code)] // utilisé par les tests d'intégration (lib), pas par le binaire
pub async fn count(db: &DatabaseConnection) -> Result<u64, String> {
    let row = db.query_one(stmt("SELECT COUNT(*) FROM subtitle_search_cache", vec![])).await.map_err(err)?.ok_or("COUNT sans résultat")?;
    Ok(row.try_get_by_index::<i64>(0).map_err(err)?.max(0) as u64)
}

// ── Cache disque ────────────────────────────────────────────────────────────

pub fn default_cache_dir() -> PathBuf {
    dirs::config_dir().unwrap_or_else(|| PathBuf::from(".")).join("RenCodeX").join("subtitle_cache")
}

pub fn cache_path(dir: &Path, file_id: u64) -> PathBuf {
    dir.join(format!("{file_id}.srt"))
}

/// Début plausible d'un SRT : (BOM optionnel), première ligne non vide = numéro, puis une ligne `-->` proche.
pub fn looks_like_srt(bytes: &[u8]) -> bool {
    if bytes.is_empty() || bytes.contains(&0) {
        return false;
    }
    let head = &bytes[..bytes.len().min(2048)];
    let head = head.strip_prefix(&[0xEF, 0xBB, 0xBF][..]).unwrap_or(head);
    let text = String::from_utf8_lossy(head);
    let mut lines = text.lines().map(str::trim).filter(|l| !l.is_empty());
    let first_is_index = lines.next().is_some_and(|l| !l.is_empty() && l.chars().all(|c| c.is_ascii_digit()));
    first_is_index && text.contains("-->")
}

/// Chemin du fichier en cache s'il existe et paraît valide (un fichier corrompu est ignoré, donc retéléchargé).
pub fn cached_file(dir: &Path, file_id: u64) -> Option<PathBuf> {
    let p = cache_path(dir, file_id);
    let bytes = std::fs::read(&p).ok()?;
    looks_like_srt(&bytes).then_some(p)
}

/// Écriture en `.part` puis renommage atomique (`rename` remplace la destination sous Windows).
pub fn write_atomic(dir: &Path, file_id: u64, bytes: &[u8]) -> Result<PathBuf, String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("création du cache impossible : {e}"))?;
    let dest = cache_path(dir, file_id);
    let mut part = dest.clone().into_os_string();
    part.push(".part");
    let part = PathBuf::from(part);
    let res = (|| -> std::io::Result<()> {
        let mut f = std::fs::File::create(&part)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        drop(f);
        std::fs::rename(&part, &dest)
    })();
    if let Err(e) = res {
        let _ = std::fs::remove_file(&part);
        return Err(format!("écriture du sous-titre impossible : {e}"));
    }
    Ok(dest)
}
