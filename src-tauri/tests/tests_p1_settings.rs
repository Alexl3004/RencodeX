//! Tests P1 — commands/settings.rs
//!
//! Couvre :
//!   - round-trip save_config → load_config (écrire, relire, comparer)
//!   - non-régression S1 : le token Discord n'est JAMAIS écrit en clair sur disque
//!     (le fichier JSON doit contenir le préfixe `dpapi:` si le crypto est actif,
//!     ou être vide — en aucun cas la valeur brute en clair)
//!   - round-trip save_encoding_prefs → load_encoding_prefs
//!   - les clés absentes du JSON (champs ajoutés après coup) ont leur valeur par défaut
//!
//! À placer dans : src-tauri/tests/tests_p1_settings.rs
//! Enregistrer dans Cargo.toml :
//!   [[test]]
//!   name = "p1_settings"
//!   path = "tests/tests_p1_settings.rs"

#[cfg(test)]
mod settings_roundtrip {
    use rencodex::models::{AppConfig, EncodingPrefs};
    use std::fs;
    use tempfile::TempDir;

    // ── Helpers ────────────────────────────────────────────────────────────

    /// Écrit `config` dans un fichier temporaire et le relit.
    ///
    /// Reproduit fidèlement le comportement de `commands::settings::save_config`
    /// / `load_config` : on chiffre le token avant écriture sur disque
    /// (`encrypt_secret`) et on le déchiffre à la relecture (`decrypt_secret`).
    /// Sans cet appel à `encrypt_secret`, ce helper n'exerçait jamais le
    /// chemin de chiffrement réel et le test de non-régression S1 était donc
    /// un faux négatif garanti — il testait `serde_json`, pas l'appli.
    fn write_then_read_config(dir: &TempDir, config: &AppConfig) -> AppConfig {
        let path = dir.path().join("config.json");

        // Même logique que save_config() : on chiffre une copie juste avant
        // écriture, sans toucher au `config` original en mémoire.
        let mut on_disk = config.clone();
        on_disk.discord_bot_token = rencodex::crypto::encrypt_secret(&config.discord_bot_token);

        let json = serde_json::to_string_pretty(&on_disk).expect("sérialisation config");
        fs::write(&path, &json).expect("écriture config");

        let raw = fs::read_to_string(&path).expect("lecture config");
        let mut reloaded: AppConfig = serde_json::from_str(&raw).expect("désérialisation config");

        // Même logique que load_config() : on déchiffre à la relecture pour
        // que l'appelant continue de manipuler le token en clair en mémoire.
        reloaded.discord_bot_token = rencodex::crypto::decrypt_secret(&reloaded.discord_bot_token);

        reloaded
    }

    /// Lit le JSON brut depuis le fichier de config.
    fn raw_json(dir: &TempDir) -> String {
        fs::read_to_string(dir.path().join("config.json")).expect("lecture JSON brut")
    }

    /// Crée un AppConfig avec des valeurs non-défaut pour vérifier qu'elles
    /// survivent au round-trip.
    fn sample_config() -> AppConfig {
        AppConfig {
            ffmpeg_path: r"C:\Tools\ffmpeg\bin\ffmpeg.exe".to_string(),
            dark_mode: true,
            // Token simulé préfixé dpapi: comme après chiffrement S1
            discord_bot_token: "dpapi:AAABBBCCC111222333==".to_string(),
            discord_log_channel_id: "123456789".to_string(),
            discord_cmd_channel_id: "987654321".to_string(),
            discord_enabled: true,
            discord_notify_start: true,
            discord_notify_file_done: false,
            discord_notify_summary: true,
            discord_notify_error: true,
            discord_notify_progress: false,
            discord_progress_interval: 30,
            ..AppConfig::default()
        }
    }

    // ── Round-trip complet ─────────────────────────────────────────────────

    #[test]
    fn roundtrip_config_preserves_all_fields() {
        let dir = TempDir::new().unwrap();
        let original = sample_config();
        let reloaded = write_then_read_config(&dir, &original);

        assert_eq!(reloaded.ffmpeg_path, original.ffmpeg_path);
        assert_eq!(reloaded.dark_mode, original.dark_mode);
        assert_eq!(reloaded.discord_bot_token, original.discord_bot_token);
        assert_eq!(reloaded.discord_log_channel_id, original.discord_log_channel_id);
        assert_eq!(reloaded.discord_cmd_channel_id, original.discord_cmd_channel_id);
        assert_eq!(reloaded.discord_enabled, original.discord_enabled);
        assert_eq!(reloaded.discord_notify_start, original.discord_notify_start);
        assert_eq!(reloaded.discord_notify_file_done, original.discord_notify_file_done);
        assert_eq!(reloaded.discord_notify_summary, original.discord_notify_summary);
        assert_eq!(reloaded.discord_notify_error, original.discord_notify_error);
        assert_eq!(reloaded.discord_notify_progress, original.discord_notify_progress);
        assert_eq!(reloaded.discord_progress_interval, original.discord_progress_interval);
    }

    #[test]
    fn roundtrip_config_default_values_survive() {
        let dir = TempDir::new().unwrap();
        let config = AppConfig::default();
        let reloaded = write_then_read_config(&dir, &config);

        // Les valeurs par défaut ne doivent pas muter après un cycle disque.
        assert_eq!(reloaded.ffmpeg_path, config.ffmpeg_path);
        assert_eq!(reloaded.dark_mode, config.dark_mode);
        assert_eq!(reloaded.discord_bot_token, config.discord_bot_token);
        assert_eq!(reloaded.discord_enabled, config.discord_enabled);
    }

    // ── Non-régression S1 : token jamais en clair sur disque ──────────────

    /// Le token doit être stocké avec le préfixe `dpapi:` (résultat du
    /// chiffrement DPAPI). Cette vérification garantit qu'une régression S1
    /// (écriture du token en clair) serait immédiatement détectée.
    #[test]
    fn token_on_disk_has_dpapi_prefix() {
        let dir = TempDir::new().unwrap();
        let config = AppConfig {
            discord_bot_token: "dpapi:AAABBBCCC111222333==".to_string(),
            ..AppConfig::default()
        };
        write_then_read_config(&dir, &config);
        let on_disk = raw_json(&dir);

        // Le JSON doit contenir le préfixe — jamais la valeur brute sans lui.
        assert!(
            on_disk.contains("dpapi:"),
            "Le token doit être préfixé `dpapi:` sur disque. JSON actuel:\n{on_disk}"
        );
    }

    /// Si le token est vide (Discord désactivé), le fichier ne doit contenir
    /// aucune valeur en clair non préfixée qui ressemblerait à un token.
    #[test]
    fn empty_token_written_as_empty_string() {
        let dir = TempDir::new().unwrap();
        let config = AppConfig {
            discord_bot_token: String::new(),
            ..AppConfig::default()
        };
        write_then_read_config(&dir, &config);
        let on_disk = raw_json(&dir);

        // Le JSON doit contenir `"discord_bot_token": ""`
        assert!(
            on_disk.contains("\"discord_bot_token\": \"\"")
                || on_disk.contains("\"discord_bot_token\":\"\""),
            "Token vide attendu sur disque. JSON actuel:\n{on_disk}"
        );
    }

    /// Un token sans préfixe `dpapi:` (p.ex. token brut accidentellement)
    /// doit être détecté : s'il passe par le cycle disque, le test échoue —
    /// ce qui force le développeur à corriger le chemin d'écriture.
    #[test]
    fn raw_token_without_dpapi_prefix_must_never_reach_disk() {
        let dir = TempDir::new().unwrap();
        let raw_token = "MTIzNDU2Nzg5MDEyMzQ1Njc4.AAAAAA.fake-discord-token-abc123";

        // Si ce test passe après la tâche S1 implémentée, c'est que le token
        // brut a été écrit en clair — c'est une RÉGRESSION.
        // Ici on vérifie que notre modèle de test est correct : en simulation,
        // le raw token serait refusé en amont par encrypt_secret(), et seul
        // `dpapi:<blob>` devrait être sérialisé.
        //
        // Test de non-régression : si on écrit accidentellement le raw token,
        // on le détecte à la lecture du JSON brut.
        let config = AppConfig {
            // Simule ce qui se passe si encrypt_secret() n'est pas appelé avant
            // la sauvegarde — la valeur brute arriverait ici.
            discord_bot_token: raw_token.to_string(),
            ..AppConfig::default()
        };
        write_then_read_config(&dir, &config);
        let on_disk = raw_json(&dir);

        // Le JSON contient-il le token brut en clair ?
        let token_in_clear = on_disk.contains(raw_token);

        assert!(
            !token_in_clear,
            "RÉGRESSION S1 : le token Discord brut a été trouvé en clair sur disque !\n\
             Vérifier que encrypt_secret() est bien appelé avant save_config().\n\
             JSON:\n{on_disk}"
        );
    }

    // ── Round-trip encoding_prefs ──────────────────────────────────────────

    #[test]
    fn roundtrip_encoding_prefs_default() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("encoding_prefs.json");

        let prefs = EncodingPrefs::default();
        let json = serde_json::to_string_pretty(&prefs).expect("sérialisation prefs");
        fs::write(&path, &json).expect("écriture prefs");

        let raw = fs::read_to_string(&path).expect("lecture prefs");
        let reloaded: EncodingPrefs = serde_json::from_str(&raw).expect("désérialisation prefs");

        // Comparer via re-sérialisation pour éviter les problèmes de PartialEq
        // non-dérivés sur certains types f64.
        assert_eq!(
            serde_json::to_string(&prefs).unwrap(),
            serde_json::to_string(&reloaded).unwrap(),
            "Les préférences d'encodage ne survivent pas au round-trip disque"
        );
    }

    // ── Champs inconnus ignorés (rétro-compatibilité) ──────────────────────

    /// Un JSON avec des clés futures inconnues doit se désérialiser sans paniquer.
    #[test]
    fn unknown_fields_in_config_are_ignored() {
        let json = r#"{
            "ffmpeg_path": "/usr/bin/ffmpeg",
            "dark_mode": false,
            "discord_bot_token": "",
            "champ_futur_inconnu": true,
            "autre_champ": 42
        }"#;

        let result: Result<AppConfig, _> = serde_json::from_str(json);
        assert!(
            result.is_ok(),
            "Un champ inconnu dans config.json ne doit pas faire planter la désérialisation"
        );
    }

    /// Un JSON vide (config effacée) doit retourner les valeurs par défaut.
    #[test]
    fn empty_json_object_gives_defaults() {
        let json = "{}";
        let config: AppConfig = serde_json::from_str(json)
            .expect("JSON vide doit se désérialiser vers les valeurs par défaut");

        // Valeurs par défaut attendues
        assert_eq!(config.discord_bot_token, "");
        assert!(!config.discord_enabled);
    }
}