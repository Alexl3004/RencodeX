//! Tests — mentions Discord (erreur / résumé) : `Mention`, `with_mention`, `mention_for`.

use rencodex::models::AppConfig;
use rencodex::services::discord_embed::{mention_for, with_mention, Mention};
use serde_json::json;

fn cfg(user: &str, role: &str, on_error: bool, on_summary: bool) -> AppConfig {
    AppConfig {
        discord_mention_user_id: user.to_string(),
        discord_mention_role_id: role.to_string(),
        discord_mention_on_error: on_error,
        discord_mention_on_summary: on_summary,
        ..AppConfig::default()
    }
}

#[test]
fn mention_ignores_non_numeric_ids() {
    // Aucune injection possible : @everyone, tags bruts ou texte sont rejetés.
    assert!(Mention::new("@everyone", "<@&123>").is_empty());
    assert!(Mention::new("12 34", "abc").is_empty());
    assert!(Mention::new("", "").is_empty());
    // Plus de 20 chiffres : pas un snowflake.
    assert!(Mention::new(&"1".repeat(21), "").is_empty());
}

#[test]
fn mention_trims_valid_ids() {
    let m = Mention::new("  123456789012345678 ", "987654321098765432");
    assert_eq!(m.user_id, "123456789012345678");
    assert_eq!(m.role_id, "987654321098765432");
}

#[test]
fn with_mention_empty_leaves_payload_untouched() {
    let p = json!({ "embeds": [], "allowed_mentions": { "parse": [] } });
    assert_eq!(with_mention(p.clone(), &Mention::default()), p);
}

#[test]
fn with_mention_sets_content_and_allowed_mentions() {
    let p = json!({ "embeds": [], "allowed_mentions": { "parse": [] } });
    let out = with_mention(p, &Mention::new("111", "222"));
    assert_eq!(out["content"], "<@111> <@&222>");
    assert_eq!(out["allowed_mentions"]["parse"], json!([]));
    assert_eq!(out["allowed_mentions"]["users"], json!(["111"]));
    assert_eq!(out["allowed_mentions"]["roles"], json!(["222"]));
}

#[test]
fn with_mention_prepends_to_existing_content() {
    let p = json!({ "content": "⚠️ Certains fichiers ont échoué.", "embeds": [] });
    let out = with_mention(p, &Mention::new("111", ""));
    assert_eq!(out["content"], "<@111> ⚠️ Certains fichiers ont échoué.");
    assert_eq!(out["allowed_mentions"]["roles"], json!([]));
}

#[test]
fn mention_for_respects_toggles_and_type() {
    let c = cfg("111", "", true, false);
    assert_eq!(mention_for(&c, "error").user_id, "111");
    assert!(mention_for(&c, "summary").is_empty());
    // Les autres types ne mentionnent jamais.
    assert!(mention_for(&c, "file_done").is_empty());
    assert!(mention_for(&c, "start").is_empty());
    assert!(mention_for(&c, "progress").is_empty());
}

#[test]
fn mention_for_is_empty_without_valid_id() {
    let c = cfg("", "", true, true);
    assert!(mention_for(&c, "error").is_empty());
    assert!(mention_for(&c, "summary").is_empty());
}

#[test]
fn config_defaults_have_no_mention() {
    let c = AppConfig::default();
    assert!(!c.discord_mention_on_error && !c.discord_mention_on_summary);
    assert!(c.discord_mention_user_id.is_empty() && c.discord_mention_role_id.is_empty());
    // Un ancien config.json (sans ces champs) se relit avec les valeurs par défaut.
    let old: AppConfig = serde_json::from_str(r#"{"discord_enabled": true}"#).unwrap();
    assert!(!old.discord_mention_on_error && old.discord_mention_user_id.is_empty());
}
