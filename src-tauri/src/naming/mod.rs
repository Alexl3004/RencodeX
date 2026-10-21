//! Module de nommage : analyse et nettoyage des noms de fichiers vidéo.
//!
//! - `regex`    : expressions régulières pré-compilées (patterns uniquement)
//! - `filename` : pipeline de détection et construction du nom suggéré

pub mod regex;
pub mod filename;
pub mod lang_tags;

// Re-export de l'entrée publique principale
#[allow(unused_imports)]
pub use filename::{clean_filename, clean_filename_with_codec};