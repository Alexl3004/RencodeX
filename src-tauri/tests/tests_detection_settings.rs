//! Tests — réglages de la détection distante (phase 2, lot 1) : activation, clé TMDB chiffrée, TTL.
//!
//! Le cycle est le même que celui du token Discord : clé en clair en mémoire, chiffrée (DPAPI) sur
//! disque, jamais exportée, jamais affichée par `Debug`. Les commandes Tauri (`load_config`,
//! `save_config`) dépendent d'un `AppHandle` et de chemins globaux : on teste ici les méthodes pures
//! de `AppConfig` / `DetectionConfig` qu'elles appellent, comme `tests_p1_settings.rs`.

use rencodex::models::{
    AppConfig, DetectionConfig, DETECTION_TTL_FOUND_DEFAULT_DAYS, DETECTION_TTL_FOUND_MAX_DAYS,
    DETECTION_TTL_MISS_DEFAULT_DAYS, DETECTION_TTL_MISS_MAX_DAYS,
};

const KEY: &str = "tmdb-key-0123456789abcdef";

fn with_detection(enabled: bool, key: &str) -> AppConfig {
    AppConfig {
        detection: Some(DetectionConfig { enabled, tmdb_api_key: key.into(), ..DetectionConfig::default() }),
        ..AppConfig::default()
    }
}

/// Reproduit `save_config` (chiffrement + conservation) puis `load_config` (déchiffrement).
fn save_then_load(cfg: &AppConfig, existing_on_disk: Option<&AppConfig>) -> (String, AppConfig) {
    let mut on_disk = cfg.clone();
    on_disk.detection = cfg.detection_for_disk(existing_on_disk);
    let json = serde_json::to_string_pretty(&on_disk).unwrap();
    let mut loaded: AppConfig = serde_json::from_str(&json).unwrap();
    loaded.open_detection_from_disk();
    (json, loaded)
}

// ── Valeurs d'usine ──────────────────────────────────────────────────────────

#[test]
fn defaults_are_opt_in_with_the_planned_ttl() {
    let d = DetectionConfig::default();
    assert!(!d.enabled);
    assert!(d.tmdb_api_key.is_empty());
    assert_eq!((d.ttl_found_days, d.ttl_miss_days), (90, 7));
    assert_eq!(DETECTION_TTL_FOUND_DEFAULT_DAYS, 90);
    assert_eq!(DETECTION_TTL_MISS_DEFAULT_DAYS, 7);
    assert!(!d.is_active());
    assert!(d.use_cache_when_disabled, "le cache local est lu par défaut, même détection désactivée");
}

#[test]
fn network_needs_both_the_switch_and_a_key() {
    let mut d = DetectionConfig { enabled: true, ..Default::default() };
    assert!(!d.is_active(), "activée sans clé");
    d.tmdb_api_key = "   ".into();
    assert!(!d.is_active(), "clé blanche");
    d.tmdb_api_key = KEY.into();
    assert!(d.is_active());
    d.enabled = false;
    assert!(!d.is_active(), "clé présente mais interrupteur coupé");
}

#[test]
fn ttl_and_key_are_normalized() {
    let mut d = DetectionConfig { ttl_found_days: 0, ttl_miss_days: 0, tmdb_api_key: format!("  {KEY}\n"), ..Default::default() };
    d.normalize();
    assert_eq!((d.ttl_found_days, d.ttl_miss_days), (1, 1));
    assert_eq!(d.tmdb_api_key, KEY);
    d.ttl_found_days = 99_999;
    d.ttl_miss_days = 99_999;
    d.normalize();
    assert_eq!((d.ttl_found_days, d.ttl_miss_days), (DETECTION_TTL_FOUND_MAX_DAYS, DETECTION_TTL_MISS_MAX_DAYS));
}

// ── Anciennes configs ────────────────────────────────────────────────────────

#[test]
fn config_without_detection_block_loads_with_defaults() {
    let mut cfg: AppConfig = serde_json::from_str(r#"{ "dark_mode": false }"#).expect("ancien config.json");
    assert!(cfg.detection.is_none());
    cfg.open_detection_from_disk();
    assert_eq!(cfg.detection, Some(DetectionConfig::default()));
}

#[test]
fn partial_detection_block_fills_missing_fields() {
    let mut cfg: AppConfig = serde_json::from_str(r#"{ "detection": { "enabled": true } }"#).unwrap();
    cfg.open_detection_from_disk();
    let d = cfg.detection.unwrap();
    assert!(d.enabled);
    assert_eq!((d.ttl_found_days, d.ttl_miss_days), (90, 7));
}

#[test]
fn absent_block_is_not_written_as_null() {
    let json = serde_json::to_string(&AppConfig::default()).unwrap();
    assert!(!json.contains("detection"), "{json}");
}

// ── Round-trip chiffré ───────────────────────────────────────────────────────

#[test]
fn key_is_encrypted_on_disk_and_restored_in_memory() {
    let cfg = with_detection(true, KEY);
    let (json, loaded) = save_then_load(&cfg, None);

    assert!(!json.contains(KEY), "clé API en clair dans config.json : {json}");
    assert!(json.contains("dpapi:"), "clé non chiffrée (préfixe dpapi: absent)");
    assert_eq!(loaded.detection, cfg.detection, "round-trip : clé et réglages identiques");
}

#[test]
fn key_and_discord_token_do_not_interfere() {
    let mut cfg = with_detection(true, KEY);
    cfg.discord_bot_token = "discord-secret".into();
    let mut on_disk = cfg.clone();
    on_disk.discord_bot_token = rencodex::crypto::seal_secret(&cfg.discord_bot_token, None);
    on_disk.detection = cfg.detection_for_disk(None);
    let json = serde_json::to_string(&on_disk).unwrap();
    assert!(!json.contains(KEY) && !json.contains("discord-secret"));
}

#[test]
fn legacy_plain_key_is_read_then_encrypted_on_next_save() {
    // Valeur sans préfixe (saisie à la main dans config.json) : lue telle quelle, chiffrée à l'écriture.
    let mut cfg: AppConfig = serde_json::from_str(&format!(r#"{{ "detection": {{ "tmdb_api_key": "{KEY}" }} }}"#)).unwrap();
    cfg.open_detection_from_disk();
    assert_eq!(cfg.detection.as_ref().unwrap().tmdb_api_key, KEY);
    let (json, _) = save_then_load(&cfg, None);
    assert!(!json.contains(KEY));
}

#[test]
fn save_without_detection_block_keeps_the_stored_one() {
    // Cas réel : `buildConfigPayload` (formulaire Discord / chemins) ne connaît pas `detection`.
    let stored = {
        let (json, _) = save_then_load(&with_detection(true, KEY), None);
        serde_json::from_str::<AppConfig>(&json).unwrap() // tel que sur disque (clé chiffrée)
    };
    let from_form = AppConfig { discord_enabled: true, detection: None, ..AppConfig::default() };

    let (json, loaded) = save_then_load(&from_form, Some(&stored));
    assert!(loaded.discord_enabled);
    let d = loaded.detection.expect("bloc conservé");
    assert!(d.enabled, "détection désactivée par un enregistrement qui ne la concerne pas");
    assert_eq!(d.tmdb_api_key, KEY, "clé API effacée par un enregistrement qui ne la concerne pas");
    assert!(!json.contains(KEY));
}

#[test]
fn explicit_empty_key_clears_it() {
    let stored = serde_json::from_str::<AppConfig>(&save_then_load(&with_detection(true, KEY), None).0).unwrap();
    let (_, loaded) = save_then_load(&with_detection(true, ""), Some(&stored));
    assert_eq!(loaded.detection.unwrap().tmdb_api_key, "");
}

// ── Export / import / reset ──────────────────────────────────────────────────

#[test]
fn export_never_contains_the_key_or_the_block() {
    let mut cfg = with_detection(true, KEY);
    cfg.discord_bot_token = "discord-secret".into();
    cfg.strip_secrets_for_export();
    let json = serde_json::to_string(&cfg).unwrap();
    assert!(!json.contains(KEY) && !json.contains("discord-secret") && !json.contains("detection"), "{json}");
}

#[test]
fn import_never_takes_the_key() {
    let mut current = with_detection(false, "local-key");
    let imported = with_detection(true, "leaked-key");
    current.apply_detection_settings_from(&imported);
    let d = current.detection.unwrap();
    assert!(d.enabled, "réglage importé");
    assert_eq!(d.tmdb_api_key, "local-key", "la clé de la machine doit survivre à l'import");
}

#[test]
fn import_without_detection_block_changes_nothing() {
    let mut current = with_detection(true, "local-key");
    let before = current.detection.clone();
    current.apply_detection_settings_from(&AppConfig::default());
    assert_eq!(current.detection, before);
}

#[test]
fn reset_restores_settings_but_keeps_the_key() {
    let mut current = AppConfig {
        detection: Some(DetectionConfig { enabled: true, tmdb_api_key: KEY.into(), ttl_found_days: 30, ttl_miss_days: 3, use_cache_when_disabled: false }),
        ..AppConfig::default()
    };
    let factory = AppConfig { detection: Some(DetectionConfig::default()), ..AppConfig::default() };
    current.apply_detection_settings_from(&factory);
    let d = current.detection.unwrap();
    assert!(!d.enabled);
    assert!(d.use_cache_when_disabled, "la réinitialisation rétablit la valeur d'usine");
    assert_eq!((d.ttl_found_days, d.ttl_miss_days), (90, 7));
    assert_eq!(d.tmdb_api_key, KEY, "la section `detection` ne touche pas la clé (section `detection_key`)");
}

// ── Journalisation ───────────────────────────────────────────────────────────

#[test]
fn debug_output_never_shows_the_key() {
    let cfg = with_detection(true, KEY);
    let dbg = format!("{:?} {:#?}", cfg.detection, cfg);
    assert!(!dbg.contains(KEY), "{dbg}");
    assert!(dbg.contains("redacted"));
}

#[test]
fn old_config_without_the_cache_option_defaults_to_on() {
    let d: DetectionConfig = serde_json::from_str(r#"{"enabled":true,"tmdb_api_key":"k","ttl_found_days":30,"ttl_miss_days":3}"#).unwrap();
    assert!(d.use_cache_when_disabled);
    let off: DetectionConfig = serde_json::from_str(r#"{"use_cache_when_disabled":false}"#).unwrap();
    assert!(!off.use_cache_when_disabled);
}
