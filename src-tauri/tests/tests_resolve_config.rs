//! Tests unitaires — `utils::resolve_config` (priorités config vs
//! variables d'environnement).
//!
//! `resolve_config` lit et modifie des variables d'environnement de
//! process (`RENCODEX_FFMPEG_PATH`, `RENCODEX_DISCORD_TOKEN`,
//! `RENCODEX_DISCORD_LOG_CHANNEL`, `RENCODEX_DISCORD_CMD_CHANNEL`), qui
//! sont un état **global partagé** entre tous les tests du binaire. Par
//! défaut `cargo test` exécute les tests d'un même binaire en parallèle
//! (plusieurs threads) : sans précaution, ces tests se marcheraient
//! dessus. On sérialise donc leur exécution avec un Mutex global, et
//! chaque test nettoie les variables qu'il a posées avant de rendre la
//! main.

use rencodex::models::AppConfig;
use rencodex::utils::resolve_config;
use std::sync::Mutex;

static ENV_LOCK: Mutex<()> = Mutex::new(());

const ENV_VARS: &[&str] = &[
    "RENCODEX_FFMPEG_PATH",
    "RENCODEX_DISCORD_TOKEN",
    "RENCODEX_DISCORD_LOG_CHANNEL",
    "RENCODEX_DISCORD_CMD_CHANNEL",
];

/// Nettoie toutes les variables d'environnement concernées, exécute
/// `body`, puis nettoie à nouveau — même si `body` panique — pour ne
/// jamais laisser de variable "fuiter" vers un autre test.
fn with_clean_env<F: FnOnce()>(body: F) {
    let _guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    for var in ENV_VARS {
        std::env::remove_var(var);
    }
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(body));
    for var in ENV_VARS {
        std::env::remove_var(var);
    }
    if let Err(e) = result {
        std::panic::resume_unwind(e);
    }
}

fn base_config() -> AppConfig {
    AppConfig::default()
}

// ── FFmpeg : l'env var est prioritaire sur la config ─────────────────────

#[test]
fn test_ffmpeg_env_overrides_config_value() {
    with_clean_env(|| {
        std::env::set_var("RENCODEX_FFMPEG_PATH", "C:\\env\\ffmpeg.exe");
        let mut cfg = base_config();
        cfg.ffmpeg_path = "C:\\config\\ffmpeg.exe".to_string();

        let resolved = resolve_config(cfg);
        assert_eq!(resolved.ffmpeg_path, "C:\\env\\ffmpeg.exe");
    });
}

#[test]
fn test_ffmpeg_no_env_keeps_config_value() {
    with_clean_env(|| {
        let mut cfg = base_config();
        cfg.ffmpeg_path = "C:\\config\\ffmpeg.exe".to_string();

        let resolved = resolve_config(cfg);
        assert_eq!(resolved.ffmpeg_path, "C:\\config\\ffmpeg.exe");
    });
}

#[test]
fn test_ffmpeg_empty_env_does_not_override() {
    with_clean_env(|| {
        std::env::set_var("RENCODEX_FFMPEG_PATH", "");
        let mut cfg = base_config();
        cfg.ffmpeg_path = "C:\\config\\ffmpeg.exe".to_string();

        let resolved = resolve_config(cfg);
        // resolve_config garde une valeur d'env vide (`if !v.is_empty()`),
        // donc la config existante n'est pas écrasée par une variable
        // d'environnement laissée vide (ex: héritée d'un ancien profil
        // shell). Comportement volontaire, contrairement à ce qu'un
        // premier jet de ce test affirmait à tort.
        assert_eq!(resolved.ffmpeg_path, "C:\\config\\ffmpeg.exe");
    });
}

// ── Discord : la config est prioritaire, l'env ne sert que de fallback ──

#[test]
fn test_discord_token_config_takes_priority_over_env() {
    with_clean_env(|| {
        std::env::set_var("RENCODEX_DISCORD_TOKEN", "token-env");
        let mut cfg = base_config();
        cfg.discord_bot_token = "token-config".to_string();
        cfg.discord_enabled = true;

        let resolved = resolve_config(cfg);
        assert_eq!(resolved.discord_bot_token, "token-config");
    });
}

#[test]
fn test_discord_token_falls_back_to_env_when_config_empty() {
    with_clean_env(|| {
        std::env::set_var("RENCODEX_DISCORD_TOKEN", "token-env");
        let cfg = base_config(); // discord_bot_token vide par défaut

        let resolved = resolve_config(cfg);
        assert_eq!(resolved.discord_bot_token, "token-env");
    });
}

#[test]
fn test_discord_token_from_env_forces_discord_enabled() {
    with_clean_env(|| {
        std::env::set_var("RENCODEX_DISCORD_TOKEN", "token-env");
        let mut cfg = base_config();
        cfg.discord_enabled = false; // explicitement désactivé dans la config

        let resolved = resolve_config(cfg);
        assert!(
            resolved.discord_enabled,
            "un token fourni par l'env doit activer discord_enabled, \
             sinon le bot ne démarre jamais malgré un token valide"
        );
    });
}

#[test]
fn test_discord_token_empty_config_and_empty_env_stays_empty() {
    with_clean_env(|| {
        let cfg = base_config();
        let resolved = resolve_config(cfg);
        assert_eq!(resolved.discord_bot_token, "");
        assert!(!resolved.discord_enabled);
    });
}

#[test]
fn test_discord_channels_config_takes_priority_over_env() {
    with_clean_env(|| {
        std::env::set_var("RENCODEX_DISCORD_LOG_CHANNEL", "log-env");
        std::env::set_var("RENCODEX_DISCORD_CMD_CHANNEL", "cmd-env");
        let mut cfg = base_config();
        cfg.discord_log_channel_id = "log-config".to_string();
        cfg.discord_cmd_channel_id = "cmd-config".to_string();

        let resolved = resolve_config(cfg);
        assert_eq!(resolved.discord_log_channel_id, "log-config");
        assert_eq!(resolved.discord_cmd_channel_id, "cmd-config");
    });
}

#[test]
fn test_discord_channels_fall_back_to_env_when_config_empty() {
    with_clean_env(|| {
        std::env::set_var("RENCODEX_DISCORD_LOG_CHANNEL", "log-env");
        std::env::set_var("RENCODEX_DISCORD_CMD_CHANNEL", "cmd-env");
        let cfg = base_config();

        let resolved = resolve_config(cfg);
        assert_eq!(resolved.discord_log_channel_id, "log-env");
        assert_eq!(resolved.discord_cmd_channel_id, "cmd-env");
    });
}

// ── Combinaison réaliste : rien en env, tout vient de la config ─────────

#[test]
fn test_fully_configured_via_ui_ignores_absent_env() {
    with_clean_env(|| {
        let mut cfg = base_config();
        cfg.ffmpeg_path = "C:\\Outil\\ffmpeg\\bin\\ffmpeg.exe".to_string();
        cfg.discord_bot_token = "token-ui".to_string();
        cfg.discord_log_channel_id = "log-ui".to_string();
        cfg.discord_cmd_channel_id = "cmd-ui".to_string();
        cfg.discord_enabled = true;

        let resolved = resolve_config(cfg);
        assert_eq!(resolved.ffmpeg_path, "C:\\Outil\\ffmpeg\\bin\\ffmpeg.exe");
        assert_eq!(resolved.discord_bot_token, "token-ui");
        assert_eq!(resolved.discord_log_channel_id, "log-ui");
        assert_eq!(resolved.discord_cmd_channel_id, "cmd-ui");
        assert!(resolved.discord_enabled);
    });
}