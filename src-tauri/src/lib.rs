// lib.rs — point d'entrée bibliothèque pour les tests d'intégration
// Placer dans : src-tauri/src/lib.rs

pub mod models;
pub mod naming;
pub mod utils;
pub mod crypto;
pub mod commands;
pub mod entities;
pub mod db;
pub mod startup_error;
pub mod state;
pub mod services;
// Ajoutez d'autres modules si nécessaire (ex: pub mod media;)