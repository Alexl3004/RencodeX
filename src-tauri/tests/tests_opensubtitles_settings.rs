//! Tests — réglages OpenSubtitles (phase 1, partie 1a) : secrets chiffrés sur disque, jamais exportés,
//! jamais affichés par `Debug`, reset par section.
//!
//! Même approche que `tests_detection_settings.rs` : méthodes pures de `AppConfig` / `OpenSubtitlesConfig`.
//! ⚠ Hors Windows, DPAPI est une identité (le blob est le clair en base64) : le préfixe `dpapi:` est
//! vérifié partout, le vrai chiffrement seulement sous Windows.

use rencodex::commands::settings::ConfigExport;
use rencodex::models::{AppConfig, EncodingPrefs, OpenSubtitlesConfig};

const KEY: &str = "os-api-key-0123456789";
const PASS: &str = "s3cret-pass-word";
const USER: &str = "alice";

fn secret_cfg() -> OpenSubtitlesConfig {
    OpenSubtitlesConfig {
        enabled: true,
        api_key: Some(KEY.into()),
        username: Some(USER.into()),
        password: Some(PASS.into()),
        preferred_languages: vec!["fr".into(), "en".into()],
    }
}

fn with_os(o: OpenSubtitlesConfig) -> AppConfig {
    AppConfig { opensubtitles: Some(o), ..AppConfig::default() }
}

/// Reproduit `save_config` (chiffrement + conservation) puis `load_config` (déchiffrement).
fn save_then_load(cfg: &AppConfig, existing_on_disk: Option<&AppConfig>) -> (String, AppConfig) {
    let mut on_disk = cfg.clone();
    on_disk.opensubtitles = cfg.opensubtitles_for_disk(existing_on_disk);
    let json = serde_json::to_string_pretty(&on_disk).unwrap();
    let mut loaded: AppConfig = serde_json::from_str(&json).unwrap();
    loaded.open_opensubtitles_from_disk();
    (json, loaded)
}

#[test]
fn defaults_are_opt_in_with_french() {
    let d = OpenSubtitlesConfig::default();
    assert!(!d.enabled);
    assert!(d.api_key.is_none() && d.username.is_none() && d.password.is_none());
    assert_eq!(d.preferred_languages, vec!["fr".to_string()]);
    assert!(!d.is_active() && !d.has_credentials());
}

#[test]
fn a_legacy_config_without_the_block_loads_and_gets_defaults() {
    let mut cfg: AppConfig = serde_json::from_str("{}").unwrap();
    assert!(cfg.opensubtitles.is_none());
    cfg.open_opensubtitles_from_disk();
    assert_eq!(cfg.opensubtitles, Some(OpenSubtitlesConfig::default()));
}

#[test]
fn secrets_are_encrypted_on_disk_and_clear_in_memory() {
    let (json, loaded) = save_then_load(&with_os(secret_cfg()), None);
    assert!(json.contains("dpapi:"), "{json}");
    assert!(!json.contains(KEY) && !json.contains(PASS), "secret en clair sur disque : {json}");
    assert_eq!(loaded.opensubtitles, Some(secret_cfg()));
}

#[test]
fn a_form_that_omits_the_block_keeps_the_one_on_disk() {
    let (_, on_disk) = {
        let mut c = with_os(secret_cfg());
        c.opensubtitles = c.opensubtitles_for_disk(None);
        (String::new(), c)
    };
    let from_form = AppConfig { discord_enabled: true, opensubtitles: None, ..AppConfig::default() };
    let (_, loaded) = save_then_load(&from_form, Some(&on_disk));
    assert_eq!(loaded.opensubtitles, Some(secret_cfg()));
}

#[test]
fn a_plaintext_legacy_value_is_read_as_is() {
    let mut cfg = with_os(secret_cfg());
    cfg.open_opensubtitles_from_disk();
    assert_eq!(cfg.opensubtitles, Some(secret_cfg()));
}

#[test]
fn normalize_trims_drops_blanks_and_dedupes_languages() {
    let mut o = OpenSubtitlesConfig {
        enabled: true,
        api_key: Some("  k  ".into()),
        username: Some("   ".into()),
        password: Some(String::new()),
        preferred_languages: vec![" FR ".into(), "fr".into(), "".into(), "En".into()],
    };
    o.normalize();
    assert_eq!(o.api_key.as_deref(), Some("k"));
    assert_eq!(o.username, None);
    assert_eq!(o.password, None);
    assert_eq!(o.preferred_languages, vec!["fr".to_string(), "en".to_string()]);
    assert!(o.is_active());
}

#[test]
fn a_password_keeps_its_inner_and_outer_spaces() {
    let mut o = OpenSubtitlesConfig { password: Some(" pa ss ".into()), ..OpenSubtitlesConfig::default() };
    o.normalize();
    assert_eq!(o.password.as_deref(), Some(" pa ss "));
}

#[test]
fn export_never_contains_the_block_or_its_secrets() {
    let mut app_config = with_os(secret_cfg());
    app_config.strip_secrets_for_export();
    assert!(app_config.opensubtitles.is_none());
    let export = ConfigExport {
        schema_version: 2,
        exported_at: "2026-11-05T00:00:00Z".into(),
        app_config,
        encoding_prefs: EncodingPrefs::default(),
        custom_groups: vec![],
        custom_tech_tags: vec![],
        disabled_tech_tags: vec![],
        custom_providers: vec![],
        disabled_providers: vec![],
        custom_sources: vec![],
        disabled_sources: vec![],
        source_aliases: Default::default(),
    };
    let json = serde_json::to_string(&export).unwrap();
    for needle in [KEY, PASS, USER, "opensubtitles"] {
        assert!(!json.contains(needle), "fuite `{needle}` dans l'export");
    }
}

#[test]
fn import_or_factory_reset_never_touches_the_machine_secrets() {
    let mut machine = with_os(secret_cfg());
    let imported = with_os(OpenSubtitlesConfig {
        enabled: false,
        api_key: Some("leaked".into()),
        username: Some("mallory".into()),
        password: Some("leaked-pass".into()),
        preferred_languages: vec!["de".into()],
    });
    machine.apply_opensubtitles_settings_from(&imported);
    let o = machine.opensubtitles.unwrap();
    assert_eq!((o.api_key.as_deref(), o.username.as_deref(), o.password.as_deref()), (Some(KEY), Some(USER), Some(PASS)));
    assert!(!o.enabled);
    assert_eq!(o.preferred_languages, vec!["de".to_string()]);
}

#[test]
fn an_import_without_the_block_changes_nothing() {
    let mut machine = with_os(secret_cfg());
    machine.apply_opensubtitles_settings_from(&AppConfig::default());
    assert_eq!(machine.opensubtitles, Some(secret_cfg()));
}

#[test]
fn settings_reset_restores_the_defaults_but_keeps_the_secrets() {
    let mut machine = with_os(secret_cfg());
    let factory = AppConfig { opensubtitles: Some(OpenSubtitlesConfig::default()), ..AppConfig::default() };
    machine.apply_opensubtitles_settings_from(&factory);
    let o = machine.opensubtitles.unwrap();
    assert!(!o.enabled);
    assert_eq!(o.preferred_languages, vec!["fr".to_string()]);
    assert_eq!(o.api_key.as_deref(), Some(KEY));
}

#[test]
fn debug_never_prints_secrets() {
    let o = secret_cfg();
    let cfg = with_os(secret_cfg());
    for text in [format!("{o:?}"), format!("{cfg:?}")] {
        for secret in [KEY, PASS, USER] {
            assert!(!text.contains(secret), "fuite `{secret}` : {text}");
        }
        assert!(text.contains("<redacted>"));
    }
    assert!(format!("{:?}", OpenSubtitlesConfig::default()).contains("<empty>"));
}
