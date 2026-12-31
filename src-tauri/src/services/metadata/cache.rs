//! Cache SQLite `metadata_cache` (créé par `m20240101_000005_metadata_cache.sql`).
//!
//! - `found` : TTL long ; `not_found` : TTL court. Les erreurs réseau ne sont JAMAIS écrites.
//! - Une ligne dont `schema_version` ≠ `SCHEMA_VERSION` est ignorée (puis écrasée à la réécriture).
//! - Éviction LRU par paquets : au-delà de `MAX_ROWS`, on retombe à 90 % du plafond.
//! - `last_used_at` n'est pas écrit à chaque lecture : `TouchBuffer` regroupe les clés lues.

use super::normalize::media_type_str;
use super::tmdb::Candidate;
use crate::models::RemoteMediaType;
use sea_orm::{ConnectionTrait, DatabaseConnection, DbBackend, Statement, Value};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::sync::Mutex;

/// 2: candidates carry `aliases` (TMDB alternative titles); rows written before are ignored.
pub const SCHEMA_VERSION: i64 = 2;
pub const MAX_ROWS: u64 = 5000;
pub const MAX_CANDIDATES: usize = 8;
const KEYS_CHUNK: usize = 400;
const DAY_SECS: i64 = 86_400;

#[derive(Serialize, Deserialize)]
struct Payload {
    candidates: Vec<Candidate>,
    /// Nombre de candidats au titre identique dans la réponse d'origine (avant troncature).
    homonyms: u32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CacheEntry {
    pub found: bool,
    pub candidates: Vec<Candidate>,
    pub homonyms: u32,
    pub fetched_at: i64,
    pub expires_at: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub enum CacheRead {
    Fresh(CacheEntry),
    /// Expirée : servie uniquement faute de réseau.
    Stale(CacheEntry),
    Miss,
}

fn err(e: sea_orm::DbErr) -> String {
    e.to_string()
}

fn stmt(sql: &str, values: Vec<Value>) -> Statement {
    Statement::from_sql_and_values(DbBackend::Sqlite, sql, values)
}

pub fn ttl_secs(found: bool, ttl_found_days: u32, ttl_miss_days: u32) -> i64 {
    i64::from(if found { ttl_found_days } else { ttl_miss_days }) * DAY_SECS
}

pub async fn get(db: &DatabaseConnection, key: &str, now: i64) -> Result<CacheRead, String> {
    let row = db
        .query_one(stmt(
            "SELECT status, payload_json, schema_version, fetched_at, expires_at \
             FROM metadata_cache WHERE cache_key = ?",
            vec![key.into()],
        ))
        .await
        .map_err(err)?;
    let Some(row) = row else { return Ok(CacheRead::Miss) };
    let version: i64 = row.try_get("", "schema_version").map_err(err)?;
    if version != SCHEMA_VERSION {
        return Ok(CacheRead::Miss);
    }
    let status: String = row.try_get("", "status").map_err(err)?;
    let payload: String = row.try_get("", "payload_json").map_err(err)?;
    let fetched_at: i64 = row.try_get("", "fetched_at").map_err(err)?;
    let expires_at: i64 = row.try_get("", "expires_at").map_err(err)?;
    let found = status == "found";
    let (candidates, homonyms) = if found {
        match serde_json::from_str::<Payload>(&payload) {
            Ok(p) => (p.candidates, p.homonyms),
            Err(_) => return Ok(CacheRead::Miss), // ligne corrompue : on refait la requête
        }
    } else {
        (Vec::new(), 0)
    };
    let entry = CacheEntry { found, candidates, homonyms, fetched_at, expires_at };
    Ok(if expires_at > now { CacheRead::Fresh(entry) } else { CacheRead::Stale(entry) })
}

/// Écrit (ou remplace) une ligne. `candidates` vide ⇒ `not_found`. Tronque à `MAX_CANDIDATES`
/// puis applique l'éviction LRU.
#[allow(clippy::too_many_arguments)]
pub async fn put(
    db: &DatabaseConnection,
    key: &str,
    provider: &str,
    media_type: &str,
    query_title: &str,
    candidates: &[Candidate],
    homonyms: u32,
    ttl_found_days: u32,
    ttl_miss_days: u32,
    now: i64,
) -> Result<(), String> {
    let found = !candidates.is_empty();
    let kept: Vec<Candidate> = candidates.iter().take(MAX_CANDIDATES).cloned().collect();
    let payload = if found {
        serde_json::to_string(&Payload { candidates: kept, homonyms }).map_err(|e| e.to_string())?
    } else {
        "[]".to_string()
    };
    let expires = now + ttl_secs(found, ttl_found_days, ttl_miss_days);
    db.execute(stmt(
        "INSERT INTO metadata_cache \
         (cache_key, provider, media_type, query_title, status, payload_json, schema_version, fetched_at, expires_at, last_used_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) \
         ON CONFLICT(cache_key) DO UPDATE SET \
           provider = excluded.provider, media_type = excluded.media_type, query_title = excluded.query_title, \
           status = excluded.status, payload_json = excluded.payload_json, schema_version = excluded.schema_version, \
           fetched_at = excluded.fetched_at, expires_at = excluded.expires_at, last_used_at = excluded.last_used_at",
        vec![
            key.into(),
            provider.into(),
            media_type.into(),
            query_title.into(),
            (if found { "found" } else { "not_found" }).into(),
            payload.into(),
            SCHEMA_VERSION.into(),
            now.into(),
            expires.into(),
            now.into(),
        ],
    ))
    .await
    .map_err(err)?;
    evict_lru(db, MAX_ROWS).await?;
    Ok(())
}

pub async fn count(db: &DatabaseConnection) -> Result<u64, String> {
    let row = db
        .query_one(stmt("SELECT COUNT(*) FROM metadata_cache", vec![]))
        .await
        .map_err(err)?
        .ok_or("COUNT sans résultat")?;
    Ok(row.try_get_by_index::<i64>(0).map_err(err)?.max(0) as u64)
}

/// Photographie du cache pour la page Paramètres › Détection.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct CacheStats {
    pub entries: u64,
    /// `fetched_at` (secondes Unix) de la plus ancienne ligne ; `None` si le cache est vide.
    pub oldest_fetched_at: Option<i64>,
    /// Somme des longueurs des colonnes texte (ordre de grandeur, pas la taille du fichier SQLite).
    pub size_bytes: u64,
}

/// Nombre de lignes, plus ancienne date de récupération et taille approximative des données.
pub async fn stats(db: &DatabaseConnection) -> Result<CacheStats, String> {
    let row = db
        .query_one(stmt(
            "SELECT COUNT(*), MIN(fetched_at), \
             COALESCE(SUM(LENGTH(cache_key) + LENGTH(provider) + LENGTH(media_type) \
                        + LENGTH(query_title) + LENGTH(status) + LENGTH(payload_json)), 0) \
             FROM metadata_cache",
            vec![],
        ))
        .await
        .map_err(err)?
        .ok_or("stats sans résultat")?;
    let entries = row.try_get_by_index::<i64>(0).map_err(err)?.max(0) as u64;
    let oldest_fetched_at = row.try_get_by_index::<Option<i64>>(1).map_err(err)?;
    let size_bytes = row.try_get_by_index::<i64>(2).map_err(err)?.max(0) as u64;
    Ok(CacheStats { entries, oldest_fetched_at, size_bytes })
}

/// Une recherche gardée, telle que la page Paramètres › Détection la montre.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct CacheRow {
    /// Clé de la ligne, à renvoyer telle quelle à `delete_keys`.
    pub key: String,
    pub query_title: String,
    /// Année ayant servi à la requête (titres à nombreux homonymes seulement).
    pub query_year: Option<u16>,
    /// `movie`, `tv`, `anime` (série d'animation japonaise) ou `any` (type inconnu, rien trouvé).
    pub kind: String,
    pub found: bool,
    /// Première œuvre proposée par la base, pas forcément celle retenue pour un fichier.
    pub title: Option<String>,
    /// Identifiant TMDB de cette œuvre, pour ouvrir sa page.
    pub work_id: Option<u64>,
    pub year: Option<u16>,
    /// Autres œuvres gardées avec la première.
    pub others: u32,
    pub fetched_at: i64,
    pub expires_at: i64,
}

/// Toutes les recherches gardées, de la plus récente à la plus ancienne. Un contenu illisible (ancienne version)
/// n'empêche pas de lister ni de supprimer la ligne.
pub async fn list(db: &DatabaseConnection) -> Result<Vec<CacheRow>, String> {
    let rows = db
        .query_all(stmt(
            "SELECT cache_key, query_title, media_type, status, payload_json, fetched_at, expires_at \
             FROM metadata_cache ORDER BY fetched_at DESC, query_title ASC, cache_key ASC",
            vec![],
        ))
        .await
        .map_err(err)?;
    rows.iter()
        .map(|r| {
            let key: String = r.try_get_by_index(0).map_err(err)?;
            let media_type: String = r.try_get_by_index(2).map_err(err)?;
            let status: String = r.try_get_by_index(3).map_err(err)?;
            let payload: String = r.try_get_by_index(4).map_err(err)?;
            let candidates = serde_json::from_str::<Payload>(&payload).map(|p| p.candidates).unwrap_or_default();
            let first = candidates.first();
            let kind = match first {
                Some(c) if c.mt == RemoteMediaType::Tv && c.is_animation() && c.is_japanese() => "anime".to_string(),
                Some(c) => media_type_str(Some(c.mt)).to_string(),
                None => media_type,
            };
            Ok(CacheRow {
                // `provider|type|titre|année` : l'année n'est là que si elle a servi à la requête.
                query_year: key.split('|').nth(3).and_then(|y| y.parse().ok()),
                query_title: r.try_get_by_index(1).map_err(err)?,
                kind,
                found: status == "found",
                title: first.map(|c| c.title.clone()),
                work_id: first.map(|c| c.id),
                year: first.and_then(|c| c.year),
                others: candidates.len().saturating_sub(1) as u32,
                fetched_at: r.try_get_by_index(5).map_err(err)?,
                expires_at: r.try_get_by_index(6).map_err(err)?,
                key,
            })
        })
        .collect()
}

/// Supprime les recherches choisies. Une clé absente est ignorée. Renvoie le nombre de lignes supprimées.
pub async fn delete_keys(db: &DatabaseConnection, keys: &[String]) -> Result<u64, String> {
    let mut removed = 0;
    for chunk in keys.chunks(KEYS_CHUNK) {
        let marks = vec!["?"; chunk.len()].join(",");
        let values = chunk.iter().map(|k| k.as_str().into()).collect();
        let r = db
            .execute(stmt(&format!("DELETE FROM metadata_cache WHERE cache_key IN ({marks})"), values))
            .await
            .map_err(err)?;
        removed += r.rows_affected();
    }
    Ok(removed)
}

/// Vide tout le cache (« Vider le cache »). Renvoie le nombre de lignes supprimées.
pub async fn clear(db: &DatabaseConnection) -> Result<u64, String> {
    let r = db.execute(stmt("DELETE FROM metadata_cache", vec![])).await.map_err(err)?;
    Ok(r.rows_affected())
}

/// Supprime les lignes « année » d'un titre (`<clé simple>|<année>`), laissées par les titres à plus de
/// `MAX_CANDIDATES` homonymes. La ligne « simple » elle-même n'est pas touchée (elle est réécrite par la
/// recherche qui suit). Renvoie le nombre de lignes supprimées.
pub async fn delete_year_keys(db: &DatabaseConnection, plain_key: &str) -> Result<u64, String> {
    let prefix = format!("{plain_key}|");
    let r = db
        .execute(stmt(
            "DELETE FROM metadata_cache WHERE substr(cache_key, 1, length(?)) = ?",
            vec![prefix.clone().into(), prefix.into()],
        ))
        .await
        .map_err(err)?;
    Ok(r.rows_affected())
}

/// Supprime les entrées expirées (appelé au démarrage). Renvoie le nombre de lignes retirées.
pub async fn purge_expired(db: &DatabaseConnection, now: i64) -> Result<u64, String> {
    let r = db
        .execute(stmt("DELETE FROM metadata_cache WHERE expires_at <= ?", vec![now.into()]))
        .await
        .map_err(err)?;
    Ok(r.rows_affected())
}

/// Au-delà de `max` lignes, retire les moins récemment utilisées pour retomber à 90 % de `max`.
pub async fn evict_lru(db: &DatabaseConnection, max: u64) -> Result<u64, String> {
    let n = count(db).await?;
    if n <= max {
        return Ok(0);
    }
    let target = max - max / 10;
    let to_delete = n - target;
    let r = db
        .execute(stmt(
            "DELETE FROM metadata_cache WHERE cache_key IN \
             (SELECT cache_key FROM metadata_cache ORDER BY last_used_at ASC, fetched_at ASC LIMIT ?)",
            vec![(to_delete as i64).into()],
        ))
        .await
        .map_err(err)?;
    Ok(r.rows_affected())
}

/// Met à jour `last_used_at` pour un groupe de clés (une requête par paquet).
pub async fn touch(db: &DatabaseConnection, keys: &[String], now: i64) -> Result<(), String> {
    for chunk in keys.chunks(KEYS_CHUNK) {
        let marks = vec!["?"; chunk.len()].join(",");
        let mut values: Vec<Value> = vec![now.into()];
        values.extend(chunk.iter().map(|k| Value::from(k.as_str())));
        db.execute(stmt(
            &format!("UPDATE metadata_cache SET last_used_at = ? WHERE cache_key IN ({marks})"),
            values,
        ))
        .await
        .map_err(err)?;
    }
    Ok(())
}

/// Clés lues depuis le dernier vidage ; `flush` les écrit en un seul passage.
#[derive(Default)]
pub struct TouchBuffer(Mutex<HashSet<String>>);

impl TouchBuffer {
    pub fn add(&self, key: &str) {
        if let Ok(mut g) = self.0.lock() {
            g.insert(key.to_string());
        }
    }
    /// Taille du tampon : lue par les tests de la bibliothèque, pas par le binaire.
    #[allow(dead_code)]
    pub fn len(&self) -> usize {
        self.0.lock().map(|g| g.len()).unwrap_or(0)
    }
    #[allow(dead_code)]
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
    pub async fn flush(&self, db: &DatabaseConnection, now: i64) -> Result<(), String> {
        let keys: Vec<String> = match self.0.lock() {
            Ok(mut g) => g.drain().collect(),
            Err(_) => return Ok(()),
        };
        if keys.is_empty() {
            return Ok(());
        }
        touch(db, &keys, now).await
    }
}
