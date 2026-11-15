//! Sous-titres distants (phase 1) : client OpenSubtitles API v1.
//!
//! - `opensubtitles` : client HTTP (login, quota, recherche, téléchargement), erreurs typées, hash `moviehash`.
//! - `save` : enregistrement disque du sous-titre calé (Phase 7).
//! - `cache` : cache SQLite des recherches et cache disque des `.srt`.

pub mod opensubtitles;
pub mod cache;
pub mod save;
pub mod ass_style;
