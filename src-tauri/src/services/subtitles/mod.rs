//! Sous-titres distants (phase 1) : client OpenSubtitles API v1.
//!
//! - `opensubtitles` : client HTTP (login, quota, recherche, téléchargement), erreurs typées, hash `moviehash`.
//! - `cache` : cache SQLite des recherches et cache disque des `.srt`.

pub mod opensubtitles;
pub mod cache;
