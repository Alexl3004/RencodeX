//! Tests unitaires — chiffrement des secrets (crypto.rs, correctif S1).
//!
//! Sur Windows, `encrypt_secret`/`decrypt_secret` utilisent réellement DPAPI
//! (CryptProtectData/CryptUnprotectData) : ces tests tournent donc contre
//! la vraie implémentation quand `cargo test` est exécuté sur un poste
//! Windows (le cas visé par ce projet). Sur les autres OS, `crypto.rs`
//! bascule sur un passthrough non chiffrant (voir la doc du module) : les
//! tests de round-trip restent valides, mais ceux qui vérifient
//! explicitement l'opacité du blob chiffré sont ignorés hors Windows.

use rencodex::crypto::{decrypt_secret, encrypt_secret};

// ── Cas vides ────────────────────────────────────────────────────────────

#[test]
fn test_encrypt_empty_is_empty() {
    assert_eq!(encrypt_secret(""), "");
}

#[test]
fn test_decrypt_empty_is_empty() {
    assert_eq!(decrypt_secret(""), "");
}

// ── Round-trip ───────────────────────────────────────────────────────────

#[test]
fn test_roundtrip_simple_token() {
    let secret = "MTIzNDU2Nzg5MDEyMzQ1Njc4.abcDEF.ghijklmnopqrstuvwxyz1234567890";
    let encrypted = encrypt_secret(secret);
    assert_eq!(decrypt_secret(&encrypted), secret);
}

#[test]
fn test_roundtrip_empty_after_encrypt_stays_empty() {
    // Un token vide ne doit jamais produire un blob "dpapi:" vide-mais-chiffré :
    // on ne veut pas de bruit dans config.json quand il n'y a rien à protéger.
    assert_eq!(encrypt_secret(""), "");
}

#[test]
fn test_roundtrip_unicode_token() {
    // Un token ne devrait jamais contenir d'UTF-8 multioctet en pratique,
    // mais la fonction ne doit pas paniquer ni corrompre les données si
    // jamais un champ contient des caractères non-ASCII.
    let secret = "tökén-éàü-日本語-🔒";
    let encrypted = encrypt_secret(secret);
    assert_eq!(decrypt_secret(&encrypted), secret);
}

#[test]
fn test_roundtrip_long_token() {
    let secret = "x".repeat(4096);
    let encrypted = encrypt_secret(&secret);
    assert_eq!(decrypt_secret(&encrypted), secret);
}

// ── Format du blob chiffré ──────────────────────────────────────────────

#[cfg(target_os = "windows")]
#[test]
fn test_encrypted_value_has_dpapi_prefix() {
    let encrypted = encrypt_secret("un-secret-quelconque");
    assert!(
        encrypted.starts_with("dpapi:"),
        "la valeur chiffrée doit être préfixée 'dpapi:' pour permettre la migration transparente"
    );
}

#[cfg(target_os = "windows")]
#[test]
fn test_encrypted_value_does_not_contain_plaintext() {
    // Non-régression directe de S1 : le texte en clair ne doit apparaître
    // nulle part dans la valeur destinée à être écrite sur disque.
    let secret = "MonTokenDiscordSuperSecret123";
    let encrypted = encrypt_secret(secret);
    assert!(
        !encrypted.contains(secret),
        "le blob chiffré ne doit jamais contenir le texte en clair"
    );
}

// ── Rétro-compatibilité (migration depuis un config.json en clair) ──────

#[test]
fn test_decrypt_plaintext_without_prefix_passthrough() {
    // Un ancien config.json (avant le correctif S1) contient le token en
    // clair, sans préfixe "dpapi:". decrypt_secret doit le renvoyer tel
    // quel pour ne pas casser le chargement de la config existante.
    let legacy_plain = "ancien-token-en-clair";
    assert_eq!(decrypt_secret(legacy_plain), legacy_plain);
}

#[test]
fn test_decrypt_plaintext_that_happens_to_contain_colon() {
    // Ne doit pas être confondu avec le préfixe dpapi: juste parce qu'il y
    // a un ':' quelque part dans la chaîne.
    let legacy_plain = "http://example.com/not-a-dpapi-blob";
    assert_eq!(decrypt_secret(legacy_plain), legacy_plain);
}

// ── Résilience aux données corrompues ────────────────────────────────────

#[test]
fn test_decrypt_invalid_base64_after_prefix_returns_empty() {
    // Blob illisible (base64 invalide) après le préfixe "dpapi:" :
    // ne doit jamais paniquer, doit renvoyer une chaîne vide.
    let corrupted = "dpapi:not-valid-base64!!!";
    assert_eq!(decrypt_secret(corrupted), "");
}

#[test]
fn test_decrypt_prefix_only_returns_empty() {
    let corrupted = "dpapi:";
    assert_eq!(decrypt_secret(corrupted), "");
}

#[cfg(target_os = "windows")]
#[test]
fn test_decrypt_valid_base64_but_not_a_real_dpapi_blob_returns_empty() {
    // Base64 syntaxiquement valide, mais le contenu n'est pas un vrai blob
    // DPAPI (CryptUnprotectData doit rejeter cela proprement).
    use base64::Engine;
    let fake = base64::engine::general_purpose::STANDARD.encode(b"pas un vrai blob dpapi");
    let corrupted = format!("dpapi:{fake}");
    assert_eq!(decrypt_secret(&corrupted), "");
}

// ── Scénario de migration bout-en-bout ───────────────────────────────────

#[test]
fn test_migration_scenario_plain_then_reencrypted() {
    // Simule le comportement de load_config()+save_config() sur un ancien
    // fichier : lecture d'un token en clair, puis ré-écriture (chiffrée).
    let legacy_plain = "token-legacy-en-clair";

    // 1. load_config() : decrypt_secret sur une valeur non préfixée →
    //    renvoyée telle quelle (le champ était déjà en clair en mémoire).
    let loaded = decrypt_secret(legacy_plain);
    assert_eq!(loaded, legacy_plain);

    // 2. save_config() : encrypt_secret avant écriture sur disque →
    //    doit maintenant être préfixé et ne plus exposer le clair.
    let reencrypted = encrypt_secret(&loaded);
    assert!(reencrypted.starts_with("dpapi:") || cfg!(not(target_os = "windows")));

    // 3. Un prochain load_config() doit retrouver la valeur d'origine.
    assert_eq!(decrypt_secret(&reencrypted), legacy_plain);
}