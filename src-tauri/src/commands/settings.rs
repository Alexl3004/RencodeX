//! Commandes liées à la configuration et aux préférences

use crate::models::{AppConfig, EncodingPrefs, Stats};
use crate::utils::{config_path, resolve_config};
use tauri::Emitter;

fn encoding_prefs_path() -> std::path::PathBuf {
    config_path()
        .parent()
        .unwrap_or_else(|| std::path::Path::new("."))
        .join("encoding_prefs.json")
}

#[tauri::command]
pub fn load_config() -> AppConfig {
    if let Ok(data) = std::fs::read_to_string(config_path()) {
        let mut cfg: AppConfig = match serde_json::from_str(&data) {
            Ok(c) => c,
            Err(e) => {
                // Ne pas échouer en silence : une config illisible apparaît
                // sinon comme « tous les champs vides » dans l'interface.
                eprintln!("[config] config.json illisible, valeurs par défaut utilisées : {e}");
                AppConfig::default()
            }
        };
        // S1 : le champ persiste chiffré (DPAPI) sur disque, préfixé
        // "dpapi:". On le déchiffre ici pour que le reste de l'appli
        // continue de manipuler le token en clair uniquement en mémoire.
        // Rétro-compatible : une ancienne valeur en clair (sans préfixe)
        // est renvoyée telle quelle par decrypt_secret.
        cfg.discord_bot_token = crate::crypto::decrypt_secret(&cfg.discord_bot_token);
        cfg.normalize_access();
        cfg
    } else {
        AppConfig::default()
    }
}

#[tauri::command]
pub fn save_config(config: AppConfig, app: tauri::AppHandle) -> Result<(), String> {
    let path = config_path();
    std::fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;

    // S1 : on ne sérialise jamais le token en clair. On chiffre une copie
    // juste avant écriture ; `config` (en mémoire, utilisée par le reste
    // de la commande / retournée à l'appelant) garde le token en clair.
    let mut on_disk = config.clone();
    // Whitelist : dédoublonnage + garde-fou (liste vide ⇒ restriction off).
    on_disk.normalize_access();
    on_disk.discord_bot_token = crate::crypto::encrypt_secret(&config.discord_bot_token);

    let json = serde_json::to_string_pretty(&on_disk).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())?;

    // S1 : on ne recopie plus le secret dans une variable d'environnement
    // du process — ce n'est pas nécessaire (le token est déjà disponible
    // en mémoire via AppConfig) et ça élargit inutilement la surface
    // d'exposition (dump mémoire, listing de process, etc.). L'env var
    // RENCODEX_DISCORD_TOKEN reste supportée en lecture (cf. resolve_config)
    // pour un usage CI/CD explicite défini par l'utilisateur.

    let _ = app.emit("config-saved", ());
    Ok(())
}

#[tauri::command]
pub fn load_encoding_prefs() -> EncodingPrefs {
    if let Ok(data) = std::fs::read_to_string(encoding_prefs_path()) {
        serde_json::from_str(&data).unwrap_or_default()
    } else {
        EncodingPrefs::default()
    }
}

#[tauri::command]
pub fn save_encoding_prefs(prefs: EncodingPrefs) -> Result<(), String> {
    let path = encoding_prefs_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(&prefs).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn load_stats() -> Stats {
    match crate::db::load_stats_from_db().await {
        Ok(s) => s,
        Err(e) => {
            eprintln!("[stats] Erreur lecture SQLite : {}", e);
            Stats::default()
        }
    }
}

/// Historique détaillé par fichier (taille, durée, temps d'encodage, CRF, preset, mode vidéo).
/// `limit` : 2000 par défaut, plafonné à 10 000.
#[tauri::command]
pub async fn load_encoded_files(
    limit: Option<u64>,
) -> Vec<crate::models::EncodedFileRow> {
    let limit = limit.unwrap_or(2000).clamp(1, 10_000);
    match crate::db::load_encoded_files_from_db(limit).await {
        Ok(rows) => rows,
        Err(e) => {
            eprintln!("[stats] Erreur lecture encoded_files : {}", e);
            Vec::new()
        }
    }
}

#[tauri::command]
pub async fn save_stats(stats: Stats) -> Result<(), String> {
    crate::db::save_stats_to_db(&stats).await.map_err(|e| e.to_string())
}

/// BUG-03 : réinitialisation réelle des statistiques (compteurs + sessions +
/// records), au lieu de se contenter d'écraser les compteurs avec des
/// tableaux vides via `save_stats` (ce qui laissait les anciennes lignes en
/// base et les faisait réapparaître au redémarrage).
#[tauri::command]
pub async fn reset_stats() -> Result<(), String> {
    crate::db::reset_stats_in_db().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_effective_config() -> serde_json::Value {
    let cfg = resolve_config(load_config());
    serde_json::json!({
        "ffmpeg_path": cfg.ffmpeg_path,
        "dark_mode": cfg.dark_mode,
        "discord_token_set": !cfg.discord_bot_token.is_empty(),
        "discord_log_channel_id": cfg.discord_log_channel_id,
        "discord_cmd_channel_id": cfg.discord_cmd_channel_id,
        "discord_enabled": cfg.discord_enabled,
        "discord_notify_start": cfg.discord_notify_start,
        "discord_notify_file_done": cfg.discord_notify_file_done,
        "discord_notify_summary": cfg.discord_notify_summary,
        "discord_notify_error": cfg.discord_notify_error,
        "discord_notify_progress": cfg.discord_notify_progress,
        "discord_progress_interval": cfg.discord_progress_interval,
    })
}

#[tauri::command]
pub fn get_discord_field_catalog() -> serde_json::Value {
    serde_json::to_value(crate::services::discord_fields::full_catalog()).unwrap_or_default()
}

#[tauri::command]
pub fn get_bot_status() -> serde_json::Value {
    let connected = crate::state::BOT_CONNECTED.load(std::sync::atomic::Ordering::Acquire);
    let name = crate::state::BOT_NAME
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    serde_json::json!({ "connected": connected, "name": name })
}

 #[tauri::command]
 pub fn stop_bot() {
     eprintln!("[Discord bot] Arrêt manuel demandé depuis l'UI.");
     let mut guard = crate::state::bot_token_slot().lock().unwrap();
     if let Some(old) = guard.take() {
         old.cancel();
     }
 }

#[tauri::command]
pub fn start_bot(
    config: crate::models::AppConfig,
    app: tauri::AppHandle,
) -> Result<(), String> {
    save_config(config, app)
}

/// Exporte les sessions d'encodage au format JSON ou CSV.
/// Le contenu est retourné sous forme de String ; c'est le frontend
/// qui ouvre le dialogue de sauvegarde natif et écrit le fichier.
#[tauri::command]
pub async fn export_sessions(format: String) -> Result<String, String> {
    let stats = crate::db::load_stats_from_db()
        .await
        .map_err(|e| e.to_string())?;

    match format.as_str() {
        "json" => serde_json::to_string_pretty(&stats.encode_sessions)
            .map_err(|e| e.to_string()),

        "csv" => {
            let mut out = String::from("date,files,ratio_pct,saved_mb,encode_secs\n");
            for s in &stats.encode_sessions {
                out.push_str(&format!(
                    "{},{},{:.2},{:.2},{:.1}\n",
                    s.date, s.files, s.ratio_pct, s.saved_mb, s.encode_secs
                ));
            }
            Ok(out)
        }

        _ => Err(format!("Format inconnu : {format}")),
    }
}
// ─── Export / Import de configuration ─────────────────────────────────────────

/// Structure d'export complète — tout ce qui est transportable entre machines.
/// Le token Discord est présent en clair pour permettre la synchronisation,
/// mais le frontend l'affichera masqué dans l'UI d'aperçu.
#[derive(serde::Serialize, serde::Deserialize)]
pub struct ConfigExport {
    /// Version du schéma — permet les migrations futures.
    pub schema_version: u32,
    /// Horodatage ISO-8601 de la création de l'export.
    pub exported_at: String,
    /// Config principale (chemins, Discord, layout…).
    pub app_config: crate::models::AppConfig,
    /// Préférences d'encodage (presets audio, ordre des tags…).
    pub encoding_prefs: crate::models::EncodingPrefs,
    /// Groupes de release personnalisés (absent des anciens exports).
    #[serde(default)]
    pub custom_groups: Vec<String>,
    /// Tags techniques personnalisés (absent des anciens exports).
    #[serde(default)]
    pub custom_tech_tags: Vec<String>,
    /// Tags techniques intégrés désactivés (absent des anciens exports).
    #[serde(default)]
    pub disabled_tech_tags: Vec<String>,
    /// Providers personnalisés (absent des anciens exports).
    #[serde(default)]
    pub custom_providers: Vec<String>,
    /// Providers intégrés désactivés (absent des anciens exports).
    #[serde(default)]
    pub disabled_providers: Vec<String>,
    /// Sources vidéo personnalisées (absent des anciens exports).
    #[serde(default)]
    pub custom_sources: Vec<crate::naming::regex::SourceDef>,
    /// Sources vidéo intégrées désactivées (absent des anciens exports).
    #[serde(default)]
    pub disabled_sources: Vec<String>,
    /// Alias ajoutés aux sources intégrées, clés = libellé en minuscules
    /// (absent des anciens exports).
    #[serde(default)]
    pub source_aliases: std::collections::BTreeMap<String, Vec<String>>,
}

/// Exporte la configuration complète sous forme de JSON transportable.
/// Retourne la chaîne JSON ; c'est le frontend qui déclenche le dialogue
/// de sauvegarde natif et écrit le fichier.
#[tauri::command]
pub fn export_config() -> Result<String, String> {
    let app_config     = load_config();
    let encoding_prefs = load_encoding_prefs();

    // Horodatage simple sans dépendance externe
    let exported_at = {
        use std::time::{SystemTime, UNIX_EPOCH};
        let secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        // Format ISO-8601 minimaliste (UTC)
        let s = secs;
        let (y, mo, d, h, mi, sec) = epoch_to_parts(s);
        format!("{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z", y, mo, d, h, mi, sec)
    };

    let export = ConfigExport {
        schema_version: 1,
        exported_at,
        app_config,
        encoding_prefs,
        custom_groups: crate::naming::regex::custom_group_names(),
        custom_tech_tags: crate::naming::regex::custom_tech_tag_names(),
        disabled_tech_tags: crate::naming::regex::disabled_tech_tag_names(),
        custom_providers: crate::naming::regex::custom_provider_names(),
        disabled_providers: crate::naming::regex::disabled_provider_names(),
        custom_sources: crate::naming::regex::custom_source_defs(),
        disabled_sources: crate::naming::regex::disabled_source_names(),
        source_aliases: crate::naming::regex::extra_alias_map(),
    };

    serde_json::to_string_pretty(&export).map_err(|e| e.to_string())
}

/// Importe une configuration depuis un JSON exporté.
/// Sauvegarde immédiatement les deux fichiers de config.
/// Le token Discord du payload est conservé tel quel.
#[tauri::command]
pub fn import_config(json: String, app: tauri::AppHandle) -> Result<(), String> {
    let export: ConfigExport = serde_json::from_str(&json)
        .map_err(|e| format!("JSON invalide : {e}"))?;

    if export.schema_version != 1 {
        return Err(format!(
            "Version de schéma non supportée : {} (attendu : 1)",
            export.schema_version
        ));
    }

    save_config(export.app_config, app).map_err(|e| format!("Erreur sauvegarde config : {e}"))?;
    save_encoding_prefs(export.encoding_prefs)
        .map_err(|e| format!("Erreur sauvegarde préférences : {e}"))?;
    // Fusion (et non remplacement) : un ancien export sans ce champ ne doit
    // pas effacer les groupes déjà saisis.
    crate::commands::groups::merge_custom_groups(&export.custom_groups)
        .map_err(|e| format!("Erreur sauvegarde groupes : {e}"))?;
    crate::commands::tech_tags::merge_tech_tags(&export.custom_tech_tags, &export.disabled_tech_tags)
        .map_err(|e| format!("Erreur sauvegarde tags techniques : {e}"))?;
    crate::commands::providers::merge_providers(&export.custom_providers, &export.disabled_providers)
        .map_err(|e| format!("Erreur sauvegarde providers : {e}"))?;
    crate::commands::sources::merge_sources(
        &export.custom_sources,
        &export.disabled_sources,
        &export.source_aliases,
    )
    .map_err(|e| format!("Erreur sauvegarde sources : {e}"))?;

    Ok(())
}

// ── Utilitaire : conversion timestamp Unix → (année, mois, jour, h, min, sec) ─

fn epoch_to_parts(secs: u64) -> (u32, u32, u32, u32, u32, u32) {
    let sec   = (secs % 60) as u32;
    let min   = ((secs / 60) % 60) as u32;
    let hour  = ((secs / 3600) % 24) as u32;
    let days  = secs / 86400;

    // Algorithme de Gregorian calendar (source : POSIX)
    let z = days + 719468;
    let era = z / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y   = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp  = (5 * doy + 2) / 153;
    let d   = doy - (153 * mp + 2) / 5 + 1;
    let m   = if mp < 10 { mp + 3 } else { mp - 9 };
    let y   = if m <= 2 { y + 1 } else { y };

    (y as u32, m as u32, d as u32, hour, min, sec)
}