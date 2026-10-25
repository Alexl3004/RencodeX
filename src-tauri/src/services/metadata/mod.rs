//! Base de métadonnées distante (phase 2, lot 2) : recherche TMDB, cache SQLite, rapprochement.
//!
//! Aucune décision de profil ici : ce module ne fait que produire un `RemoteKindResult`
//! (confiance comprise). La priorité override > base > heuristique reste côté TS (lot 3).
//!
//! - `normalize` : titre normalisé et clé de cache (côté Rust uniquement).
//! - `tmdb`      : client HTTP (reqwest/rustls), parsing, limitation de débit, retry 429.
//! - `matching`  : exact / close / ambiguous / none.
//! - `cache`     : table `metadata_cache` (TTL, LRU, `last_used_at` groupé).
//! - `engine`    : orchestration d'un lot (dédoublonnage, cache puis réseau, repli, budget).

pub mod cache;
pub mod engine;
pub mod matching;
pub mod normalize;
pub mod tmdb;
