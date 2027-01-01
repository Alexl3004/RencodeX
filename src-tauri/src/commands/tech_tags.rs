//! Gestion des tags techniques (`MULTI`, `VOSTFR`, `x264`, `REMUX`…) retirés
//! du titre lors de l'analyse d'un fichier : liste intégrée, tags
//! personnalisés ajoutés par l'utilisateur, et désactivation des tags intégrés.
//!
//! L'état est persisté dans `tech_tags.json` (à côté de `config.json`) et
//! appliqué immédiatement au pipeline de nettoyage des noms
//! (`naming::regex::strip_tech_tags`). Sans fichier, le comportement est
//! strictement celui d'origine : tous les tags intégrés actifs, aucun ajout.

use crate::naming::regex as rx;
use crate::utils::config_path;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;

/// Sérialise les cycles « lire → écrire sur disque → appliquer en mémoire ».
static WRITE_LOCK: Mutex<()> = Mutex::new(());

/// Contenu de `tech_tags.json`.
#[derive(Serialize, Deserialize, Default, Clone)]
struct TechTagsFile {
    /// Tags ajoutés par l'utilisateur.
    #[serde(default)]
    custom: Vec<String>,
    /// Tags intégrés désactivés (clés en minuscules).
    #[serde(default)]
    disabled: Vec<String>,
}

fn tech_tags_path() -> PathBuf {
    config_path()
        .parent()
        .unwrap_or_else(|| std::path::Path::new("."))
        .join("tech_tags.json")
}

fn current_state() -> TechTagsFile {
    TechTagsFile {
        custom: rx::custom_tech_tag_names(),
        disabled: rx::disabled_tech_tag_names(),
    }
}

fn apply(state: &TechTagsFile) {
    rx::set_custom_tech_tags(&state.custom);
    rx::set_disabled_tech_tags(&state.disabled);
}

fn save_to_disk(state: &TechTagsFile) -> Result<(), String> {
    let path = tech_tags_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(state).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())
}

/// Applique `next` en mémoire puis sur disque ; en cas d'échec disque, revient
/// à `previous` (mémoire = disque). Retourne l'état effectif après filtrage.
fn commit(previous: TechTagsFile, next: TechTagsFile) -> Result<TechTagsFile, String> {
    apply(&next);
    let effective = current_state();
    if let Err(e) = save_to_disk(&effective) {
        apply(&previous);
        return Err(format!("Sauvegarde impossible : {e}"));
    }
    Ok(effective)
}

/// Charge `tech_tags.json` et l'applique en mémoire.
/// À appeler une fois au démarrage. Fichier absent ou corrompu → défauts.
pub fn load_tech_tags_from_disk() {
    let state: TechTagsFile = std::fs::read_to_string(tech_tags_path())
        .ok()
        .and_then(|data| serde_json::from_str(&data).ok())
        .unwrap_or_default();
    apply(&state);
}

/// Fusionne des tags (ex : import de config) avec ceux déjà présents.
/// Doublons et entrées invalides ignorés. Un export sans ces champs
/// (ancienne version) ne change rien.
pub fn merge_tech_tags(custom: &[String], disabled: &[String]) -> Result<(), String> {
    if custom.is_empty() && disabled.is_empty() {
        return Ok(());
    }
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let previous = current_state();
    let mut next = previous.clone();
    next.custom.extend(custom.iter().cloned());
    next.disabled.extend(disabled.iter().cloned());
    commit(previous, next).map(|_| ())
}

/// Remet les tags techniques à l'état d'usine : aucun personnalisé, aucun intégré désactivé.
pub fn reset_tech_tags() -> Result<(), String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let previous = current_state();
    commit(previous, TechTagsFile::default()).map(|_| ())
}

#[derive(Serialize)]
pub struct TechTags {
    /// Liste intégrée (noms d'origine, avec doublons de casse éventuels).
    pub builtin: Vec<String>,
    /// Tags ajoutés par l'utilisateur.
    pub custom: Vec<String>,
    /// Tags intégrés désactivés (clés en minuscules).
    pub disabled: Vec<String>,
}

#[tauri::command]
pub fn get_tech_tags() -> TechTags {
    TechTags {
        builtin: rx::BUILTIN_TECH_TAG_NAMES.iter().chain(rx::TAIL_TECH_TAG_NAMES).map(|s| s.to_string()).collect(),
        custom: rx::custom_tech_tag_names(),
        disabled: rx::disabled_tech_tag_names(),
    }
}

/// Ajoute un tag personnalisé. Retourne la liste à jour.
#[tauri::command]
pub fn add_custom_tech_tag(name: String) -> Result<Vec<String>, String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let name = rx::normalize_tech_tag(&name)?;
    if rx::is_builtin_tech_tag(&name) && !rx::is_tail_tech_tag(&name) {
        return Err(format!(
            "« {name} » fait déjà partie des tags intégrés (réactivez-le dans la liste ci-dessous)."
        ));
    }
    if rx::is_tech_tag_known(&name) {
        return Err(format!("« {name} » est déjà dans la liste."));
    }
    let previous = current_state();
    let mut next = previous.clone();
    next.custom.push(name);
    Ok(commit(previous, next)?.custom)
}

/// Supprime un tag personnalisé (insensible à la casse).
/// Les tags intégrés ne se suppriment pas : on les désactive.
#[tauri::command]
pub fn remove_custom_tech_tag(name: String) -> Result<Vec<String>, String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let previous = current_state();
    let target = name.trim().to_lowercase();
    let mut next = previous.clone();
    next.custom.retain(|t| t.to_lowercase() != target);
    if next.custom.len() == previous.custom.len() {
        return Err(format!("« {} » n'est pas un tag personnalisé.", name.trim()));
    }
    Ok(commit(previous, next)?.custom)
}

/// Active ou désactive un tag intégré. Retourne la liste des désactivés.
#[tauri::command]
pub fn set_tech_tag_enabled(name: String, enabled: bool) -> Result<Vec<String>, String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if !rx::is_builtin_tech_tag(&name) {
        return Err(format!("« {} » n'est pas un tag intégré.", name.trim()));
    }
    let key = name.trim().to_lowercase();
    let previous = current_state();
    let mut next = previous.clone();
    next.disabled.retain(|t| *t != key);
    if !enabled {
        next.disabled.push(key);
    }
    Ok(commit(previous, next)?.disabled)
}