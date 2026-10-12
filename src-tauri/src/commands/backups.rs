//! Sauvegardes automatiques de la configuration.
//!
//! Le frontend construit le JSON complet (même format que l'export manuel, token
//! Discord exclu) et le confie à `save_config_backup`. Les fichiers vivent dans
//! `<dossier de config>/RenCodeX/backups/` :
//!
//!   rencodex-backup-YYYYMMDD-HHMMSS-<raison>.json
//!
//! Raisons : `auto` (périodique), `pre-import`, `pre-reset` (filets de sécurité
//! avant une action destructive). Rotation : 5 fichiers conservés par groupe —
//! `auto` d'un côté, `pre-*` de l'autre — pour que les sauvegardes périodiques
//! ne chassent jamais le filet de sécurité d'un import ou d'une réinitialisation.

use serde::Serialize;
use std::path::{Path, PathBuf};

const PREFIX: &str = "rencodex-backup-";
const EXT: &str = ".json";
const KEEP_PER_GROUP: usize = 5;
const MAX_BYTES: usize = 20 * 1024 * 1024;
const REASONS: [&str; 3] = ["auto", "pre-import", "pre-reset"];

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub name: String,
    pub path: String,
    pub reason: String,
    /// Date de dernière modification, en millisecondes depuis l'epoch.
    pub created_at: u64,
    pub size: u64,
}

pub fn backups_dir() -> PathBuf {
    crate::utils::config_path()
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("backups")
}

/// `"20261012-194700"`, `"auto"` à partir d'un nom de fichier de sauvegarde.
fn parse_name(name: &str) -> Option<(String, String)> {
    let rest = name.strip_prefix(PREFIX)?.strip_suffix(EXT)?;
    let (date, rest) = rest.split_once('-')?;
    let (time, reason) = rest.split_once('-')?;
    let digits = |s: &str, n: usize| s.len() == n && s.bytes().all(|b| b.is_ascii_digit());
    if !digits(date, 8) || !digits(time, 6) || !REASONS.contains(&reason) {
        return None;
    }
    Some((format!("{date}-{time}"), reason.to_string()))
}

/// Groupe de rotation d'une raison.
fn group_of(reason: &str) -> &'static str {
    if reason == "auto" { "auto" } else { "safety" }
}

/// Sauvegardes présentes dans `dir`, de la plus récente à la plus ancienne.
fn list_in(dir: &Path) -> Vec<BackupInfo> {
    let Ok(rd) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut items: Vec<(String, BackupInfo)> = rd
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let (stamp, reason) = parse_name(&name)?;
            let meta = e.metadata().ok()?;
            if !meta.is_file() {
                return None;
            }
            let created_at = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            Some((
                stamp,
                BackupInfo {
                    path: e.path().display().to_string(),
                    name,
                    reason,
                    created_at,
                    size: meta.len(),
                },
            ))
        })
        .collect();
    items.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.name.cmp(&a.1.name)));
    items.into_iter().map(|(_, i)| i).collect()
}

/// Supprime les sauvegardes au-delà de `KEEP_PER_GROUP` dans chaque groupe.
fn rotate(dir: &Path) {
    let mut kept_auto = 0usize;
    let mut kept_safety = 0usize;
    for b in list_in(dir) {
        let counter = if group_of(&b.reason) == "auto" { &mut kept_auto } else { &mut kept_safety };
        *counter += 1;
        if *counter > KEEP_PER_GROUP {
            let _ = std::fs::remove_file(&b.path);
        }
    }
}

/// Écrit une sauvegarde dans `dir` (écriture atomique) puis applique la rotation.
fn write_backup_in(dir: &Path, json: &str, reason: &str, stamp: &str) -> Result<PathBuf, String> {
    if !REASONS.contains(&reason) {
        return Err(format!("Raison de sauvegarde inconnue : {reason}"));
    }
    if json.len() > MAX_BYTES {
        return Err("Sauvegarde trop volumineuse".into());
    }
    serde_json::from_str::<serde_json::Value>(json)
        .map_err(|e| format!("JSON de sauvegarde invalide : {e}"))?;

    std::fs::create_dir_all(dir)
        .map_err(|e| format!("Création du dossier de sauvegarde impossible : {e}"))?;

    let final_path = dir.join(format!("{PREFIX}{stamp}-{reason}{EXT}"));
    let tmp_path = dir.join(format!("{PREFIX}{stamp}-{reason}.tmp"));
    std::fs::write(&tmp_path, json).map_err(|e| format!("Écriture de la sauvegarde : {e}"))?;
    if let Err(e) = std::fs::rename(&tmp_path, &final_path) {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(format!("Finalisation de la sauvegarde : {e}"));
    }

    rotate(dir);
    Ok(final_path)
}

/// Enregistre une sauvegarde de configuration. Retourne le chemin du fichier.
#[tauri::command]
pub fn save_config_backup(json: String, reason: String) -> Result<String, String> {
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    write_backup_in(&backups_dir(), &json, &reason, &stamp).map(|p| p.display().to_string())
}

/// Liste les sauvegardes (plus récentes d'abord).
#[tauri::command]
pub fn list_config_backups() -> Vec<BackupInfo> {
    list_in(&backups_dir())
}

/// Chemin du dossier des sauvegardes (créé au besoin) — sert de dossier de départ
/// au sélecteur de fichier de l'import.
#[tauri::command]
pub fn get_backups_dir() -> String {
    let dir = backups_dir();
    let _ = std::fs::create_dir_all(&dir);
    dir.display().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    const JSON: &str = r#"{"schema_version":2}"#;

    fn stamp(n: u32) -> String {
        format!("20260101-{:06}", n)
    }

    #[test]
    fn parse_name_accepte_les_trois_raisons_et_rejette_le_reste() {
        assert_eq!(
            parse_name("rencodex-backup-20261012-194700-auto.json"),
            Some(("20261012-194700".into(), "auto".into()))
        );
        assert!(parse_name("rencodex-backup-20261012-194700-pre-import.json").is_some());
        assert!(parse_name("rencodex-backup-20261012-194700-pre-reset.json").is_some());
        assert!(parse_name("rencodex-backup-20261012-194700-autre.json").is_none());
        assert!(parse_name("rencodex-backup-2026-194700-auto.json").is_none());
        assert!(parse_name("config.json").is_none());
        assert!(parse_name("rencodex-backup-20261012-194700-auto.tmp").is_none());
    }

    #[test]
    fn ecrit_un_fichier_et_le_liste() {
        let dir = tempfile::tempdir().unwrap();
        let p = write_backup_in(dir.path(), JSON, "pre-import", &stamp(1)).unwrap();
        assert!(p.exists());
        let list = list_in(dir.path());
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].reason, "pre-import");
        assert!(list[0].size > 0);
        // Pas de fichier temporaire résiduel.
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn rotation_garde_les_5_plus_recentes_par_groupe() {
        let dir = tempfile::tempdir().unwrap();
        for n in 1..=8 {
            write_backup_in(dir.path(), JSON, "auto", &stamp(n)).unwrap();
        }
        let auto: Vec<_> = list_in(dir.path());
        assert_eq!(auto.len(), 5);
        assert!(auto[0].name.contains(&stamp(8)));
        assert!(auto[4].name.contains(&stamp(4)));
    }

    #[test]
    fn les_sauvegardes_auto_ne_chassent_pas_les_filets_de_securite() {
        let dir = tempfile::tempdir().unwrap();
        write_backup_in(dir.path(), JSON, "pre-import", &stamp(1)).unwrap();
        write_backup_in(dir.path(), JSON, "pre-reset", &stamp(2)).unwrap();
        for n in 10..=20 {
            write_backup_in(dir.path(), JSON, "auto", &stamp(n)).unwrap();
        }
        let list = list_in(dir.path());
        assert_eq!(list.iter().filter(|b| b.reason == "auto").count(), 5);
        assert_eq!(list.iter().filter(|b| b.reason != "auto").count(), 2);
    }

    #[test]
    fn les_filets_de_securite_sont_aussi_limites_a_5() {
        let dir = tempfile::tempdir().unwrap();
        for n in 1..=4 {
            write_backup_in(dir.path(), JSON, "pre-import", &stamp(n)).unwrap();
            write_backup_in(dir.path(), JSON, "pre-reset", &stamp(n + 100)).unwrap();
        }
        let list = list_in(dir.path());
        assert_eq!(list.len(), 5);
        // Les plus récentes (pre-reset 101..104) passent devant.
        assert!(list[0].name.contains(&stamp(104)));
    }

    #[test]
    fn refuse_raison_inconnue_json_invalide_et_fichiers_etrangers_ignores() {
        let dir = tempfile::tempdir().unwrap();
        assert!(write_backup_in(dir.path(), JSON, "../evil", &stamp(1)).is_err());
        assert!(write_backup_in(dir.path(), "pas du json", "auto", &stamp(1)).is_err());
        std::fs::write(dir.path().join("notes.txt"), "x").unwrap();
        assert!(list_in(dir.path()).is_empty());
        rotate(dir.path());
        assert!(dir.path().join("notes.txt").exists());
    }

    #[test]
    fn dossier_absent_donne_liste_vide() {
        let dir = tempfile::tempdir().unwrap();
        assert!(list_in(&dir.path().join("nope")).is_empty());
    }
}
