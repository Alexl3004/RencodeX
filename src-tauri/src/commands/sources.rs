//! Gestion des sources vidéo (`WEB-DL`, `BluRay`, `Remux`…) : table intégrée,
//! alias ajoutés aux sources intégrées, sources personnalisées (libellé
//! normalisé + alias) et désactivation des sources intégrées.
//!
//! L'état est persisté dans `sources.json` (à côté de `config.json`) et appliqué
//! immédiatement au pipeline de nettoyage des noms
//! (`naming::regex::detect_source` / `strip_sources`). Sans fichier, le
//! comportement est celui d'origine (plus la source intégrée `Remux`).
//!
//! Toutes les commandes renvoient l'état complet ([`Sources`]).

use crate::naming::regex as rx;
use crate::utils::config_path;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Mutex;

/// Sérialise les cycles « lire → écrire sur disque → appliquer en mémoire ».
static WRITE_LOCK: Mutex<()> = Mutex::new(());

/// Contenu de `sources.json`.
#[derive(Serialize, Deserialize, Default, Clone)]
struct SourcesFile {
    /// Sources ajoutées par l'utilisateur.
    #[serde(default)]
    custom: Vec<rx::SourceDef>,
    /// Sources intégrées désactivées (libellés en minuscules).
    #[serde(default)]
    disabled: Vec<String>,
    /// Alias ajoutés aux sources intégrées (libellé en minuscules → alias).
    #[serde(default)]
    aliases: BTreeMap<String, Vec<String>>,
}

fn sources_path() -> PathBuf {
    config_path()
        .parent()
        .unwrap_or_else(|| std::path::Path::new("."))
        .join("sources.json")
}

fn current_state() -> SourcesFile {
    SourcesFile {
        custom: rx::custom_source_defs(),
        disabled: rx::disabled_source_names(),
        aliases: rx::extra_alias_map(),
    }
}

/// L'ordre compte : les alias des intégrées sont validés contre les sources
/// personnalisées déjà appliquées.
fn apply(state: &SourcesFile) {
    rx::set_custom_sources(&state.custom);
    rx::set_disabled_sources(&state.disabled);
    rx::set_extra_aliases(&state.aliases);
}

fn save_to_disk(state: &SourcesFile) -> Result<(), String> {
    let path = sources_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(state).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())
}

/// Applique `next` en mémoire puis sur disque ; en cas d'échec disque, revient
/// à `previous` (mémoire = disque).
fn commit(previous: SourcesFile, next: SourcesFile) -> Result<Sources, String> {
    apply(&next);
    let effective = current_state();
    if let Err(e) = save_to_disk(&effective) {
        apply(&previous);
        return Err(format!("Sauvegarde impossible : {e}"));
    }
    Ok(snapshot())
}

/// Charge `sources.json` et l'applique en mémoire.
/// À appeler une fois au démarrage. Fichier absent ou corrompu → défauts.
pub fn load_sources_from_disk() {
    let state: SourcesFile = std::fs::read_to_string(sources_path())
        .ok()
        .and_then(|data| serde_json::from_str(&data).ok())
        .unwrap_or_default();
    apply(&state);
}

/// Fusionne des sources (ex : import de config) avec celles déjà présentes.
/// Doublons et entrées invalides ignorés ; les alias d'une source personnalisée
/// déjà présente sont ajoutés à celle-ci. Un export sans ces champs
/// (ancienne version) ne change rien.
pub fn merge_sources(
    custom: &[rx::SourceDef],
    disabled: &[String],
    aliases: &BTreeMap<String, Vec<String>>,
) -> Result<(), String> {
    if custom.is_empty() && disabled.is_empty() && aliases.is_empty() {
        return Ok(());
    }
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let previous = current_state();
    let mut next = previous.clone();
    for def in custom {
        match next
            .custom
            .iter_mut()
            .find(|d| d.label.trim().eq_ignore_ascii_case(def.label.trim()))
        {
            Some(existing) => existing.aliases.extend(def.aliases.iter().cloned()),
            None => next.custom.push(def.clone()),
        }
    }
    next.disabled.extend(disabled.iter().cloned());
    for (label, list) in aliases {
        next.aliases
            .entry(label.trim().to_lowercase())
            .or_default()
            .extend(list.iter().cloned());
    }
    commit(previous, next).map(|_| ())
}

/// Remet les sources à l'état d'usine : aucune personnalisée, aucune intégrée
/// désactivée, aucun alias ajouté.
pub fn reset_sources() -> Result<(), String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let previous = current_state();
    commit(previous, SourcesFile::default()).map(|_| ())
}

// ── Vue pour l'UI ─────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct BuiltinSourceInfo {
    pub label: String,
    /// Graphies d'origine (lecture seule).
    pub aliases: Vec<String>,
    pub year_hint: bool,
}

#[derive(Serialize)]
pub struct Sources {
    /// Table intégrée, une entrée par libellé (BluRay et son alias `BD` fusionnés).
    pub builtin: Vec<BuiltinSourceInfo>,
    /// Sources personnalisées.
    pub custom: Vec<rx::SourceDef>,
    /// Libellés intégrés désactivés (minuscules).
    pub disabled: Vec<String>,
    /// Alias ajoutés aux sources intégrées (libellé en minuscules → alias).
    pub aliases: BTreeMap<String, Vec<String>>,
}

fn snapshot() -> Sources {
    let mut builtin: Vec<BuiltinSourceInfo> = Vec::new();
    for s in rx::BUILTIN_SOURCES {
        match builtin.iter_mut().find(|b| b.label == s.label) {
            Some(b) => {
                for a in s.aliases {
                    if !b.aliases.iter().any(|x| x == a) {
                        b.aliases.push(a.to_string());
                    }
                }
                b.year_hint |= s.year_hint;
            }
            None => builtin.push(BuiltinSourceInfo {
                label: s.label.to_string(),
                aliases: s.aliases.iter().map(|a| a.to_string()).collect(),
                year_hint: s.year_hint,
            }),
        }
    }
    Sources {
        builtin,
        custom: rx::custom_source_defs(),
        disabled: rx::disabled_source_names(),
        aliases: rx::extra_alias_map(),
    }
}

/// Normalise une liste d'alias pour la source `owner` (`None` = nouvelle source).
/// Erreur si un alias est invalide ou déjà utilisé par une autre source ;
/// les doublons internes et l'alias identique au libellé sont ignorés.
fn clean_aliases(owner: &str, raw: &[String]) -> Result<Vec<String>, String> {
    let mut out: Vec<String> = Vec::new();
    for a in raw {
        if a.trim().is_empty() {
            continue;
        }
        let alias = rx::normalize_source_alias(a)?;
        if let Some(other) = rx::source_owner(&alias, Some(owner)) {
            return Err(format!("L'alias « {alias} » est déjà utilisé par « {other} »."));
        }
        let dup = alias.eq_ignore_ascii_case(owner)
            || out.iter().any(|x| x.eq_ignore_ascii_case(&alias));
        if !dup {
            out.push(alias);
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn get_sources() -> Sources {
    snapshot()
}

/// Ajoute une source personnalisée (libellé de sortie + alias en entrée).
#[tauri::command]
pub fn add_custom_source(label: String, aliases: Vec<String>) -> Result<Sources, String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let label = rx::normalize_source_label(&label)?;
    if let Some(other) = rx::source_owner(&label, None) {
        return Err(if other.eq_ignore_ascii_case(&label) {
            format!("« {label} » existe déjà.")
        } else {
            format!("« {label} » est déjà utilisé comme alias de « {other} ».")
        });
    }
    let aliases = clean_aliases(&label, &aliases)?;
    let previous = current_state();
    let mut next = previous.clone();
    next.custom.push(rx::SourceDef { label, aliases });
    commit(previous, next)
}

/// Supprime une source personnalisée (insensible à la casse).
/// Les sources intégrées ne se suppriment pas : on les désactive.
#[tauri::command]
pub fn remove_custom_source(label: String) -> Result<Sources, String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let previous = current_state();
    let target = label.trim().to_lowercase();
    let mut next = previous.clone();
    next.custom.retain(|d| d.label.to_lowercase() != target);
    if next.custom.len() == previous.custom.len() {
        return Err(format!("« {} » n'est pas une source personnalisée.", label.trim()));
    }
    commit(previous, next)
}

/// Active ou désactive une source intégrée.
#[tauri::command]
pub fn set_source_enabled(label: String, enabled: bool) -> Result<Sources, String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if !rx::is_builtin_source(&label) {
        return Err(format!("« {} » n'est pas une source intégrée.", label.trim()));
    }
    let key = label.trim().to_lowercase();
    let previous = current_state();
    let mut next = previous.clone();
    next.disabled.retain(|t| *t != key);
    if !enabled {
        next.disabled.push(key);
    }
    commit(previous, next)
}

/// Remplace les alias ajoutés à une source (intégrée ou personnalisée).
/// Pour une intégrée, les graphies d'origine restent en lecture seule.
#[tauri::command]
pub fn set_source_aliases(label: String, aliases: Vec<String>) -> Result<Sources, String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let key = label.trim().to_lowercase();
    let previous = current_state();
    let mut next = previous.clone();
    if rx::is_builtin_source(&label) {
        let cleaned = clean_aliases(&key, &aliases)?;
        if cleaned.is_empty() {
            next.aliases.remove(&key);
        } else {
            next.aliases.insert(key, cleaned);
        }
    } else if let Some(def) = next.custom.iter_mut().find(|d| d.label.to_lowercase() == key) {
        def.aliases = clean_aliases(&def.label.clone(), &aliases)?;
    } else {
        return Err(format!("Source inconnue : « {} ».", label.trim()));
    }
    commit(previous, next)
}