//! Gestion des providers de streaming (`AMZN`, `NF`, `ATVP`, `HMAX`…) retirés
//! du titre lors de l'analyse d'un fichier : liste intégrée, providers
//! personnalisés ajoutés par l'utilisateur, et désactivation des sigles
//! intégrés.
//!
//! L'état est persisté dans `providers.json` (à côté de `config.json`) et
//! appliqué immédiatement au pipeline de nettoyage des noms
//! (`naming::regex::strip_providers` / `detect_provider`). Sans fichier, le
//! comportement est strictement celui d'origine : tous les sigles intégrés
//! actifs, aucun ajout.

use crate::naming::regex as rx;
use crate::utils::config_path;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;

/// Sérialise les cycles « lire → écrire sur disque → appliquer en mémoire ».
static WRITE_LOCK: Mutex<()> = Mutex::new(());

/// Contenu de `providers.json`.
#[derive(Serialize, Deserialize, Default, Clone)]
struct ProvidersFile {
    /// Providers ajoutés par l'utilisateur.
    #[serde(default)]
    custom: Vec<String>,
    /// Sigles intégrés désactivés (clés en minuscules).
    #[serde(default)]
    disabled: Vec<String>,
}

fn providers_path() -> PathBuf {
    config_path()
        .parent()
        .unwrap_or_else(|| std::path::Path::new("."))
        .join("providers.json")
}

fn current_state() -> ProvidersFile {
    ProvidersFile {
        custom: rx::custom_provider_names(),
        disabled: rx::disabled_provider_names(),
    }
}

fn apply(state: &ProvidersFile) {
    rx::set_custom_providers(&state.custom);
    rx::set_disabled_providers(&state.disabled);
}

fn save_to_disk(state: &ProvidersFile) -> Result<(), String> {
    let path = providers_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(state).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())
}

/// Applique `next` en mémoire puis sur disque ; en cas d'échec disque, revient
/// à `previous` (mémoire = disque). Retourne l'état effectif après filtrage.
fn commit(previous: ProvidersFile, next: ProvidersFile) -> Result<ProvidersFile, String> {
    apply(&next);
    let effective = current_state();
    if let Err(e) = save_to_disk(&effective) {
        apply(&previous);
        return Err(format!("Sauvegarde impossible : {e}"));
    }
    Ok(effective)
}

/// Charge `providers.json` et l'applique en mémoire.
/// À appeler une fois au démarrage. Fichier absent ou corrompu → défauts.
pub fn load_providers_from_disk() {
    let state: ProvidersFile = std::fs::read_to_string(providers_path())
        .ok()
        .and_then(|data| serde_json::from_str(&data).ok())
        .unwrap_or_default();
    apply(&state);
}

/// Fusionne des providers (ex : import de config) avec ceux déjà présents.
/// Doublons et entrées invalides ignorés. Un export sans ces champs
/// (ancienne version) ne change rien.
pub fn merge_providers(custom: &[String], disabled: &[String]) -> Result<(), String> {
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

/// Remet les providers à l'état d'usine : aucun personnalisé, aucun intégré désactivé.
pub fn reset_providers() -> Result<(), String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let previous = current_state();
    commit(previous, ProvidersFile::default()).map(|_| ())
}

#[derive(Serialize)]
pub struct Providers {
    /// Liste intégrée (sigles d'origine).
    pub builtin: Vec<String>,
    /// Providers ajoutés par l'utilisateur.
    pub custom: Vec<String>,
    /// Sigles intégrés désactivés (clés en minuscules).
    pub disabled: Vec<String>,
}

#[tauri::command]
pub fn get_providers() -> Providers {
    Providers {
        builtin: rx::BUILTIN_PROVIDER_NAMES.iter().chain(rx::TAIL_PROVIDER_NAMES).map(|s| s.to_string()).collect(),
        custom: rx::custom_provider_names(),
        disabled: rx::disabled_provider_names(),
    }
}

/// Ajoute un provider personnalisé. Retourne la liste à jour.
#[tauri::command]
pub fn add_custom_provider(name: String) -> Result<Vec<String>, String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let name = rx::normalize_provider(&name)?;
    if rx::is_builtin_provider(&name) && !rx::is_tail_provider(&name) {
        return Err(format!(
            "« {name} » fait déjà partie des providers intégrés (réactivez-le dans la liste ci-dessous)."
        ));
    }
    if rx::is_provider_known(&name) {
        return Err(format!("« {name} » est déjà dans la liste."));
    }
    let previous = current_state();
    let mut next = previous.clone();
    next.custom.push(name);
    Ok(commit(previous, next)?.custom)
}

/// Supprime un provider personnalisé (insensible à la casse).
/// Les providers intégrés ne se suppriment pas : on les désactive.
#[tauri::command]
pub fn remove_custom_provider(name: String) -> Result<Vec<String>, String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let previous = current_state();
    let target = name.trim().to_lowercase();
    let mut next = previous.clone();
    next.custom.retain(|t| t.to_lowercase() != target);
    if next.custom.len() == previous.custom.len() {
        return Err(format!("« {} » n'est pas un provider personnalisé.", name.trim()));
    }
    Ok(commit(previous, next)?.custom)
}

/// Active ou désactive un provider intégré. Retourne la liste des désactivés.
#[tauri::command]
pub fn set_provider_enabled(name: String, enabled: bool) -> Result<Vec<String>, String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if !rx::is_builtin_provider(&name) {
        return Err(format!("« {} » n'est pas un provider intégré.", name.trim()));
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
