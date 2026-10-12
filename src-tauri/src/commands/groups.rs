//! Gestion des groupes de release : liste intégrée (lecture seule) et
//! groupes personnalisés ajoutés par l'utilisateur depuis l'interface.
//!
//! Les groupes personnalisés sont persistés dans `custom_groups.json`
//! (à côté de `config.json`) et appliqués immédiatement au pipeline de
//! nettoyage des noms (`naming::regex::strip_known_groups`).

use crate::naming::regex as rx;
use crate::utils::config_path;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;

/// Sérialise les cycles « lire → écrire sur disque → appliquer en mémoire »
/// pour éviter que deux commandes concurrentes ne s'écrasent mutuellement.
static WRITE_LOCK: Mutex<()> = Mutex::new(());

fn custom_groups_path() -> PathBuf {
    config_path()
        .parent()
        .unwrap_or_else(|| std::path::Path::new("."))
        .join("custom_groups.json")
}

fn save_to_disk(names: &[String]) -> Result<(), String> {
    let path = custom_groups_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(names).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())
}

/// Charge `custom_groups.json` et l'applique en mémoire.
/// À appeler une fois au démarrage. Fichier absent ou corrompu → liste vide.
pub fn load_custom_groups_from_disk() {
    let names: Vec<String> = std::fs::read_to_string(custom_groups_path())
        .ok()
        .and_then(|data| serde_json::from_str(&data).ok())
        .unwrap_or_default();
    rx::set_custom_groups(&names);
}

/// Fusionne des groupes (ex : import de config) avec ceux déjà présents.
/// Les doublons et entrées invalides sont ignorés.
pub fn merge_custom_groups(incoming: &[String]) -> Result<(), String> {
    if incoming.is_empty() {
        return Ok(());
    }
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut list = rx::custom_group_names();
    list.extend(incoming.iter().cloned());
    rx::set_custom_groups(&list);
    let effective = rx::custom_group_names();
    save_to_disk(&effective)
}

/// Supprime tous les groupes personnalisés (réinitialisation).
pub fn reset_custom_groups() -> Result<(), String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    rx::set_custom_groups(&[]);
    save_to_disk(&[])
}

#[derive(Serialize)]
pub struct KnownGroups {
    /// Liste intégrée (lecture seule).
    pub builtin: Vec<String>,
    /// Groupes ajoutés par l'utilisateur.
    pub custom: Vec<String>,
}

#[tauri::command]
pub fn get_known_groups() -> KnownGroups {
    KnownGroups {
        builtin: rx::BUILTIN_GROUP_NAMES.iter().map(|s| s.to_string()).collect(),
        custom: rx::custom_group_names(),
    }
}

/// Ajoute un groupe personnalisé. Retourne la liste à jour.
#[tauri::command]
pub fn add_custom_group(name: String) -> Result<Vec<String>, String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let name = rx::normalize_group_name(&name)?;
    if rx::is_group_known(&name) {
        return Err(format!("« {name} » est déjà dans la liste."));
    }
    let previous = rx::custom_group_names();
    let mut list = previous.clone();
    list.push(name);
    rx::set_custom_groups(&list);
    if let Err(e) = save_to_disk(&rx::custom_group_names()) {
        rx::set_custom_groups(&previous); // rollback : mémoire = disque
        return Err(format!("Sauvegarde impossible : {e}"));
    }
    Ok(rx::custom_group_names())
}

/// Supprime un groupe personnalisé (insensible à la casse).
/// Les groupes intégrés ne peuvent pas être supprimés.
#[tauri::command]
pub fn remove_custom_group(name: String) -> Result<Vec<String>, String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let previous = rx::custom_group_names();
    let target = name.trim().to_lowercase();
    let list: Vec<String> = previous
        .iter()
        .filter(|g| g.to_lowercase() != target)
        .cloned()
        .collect();
    if list.len() == previous.len() {
        return Err(format!("« {} » n'est pas un groupe personnalisé.", name.trim()));
    }
    rx::set_custom_groups(&list);
    if let Err(e) = save_to_disk(&rx::custom_group_names()) {
        rx::set_custom_groups(&previous);
        return Err(format!("Sauvegarde impossible : {e}"));
    }
    Ok(rx::custom_group_names())
}