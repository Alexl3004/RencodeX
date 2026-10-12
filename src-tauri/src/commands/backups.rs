//! Sauvegardes automatiques de la configuration.
//!
//! Le frontend construit le JSON complet (même format que l'export manuel, token
//! Discord exclu) et le confie à `save_config_backup`. Les fichiers vivent dans
//! `<dossier de config>/RenCodeX/backups/` :
//!
//!   rencodex-backup-YYYYMMDD-HHMMSS-<raison>.json
//!
//! Raisons : `auto` (périodique), `manual` (bouton « Sauvegarder maintenant »),
//! `pre-import`, `pre-reset` (filets de sécurité avant une action destructive).
//! Rotation : 5 fichiers conservés par groupe — `auto`, `manual` et `pre-*` — pour
//! que les sauvegardes périodiques ne chassent jamais une sauvegarde manuelle ni le
//! filet de sécurité d'un import ou d'une réinitialisation.
//!
//! Les réglages (activation, fréquence) vivent dans `backup_settings.json`, à côté de
//! `config.json` : ils survivent à une réinitialisation et ne voyagent pas dans les exports.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

const PREFIX: &str = "rencodex-backup-";
const EXT: &str = ".json";
const KEEP_PER_GROUP: usize = 5;
const MAX_BYTES: usize = 20 * 1024 * 1024;
const REASONS: [&str; 4] = ["auto", "manual", "pre-import", "pre-reset"];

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
    match reason {
        "auto" => "auto",
        "manual" => "manual",
        _ => "safety",
    }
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
    let mut kept: std::collections::HashMap<&'static str, usize> = std::collections::HashMap::new();
    for b in list_in(dir) {
        let n = kept.entry(group_of(&b.reason)).or_insert(0);
        *n += 1;
        if *n > KEEP_PER_GROUP {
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

/// Lit le contenu d'une sauvegarde par son nom (validé : aucun chemin accepté).
fn read_in(dir: &Path, name: &str) -> Result<String, String> {
    parse_name(name).ok_or_else(|| "Nom de sauvegarde invalide.".to_string())?;
    std::fs::read_to_string(dir.join(name)).map_err(|e| format!("Lecture de la sauvegarde impossible : {e}"))
}

fn delete_in(dir: &Path, name: &str) -> Result<(), String> {
    parse_name(name).ok_or_else(|| "Nom de sauvegarde invalide.".to_string())?;
    std::fs::remove_file(dir.join(name)).map_err(|e| format!("Suppression impossible : {e}"))
}

/// Contenu JSON d'une sauvegarde (à passer au flux d'import du frontend).
#[tauri::command]
pub fn read_config_backup(name: String) -> Result<String, String> {
    read_in(&backups_dir(), &name)
}

#[tauri::command]
pub fn delete_config_backup(name: String) -> Result<(), String> {
    delete_in(&backups_dir(), &name)
}

// ── Réglages ──────────────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct BackupSettings {
    /// Sauvegardes périodiques activées (les sauvegardes avant import/reset restent toujours actives).
    pub enabled: bool,
    /// Délai minimal entre deux sauvegardes automatiques, en heures (1 à 720).
    pub interval_hours: u32,
}

impl Default for BackupSettings {
    fn default() -> Self {
        Self { enabled: true, interval_hours: 24 }
    }
}

impl BackupSettings {
    fn sanitized(mut self) -> Self {
        self.interval_hours = self.interval_hours.clamp(1, 720);
        self
    }
}

fn settings_path() -> PathBuf {
    crate::utils::config_path()
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("backup_settings.json")
}

/// Réglages lus dans `path` ; valeurs par défaut si le fichier manque ou est illisible.
fn load_settings_from(path: &Path) -> BackupSettings {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<BackupSettings>(&raw).ok())
        .unwrap_or_default()
        .sanitized()
}

fn save_settings_to(path: &Path, s: &BackupSettings) -> Result<BackupSettings, String> {
    let s = s.clone().sanitized();
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(&s).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| format!("Enregistrement des réglages impossible : {e}"))?;
    Ok(s)
}

#[tauri::command]
pub fn get_backup_settings() -> BackupSettings {
    load_settings_from(&settings_path())
}

#[tauri::command]
pub fn set_backup_settings(settings: BackupSettings) -> Result<BackupSettings, String> {
    save_settings_to(&settings_path(), &settings)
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

    #[test]
    fn parse_name_accepte_manual() {
        assert!(parse_name("rencodex-backup-20261012-194700-manual.json").is_some());
    }

    #[test]
    fn les_sauvegardes_manuelles_ont_leur_propre_rotation() {
        let dir = tempfile::tempdir().unwrap();
        write_backup_in(dir.path(), JSON, "manual", &stamp(1)).unwrap();
        for n in 10..=20 {
            write_backup_in(dir.path(), JSON, "auto", &stamp(n)).unwrap();
            write_backup_in(dir.path(), JSON, "pre-reset", &stamp(n + 100)).unwrap();
        }
        let list = list_in(dir.path());
        assert_eq!(list.iter().filter(|b| b.reason == "manual").count(), 1);
        assert_eq!(list.iter().filter(|b| b.reason == "auto").count(), 5);
        assert_eq!(list.iter().filter(|b| b.reason == "pre-reset").count(), 5);
    }

    #[test]
    fn lecture_et_suppression_par_nom() {
        let dir = tempfile::tempdir().unwrap();
        let p = write_backup_in(dir.path(), JSON, "manual", &stamp(1)).unwrap();
        let name = p.file_name().unwrap().to_string_lossy().into_owned();
        assert_eq!(read_in(dir.path(), &name).unwrap(), JSON);
        delete_in(dir.path(), &name).unwrap();
        assert!(!p.exists());
        assert!(read_in(dir.path(), &name).is_err());
    }

    #[test]
    fn lecture_et_suppression_refusent_les_noms_hors_format() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("secret.txt"), "x").unwrap();
        for bad in ["../secret.txt", "secret.txt", "..\\x.json", "rencodex-backup-20261012-194700-auto.json/../../x", ""] {
            assert!(read_in(dir.path(), bad).is_err(), "lecture acceptée : {bad}");
            assert!(delete_in(dir.path(), bad).is_err(), "suppression acceptée : {bad}");
        }
        assert!(dir.path().join("secret.txt").exists());
    }

    #[test]
    fn reglages_par_defaut_si_fichier_absent_ou_corrompu() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("backup_settings.json");
        assert_eq!(load_settings_from(&p), BackupSettings::default());
        std::fs::write(&p, "{ pas du json").unwrap();
        assert_eq!(load_settings_from(&p), BackupSettings::default());
    }

    #[test]
    fn reglages_aller_retour_et_bornes() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("sub").join("backup_settings.json");
        let saved = save_settings_to(&p, &BackupSettings { enabled: false, interval_hours: 168 }).unwrap();
        assert_eq!(saved, BackupSettings { enabled: false, interval_hours: 168 });
        assert_eq!(load_settings_from(&p), saved);

        let low = save_settings_to(&p, &BackupSettings { enabled: true, interval_hours: 0 }).unwrap();
        assert_eq!(low.interval_hours, 1);
        let high = save_settings_to(&p, &BackupSettings { enabled: true, interval_hours: 99_999 }).unwrap();
        assert_eq!(high.interval_hours, 720);
    }

    #[test]
    fn reglages_partiels_completes_par_les_valeurs_par_defaut() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("backup_settings.json");
        std::fs::write(&p, r#"{"enabled":false}"#).unwrap();
        assert_eq!(load_settings_from(&p), BackupSettings { enabled: false, interval_hours: 24 });
    }
}
