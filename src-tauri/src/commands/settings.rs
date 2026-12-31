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
        // Idem pour la clé API de la détection distante (même cycle que le token Discord).
        cfg.open_detection_from_disk();
        // Idem pour la clé API et le mot de passe OpenSubtitles.
        cfg.open_opensubtitles_from_disk();
        cfg.normalize_access();
        // Migre d'anciens identifiants de champs Discord vers le catalogue actuel.
        crate::services::discord_fields::upgrade(&mut cfg.discord_fields, cfg.discord_fields_version);
        cfg.discord_fields_version = crate::services::discord_fields::CATALOG_VERSION;
        crate::services::discord_fields::normalize_all(&mut cfg.discord_fields);
        cfg
    } else {
        let mut cfg = AppConfig::default();
        cfg.open_detection_from_disk();
        cfg.open_opensubtitles_from_disk();
        cfg
    }
}

#[tauri::command]
pub fn save_config(config: AppConfig, app: tauri::AppHandle) -> Result<(), String> {
    let path = config_path();
    let parent = path
        .parent()
        .ok_or_else(|| format!("Chemin de configuration invalide (pas de dossier parent) : {}", path.display()))?;
    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;

    // S1 : on ne sérialise jamais le token en clair. On chiffre une copie
    // juste avant écriture ; `config` (en mémoire, utilisée par le reste
    // de la commande / retournée à l'appelant) garde le token en clair.
    let mut on_disk = config.clone();
    // Les listes de champs reçues viennent de `load_config`, déjà à jour (les formulaires n'envoient pas la version).
    on_disk.discord_fields_version = crate::services::discord_fields::CATALOG_VERSION;
    // Whitelist : dédoublonnage + garde-fou (liste vide ⇒ restriction off).
    on_disk.normalize_access();
    // Détection distante : clé chiffrée. Si l'appelant n'envoie pas le bloc `detection` (formulaires
    // qui reconstruisent la config champ par champ), on conserve celui du disque tel quel.
    let existing: Option<AppConfig> = std::fs::read_to_string(&path)
        .ok()
        .and_then(|d| serde_json::from_str(&d).ok());
    on_disk.discord_bot_token = crate::crypto::seal_secret(
        &config.discord_bot_token,
        existing.as_ref().map(|c| c.discord_bot_token.as_str()),
    );
    on_disk.detection = config.detection_for_disk(existing.as_ref());
    // OpenSubtitles : clé API et mot de passe chiffrés, même règle de conservation.
    on_disk.opensubtitles = config.opensubtitles_for_disk(existing.as_ref());

    let json = serde_json::to_string_pretty(&on_disk).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())?;

    // S1 : on ne recopie plus le secret dans une variable d'environnement
    // du process — ce n'est pas nécessaire (le token est déjà disponible
    // en mémoire via AppConfig) et ça élargit inutilement la surface
    // d'exposition (dump mémoire, listing de process, etc.). L'env var
    // RENCODEX_DISCORD_TOKEN reste supportée en lecture (cf. resolve_config)
    // pour un usage CI/CD explicite défini par l'utilisateur.

    let _ = app.emit("config-saved", ());
    // Jamais de secret en clair sur le disque : s'il n'a pas pu être chiffré, il n'est pas enregistré, et on le dit.
    if config.has_secrets() && !crate::crypto::can_protect() {
        return Err("Windows n'a pas pu chiffrer vos clés et jetons : ils n'ont pas été enregistrés. \
                    Les autres réglages le sont. Redémarrez Windows, puis saisissez-les à nouveau."
            .into());
    }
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

/// Réglages des notifications Windows natives : `(par fichier, fin de lot)`.
/// Relus sur disque à chaque appel (petit fichier) : un changement dans les paramètres
/// s'applique dès la notification suivante, sans état partagé à synchroniser.
pub fn native_notify_prefs() -> (bool, bool) {
    let p = load_encoding_prefs();
    (p.native_notify_file, p.native_notify_batch)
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

/// Clé d'une session (encodage ou extraction) : date ISO + nombre de fichiers.
#[derive(serde::Deserialize)]
pub struct SessionKey {
    pub date: String,
    pub files: u32,
}

/// Clé d'une ligne de l'historique par fichier : nom + horodatage de fin d'encodage.
#[derive(serde::Deserialize)]
pub struct EncodedFileKey {
    pub name: String,
    pub encoded_at: String,
}

/// Suppression définitive de sessions d'encodage choisies dans l'historique.
#[tauri::command]
pub async fn delete_encode_sessions(keys: Vec<SessionKey>) -> Result<u64, String> {
    let k: Vec<(String, u32)> = keys.into_iter().map(|s| (s.date, s.files)).collect();
    crate::db::delete_encode_sessions_in_db(&k).await.map_err(|e| e.to_string())
}

/// Suppression définitive de sessions d'extraction choisies dans l'historique.
#[tauri::command]
pub async fn delete_extract_sessions(keys: Vec<SessionKey>) -> Result<u64, String> {
    let k: Vec<(String, u32)> = keys.into_iter().map(|s| (s.date, s.files)).collect();
    crate::db::delete_extract_sessions_in_db(&k).await.map_err(|e| e.to_string())
}

/// Suppression définitive de lignes de l'historique par fichier.
#[tauri::command]
pub async fn delete_encoded_files(keys: Vec<EncodedFileKey>) -> Result<u64, String> {
    let k: Vec<(String, String)> = keys.into_iter().map(|f| (f.name, f.encoded_at)).collect();
    crate::db::delete_encoded_files_in_db(&k).await.map_err(|e| e.to_string())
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
     let mut guard = crate::state::bot_token_slot().lock().unwrap_or_else(|e| e.into_inner());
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

/// Version courante du schéma d'export.
/// - v1 : app_config + encoding_prefs + listes de nommage (presets audio /
///   d'encodage éventuellement injectés à la racine par le frontend).
/// - v2 : presets audio dans `encoding_prefs.audio_presets`, bloc `ui` ajouté par
///   le frontend (presets d'encodage, raccourcis, thème, apparence), token Discord
///   jamais exporté.
pub const CONFIG_SCHEMA_VERSION: u32 = 2;
/// Plus ancien schéma encore lisible à l'import.
pub const CONFIG_SCHEMA_MIN: u32 = 1;

/// Identifiants des sections de l'import gérées par le backend. Les sections
/// purement frontend (`audio_presets`, `encode_presets`, `shortcuts`, `appearance`)
/// sont appliquées par l'interface après l'appel à `import_config`.
pub mod section {
    pub const PATHS: &str = "paths";
    pub const DISCORD: &str = "discord";
    pub const INTERFACE: &str = "interface";
    pub const NAMING_ENCODING: &str = "naming_encoding";
    pub const LANGUAGES: &str = "languages";
    pub const GROUPS: &str = "groups";
    pub const TECH_TAGS: &str = "tech_tags";
    pub const PROVIDERS: &str = "providers";
    pub const SOURCES: &str = "sources";
    /// Uniquement pour `reset_config` : efface aussi le token Discord.
    /// Jamais utilisé à l'import (le token ne voyage pas).
    pub const DISCORD_TOKEN: &str = "discord_token";
    /// Réglages de la détection distante (activation, durées de cache), SANS la clé API.
    /// Pas encore exporté : l'export de cette section arrive avec le schéma v3.
    pub const DETECTION: &str = "detection";
    /// Uniquement pour `reset_config` : efface la clé API TMDB. Jamais utilisé à l'import.
    pub const DETECTION_KEY: &str = "detection_key";
    /// Réglages OpenSubtitles (activation, langues), SANS clé API, identifiant ni mot de passe.
    pub const OPENSUBTITLES: &str = "opensubtitles";
    /// Uniquement pour `reset_config` : efface clé API, identifiant et mot de passe OpenSubtitles. Jamais utilisé à l'import.
    pub const OPENSUBTITLES_SECRETS: &str = "opensubtitles_secrets";
}

/// Structure d'export — tout ce qui est transportable entre machines.
/// Le token Discord n'est JAMAIS écrit dans l'export (voir `export_config`).
#[derive(serde::Serialize, serde::Deserialize)]
pub struct ConfigExport {
    /// Version du schéma — permet les migrations futures.
    pub schema_version: u32,
    /// Horodatage ISO-8601 de la création de l'export.
    pub exported_at: String,
    /// Config principale (chemins, Discord, layout…). Token toujours vide.
    pub app_config: crate::models::AppConfig,
    /// Préférences d'encodage (presets audio, ordre des tags, langues…).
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

/// Exporte la configuration sous forme de JSON transportable.
/// Retourne la chaîne JSON ; c'est le frontend qui complète avec le bloc `ui`
/// (données stockées côté webview), déclenche le dialogue de sauvegarde natif
/// et écrit le fichier.
///
/// Sécurité : le token Discord est volontairement vidé — il ne sort jamais du
/// poste (il est chiffré DPAPI sur disque et ne doit pas se retrouver en clair
/// dans un fichier qu'on peut partager).
#[tauri::command]
pub fn export_config() -> Result<String, String> {
    let mut app_config = load_config();
    // Token Discord, bloc `detection` (clé TMDB comprise) ET bloc `opensubtitles` : rien de tout cela ne quitte le poste.
    app_config.strip_secrets_for_export();
    let encoding_prefs = load_encoding_prefs();

    // Horodatage simple sans dépendance externe
    let exported_at = {
        use std::time::{SystemTime, UNIX_EPOCH};
        let secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        // Format ISO-8601 minimaliste (UTC)
        let (y, mo, d, h, mi, sec) = epoch_to_parts(secs);
        format!("{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z", y, mo, d, h, mi, sec)
    };

    let export = ConfigExport {
        schema_version: CONFIG_SCHEMA_VERSION,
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

/// `true` si la section est demandée (`None` = toutes les sections backend).
fn wants(sections: &Option<Vec<String>>, id: &str) -> bool {
    match sections {
        None => true,
        Some(list) => list.iter().any(|s| s == id),
    }
}

/// Fusionne la config importée dans la config courante, section par section.
/// Le token Discord n'est JAMAIS repris du fichier (même un ancien export v1 qui
/// le contiendrait en clair) : celui de la machine est conservé.
fn merge_app_config(
    current: crate::models::AppConfig,
    imported: &crate::models::AppConfig,
    sections: &Option<Vec<String>>,
) -> crate::models::AppConfig {
    let mut cfg = current;

    if wants(sections, section::PATHS) {
        cfg.ffmpeg_path = imported.ffmpeg_path.clone();
        cfg.output_dir_presets = imported.output_dir_presets.clone();
        cfg.output_dir_history = imported.output_dir_history.clone();
        cfg.default_output_dir = imported.default_output_dir.clone();
    }

    if wants(sections, section::DISCORD) {
        // cfg.discord_bot_token : inchangé (voir doc de la fonction).
        cfg.discord_log_channel_id = imported.discord_log_channel_id.clone();
        cfg.discord_cmd_channel_id = imported.discord_cmd_channel_id.clone();
        cfg.discord_enabled = imported.discord_enabled;
        cfg.discord_encoding_off = imported.discord_encoding_off;
        cfg.discord_notify_start = imported.discord_notify_start;
        cfg.discord_notify_file_done = imported.discord_notify_file_done;
        cfg.discord_notify_summary = imported.discord_notify_summary;
        cfg.discord_notify_error = imported.discord_notify_error;
        cfg.discord_notify_progress = imported.discord_notify_progress;
        cfg.discord_progress_interval = imported.discord_progress_interval;
        cfg.discord_fields = imported.discord_fields.clone();
        crate::services::discord_fields::upgrade(&mut cfg.discord_fields, imported.discord_fields_version);
        cfg.discord_custom_notes = imported.discord_custom_notes.clone();
        cfg.discord_mention_user_id = imported.discord_mention_user_id.clone();
        cfg.discord_mention_role_id = imported.discord_mention_role_id.clone();
        cfg.discord_mention_on_error = imported.discord_mention_on_error;
        cfg.discord_mention_on_summary = imported.discord_mention_on_summary;
        cfg.allowed_user_ids = imported.allowed_user_ids.clone();
        cfg.restrict_access = imported.restrict_access;
    }

    if wants(sections, section::INTERFACE) {
        cfg.dark_mode = imported.dark_mode;
        cfg.nav_layout = imported.nav_layout.clone();
    }

    if wants(sections, section::DETECTION) {
        // La clé API de la machine est conservée ; un fichier sans bloc `detection` ne change rien.
        cfg.apply_detection_settings_from(imported);
    }

    if wants(sections, section::OPENSUBTITLES) {
        // Clé, identifiant et mot de passe de la machine conservés ; un fichier sans bloc ne change rien.
        cfg.apply_opensubtitles_settings_from(imported);
    }

    cfg
}

/// Fusionne les préférences d'encodage importées dans les courantes.
/// - `naming_encoding` : tout sauf langues, chemins et presets audio ;
/// - `languages` : ordre des langues, langues par défaut, mapping des tags ;
/// - `paths` : uniquement le chemin d'extraction personnalisé des sous-titres.
/// Les presets audio ne sont jamais touchés ici : le frontend les fusionne
/// (stratégie de conflit choisie par l'utilisateur) puis les sauvegarde.
fn merge_encoding_prefs(
    current: &EncodingPrefs,
    imported: &EncodingPrefs,
    sections: &Option<Vec<String>>,
) -> EncodingPrefs {
    let mut next = if wants(sections, section::NAMING_ENCODING) {
        imported.clone()
    } else {
        current.clone()
    };

    let lang_src = if wants(sections, section::LANGUAGES) { imported } else { current };
    next.lang_order = lang_src.lang_order.clone();
    next.default_audio_langs = lang_src.default_audio_langs.clone();
    next.default_sub_langs = lang_src.default_sub_langs.clone();
    next.default_sub_lang = lang_src.default_sub_lang.clone();
    next.lang_tag_mapping = lang_src.lang_tag_mapping.clone();

    let path_src = if wants(sections, section::PATHS) { imported } else { current };
    next.sub_extract_custom_path = path_src.sub_extract_custom_path.clone();

    next.audio_presets = current.audio_presets.clone();
    next
}

/// Importe une configuration depuis un JSON exporté (schémas 1 et 2).
///
/// `sections` : sections backend à appliquer (`None` = toutes). Une section absente
/// du fichier (ancien export) laisse les valeurs actuelles intactes pour les
/// listes de nommage (fusion, jamais d'effacement).
#[tauri::command]
pub fn import_config(
    json: String,
    sections: Option<Vec<String>>,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let export: ConfigExport = serde_json::from_str(&json)
        .map_err(|e| format!("JSON invalide : {e}"))?;

    if export.schema_version < CONFIG_SCHEMA_MIN {
        return Err(format!(
            "Version de schéma invalide : {}",
            export.schema_version
        ));
    }
    if export.schema_version > CONFIG_SCHEMA_VERSION {
        return Err(format!(
            "Ce fichier a été créé par une version plus récente de RencodeX (schéma {}, supporté : {}). Mettez l'application à jour.",
            export.schema_version, CONFIG_SCHEMA_VERSION
        ));
    }

    if wants(&sections, section::PATHS)
        || wants(&sections, section::DISCORD)
        || wants(&sections, section::INTERFACE)
    {
        let merged = merge_app_config(load_config(), &export.app_config, &sections);
        save_config(merged, app).map_err(|e| format!("Erreur sauvegarde config : {e}"))?;
    }

    if wants(&sections, section::NAMING_ENCODING)
        || wants(&sections, section::LANGUAGES)
        || wants(&sections, section::PATHS)
    {
        let merged = merge_encoding_prefs(&load_encoding_prefs(), &export.encoding_prefs, &sections);
        save_encoding_prefs(merged)
            .map_err(|e| format!("Erreur sauvegarde préférences : {e}"))?;
    }

    // Fusion (et non remplacement) : un ancien export sans ces champs ne doit
    // pas effacer les éléments déjà saisis.
    if wants(&sections, section::GROUPS) {
        crate::commands::groups::merge_custom_groups(&export.custom_groups)
            .map_err(|e| format!("Erreur sauvegarde groupes : {e}"))?;
    }
    if wants(&sections, section::TECH_TAGS) {
        crate::commands::tech_tags::merge_tech_tags(&export.custom_tech_tags, &export.disabled_tech_tags)
            .map_err(|e| format!("Erreur sauvegarde tags techniques : {e}"))?;
    }
    if wants(&sections, section::PROVIDERS) {
        crate::commands::providers::merge_providers(&export.custom_providers, &export.disabled_providers)
            .map_err(|e| format!("Erreur sauvegarde providers : {e}"))?;
    }
    if wants(&sections, section::SOURCES) {
        crate::commands::sources::merge_sources(
            &export.custom_sources,
            &export.disabled_sources,
            &export.source_aliases,
        )
        .map_err(|e| format!("Erreur sauvegarde sources : {e}"))?;
    }

    Ok(())
}

/// Remet à l'état d'usine les sections backend demandées (même identifiants
/// que l'import : `paths`, `discord`, `interface`, `groups`, `tech_tags`,
/// `providers`, `sources`, `detection`, plus `discord_token` / `detection_key` pour effacer
/// aussi le token Discord / la clé API TMDB).
///
/// Les réglages d'encodage / nommage / langues et les presets vivent en mémoire
/// côté interface (leurs valeurs d'usine complètes y sont définies) : le frontend
/// les réinitialise lui-même puis recharge. Ici, seules les sections qui n'ont de
/// valeur d'usine que dans le backend sont traitées.
///
/// Réutilise `merge_*` avec `AppConfig::default()` comme « fichier importé » :
/// une section demandée prend la valeur d'usine, le reste est conservé.
#[tauri::command]
pub fn reset_config(sections: Vec<String>, app: tauri::AppHandle) -> Result<(), String> {
    let sel = Some(sections);

    if wants(&sel, section::PATHS)
        || wants(&sel, section::DISCORD)
        || wants(&sel, section::INTERFACE)
        || wants(&sel, section::DISCORD_TOKEN)
        || wants(&sel, section::DETECTION)
        || wants(&sel, section::DETECTION_KEY)
        || wants(&sel, section::OPENSUBTITLES)
        || wants(&sel, section::OPENSUBTITLES_SECRETS)
    {
        // « Fichier importé » = valeurs d'usine, avec un bloc `detection` explicite (sinon la
        // section `detection` n'aurait rien à appliquer).
        let mut factory = AppConfig::default();
        factory.detection = Some(Default::default());
        factory.opensubtitles = Some(Default::default());
        let mut cfg = merge_app_config(load_config(), &factory, &sel);
        if wants(&sel, section::DISCORD_TOKEN) {
            cfg.discord_bot_token.clear();
        }
        if wants(&sel, section::DETECTION_KEY) {
            if let Some(d) = cfg.detection.as_mut() {
                d.tmdb_api_key.clear();
            }
        }
        if wants(&sel, section::OPENSUBTITLES_SECRETS) {
            if let Some(o) = cfg.opensubtitles.as_mut() {
                o.api_key = None;
                o.username = None;
                o.password = None;
            }
        }
        save_config(cfg, app).map_err(|e| format!("Erreur sauvegarde config : {e}"))?;
    }

    // Seul le chemin d'extraction personnalisé des sous-titres relève de « paths ».
    if wants(&sel, section::PATHS) {
        let only_paths = Some(vec![section::PATHS.to_string()]);
        let merged = merge_encoding_prefs(&load_encoding_prefs(), &EncodingPrefs::default(), &only_paths);
        save_encoding_prefs(merged).map_err(|e| format!("Erreur sauvegarde préférences : {e}"))?;
    }

    if wants(&sel, section::GROUPS) {
        crate::commands::groups::reset_custom_groups()
            .map_err(|e| format!("Erreur réinitialisation groupes : {e}"))?;
    }
    if wants(&sel, section::TECH_TAGS) {
        crate::commands::tech_tags::reset_tech_tags()
            .map_err(|e| format!("Erreur réinitialisation tags techniques : {e}"))?;
    }
    if wants(&sel, section::PROVIDERS) {
        crate::commands::providers::reset_providers()
            .map_err(|e| format!("Erreur réinitialisation providers : {e}"))?;
    }
    if wants(&sel, section::SOURCES) {
        crate::commands::sources::reset_sources()
            .map_err(|e| format!("Erreur réinitialisation sources : {e}"))?;
    }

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

#[cfg(test)]
mod config_transfer_tests {
    use super::*;
    use crate::models::{AppConfig, AudioPresetDef};

    fn only(ids: &[&str]) -> Option<Vec<String>> {
        Some(ids.iter().map(|s| s.to_string()).collect())
    }

    #[test]
    fn wants_none_means_everything() {
        assert!(wants(&None, "paths"));
        assert!(wants(&only(&["paths"]), "paths"));
        assert!(!wants(&only(&["paths"]), "discord"));
    }

    #[test]
    fn app_config_merge_never_takes_the_token() {
        let mut current = AppConfig::default();
        current.discord_bot_token = "local-secret".into();
        let mut imported = AppConfig::default();
        imported.discord_bot_token = "leaked-secret".into();
        imported.discord_log_channel_id = "123".into();

        let merged = merge_app_config(current, &imported, &None);
        assert_eq!(merged.discord_bot_token, "local-secret");
        assert_eq!(merged.discord_log_channel_id, "123");
    }

    #[test]
    fn legacy_config_with_inner_nav_layout_still_loads() {
        // Lot 7 : `inner_nav_layout` a disparu ; un ancien config.json qui le contient doit rester lisible.
        let json = r#"{ "nav_layout": "horizontal", "inner_nav_layout": "horizontal", "dark_mode": false }"#;
        let cfg: AppConfig = serde_json::from_str(json).expect("ancien config.json lisible");
        assert_eq!(cfg.nav_layout, "horizontal");
        assert!(!cfg.dark_mode);
        let out = serde_json::to_string(&cfg).unwrap();
        assert!(!out.contains("inner_nav_layout"));
    }

    #[test]
    fn reset_with_default_restores_section_and_keeps_token_and_others() {
        let mut current = AppConfig::default();
        current.discord_bot_token = "local-secret".into();
        current.ffmpeg_path = "D:\\ff\\ffmpeg.exe".into();
        current.discord_log_channel_id = "123".into();
        current.nav_layout = "horizontal".into();

        let merged = merge_app_config(current, &AppConfig::default(), &only(&["discord"]));
        assert_eq!(merged.discord_log_channel_id, "");
        assert_eq!(merged.discord_bot_token, "local-secret");
        assert_eq!(merged.ffmpeg_path, "D:\\ff\\ffmpeg.exe");
        assert_eq!(merged.nav_layout, "horizontal");
    }

    #[test]
    fn app_config_merge_respects_sections() {
        let current = AppConfig::default();
        let mut imported = AppConfig::default();
        imported.ffmpeg_path = "C:\\ffmpeg.exe".into();
        imported.discord_log_channel_id = "999".into();

        let merged = merge_app_config(current, &imported, &only(&["discord"]));
        assert_eq!(merged.discord_log_channel_id, "999");
        assert_ne!(merged.ffmpeg_path, "C:\\ffmpeg.exe");
    }

    #[test]
    fn prefs_merge_keeps_current_audio_presets_and_unselected_sections() {
        let mut current = EncodingPrefs::default();
        current.audio_presets = Some(vec![AudioPresetDef {
            id: "a".into(),
            label: "A".into(),
            rules: serde_json::json!({}),
        }]);
        current.sub_extract_custom_path = "D:\\subs".into();

        let mut imported = EncodingPrefs::default();
        imported.crf = 20;
        imported.audio_presets = None;
        imported.lang_order = vec!["jpn".into()];
        imported.sub_extract_custom_path = "E:\\other".into();

        let merged = merge_encoding_prefs(&current, &imported, &only(&["naming_encoding"]));
        assert_eq!(merged.crf, 20);
        assert_eq!(merged.audio_presets.as_ref().map(|v| v.len()), Some(1));
        assert_eq!(merged.sub_extract_custom_path, "D:\\subs");
        assert_eq!(merged.lang_order, current.lang_order);

        let merged = merge_encoding_prefs(&current, &imported, &only(&["languages", "paths"]));
        assert_eq!(merged.crf, current.crf);
        assert_eq!(merged.lang_order, vec!["jpn".to_string()]);
        assert_eq!(merged.sub_extract_custom_path, "E:\\other");
    }

    #[test]
    fn old_prefs_without_audio_presets_deserialize_as_unmigrated() {
        let p: EncodingPrefs = serde_json::from_str("{}").unwrap();
        assert!(p.audio_presets.is_none());
        assert!(p.naming_templates.is_empty());
    }
}
