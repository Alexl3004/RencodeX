//! Chiffrement des secrets stockés sur disque (S1 — audit sécurité).
//!
//! Le token du bot Discord ne doit jamais être écrit en clair dans
//! `config.json`. On utilise l'API Windows DPAPI (`CryptProtectData` /
//! `CryptUnprotectData`), qui chiffre la donnée avec une clé dérivée des
//! identifiants de session de l'utilisateur Windows courant : le fichier
//! résultant n'est déchiffrable que par ce même utilisateur, sur cette même
//! machine. Aucune clé à gérer côté application.
//!
//! Les valeurs chiffrées sont préfixées par `dpapi:` (base64 du blob) afin
//! de rester rétro-compatibles avec d'anciens `config.json` qui contenaient
//! encore le token en clair : `decrypt_secret` renvoie la valeur telle
//! quelle si le préfixe est absent, ce qui permet une migration
//! transparente au prochain `save_config`.

const PREFIX: &str = "dpapi:";

/// Valeur à écrire sur disque pour un secret : chiffrée avec DPAPI, préfixée `dpapi:`, en base64.
/// Chaîne vide → chaîne vide. Chiffrement refusé par Windows → on garde la valeur déjà enregistrée
/// (`on_disk`) si elle est chiffrée, sinon rien ; jamais le texte en clair. `save_config` prévient
/// alors l'utilisateur (voir `can_protect`).
pub fn seal_secret(plaintext: &str, on_disk: Option<&str>) -> String {
    seal_with(dpapi::protect, plaintext, on_disk)
}

fn seal_with(
    protect: impl Fn(&[u8]) -> Result<Vec<u8>, String>,
    plaintext: &str,
    on_disk: Option<&str>,
) -> String {
    if plaintext.is_empty() {
        return String::new();
    }
    match protect(plaintext.as_bytes()) {
        Ok(blob) => format!("{PREFIX}{}", base64_encode(&blob)),
        Err(e) => {
            eprintln!("[crypto] Échec du chiffrement DPAPI, secret non enregistré : {e}");
            on_disk.filter(|v| v.starts_with(PREFIX)).unwrap_or_default().to_string()
        }
    }
}

/// Windows sait-il chiffrer pour cet utilisateur, maintenant ? (essai sur une valeur sans intérêt)
pub fn can_protect() -> bool {
    dpapi::protect(b"rencodex").is_ok()
}

/// Déchiffre une valeur issue de `config.json`. Gère de façon transparente
/// le cas où la valeur n'a jamais été chiffrée (anciens fichiers, ou échec
/// silencieux côté écriture) en la renvoyant telle quelle.
pub fn decrypt_secret(stored: &str) -> String {
    if stored.is_empty() {
        return String::new();
    }
    let Some(b64) = stored.strip_prefix(PREFIX) else {
        // Valeur en clair (migration depuis une version antérieure).
        return stored.to_string();
    };
    let Some(blob) = base64_decode(b64) else {
        eprintln!("[crypto] Blob DPAPI illisible (base64 invalide)");
        return String::new();
    };
    match dpapi::unprotect(&blob) {
        Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
        Err(e) => {
            // Cas typique : config copiée depuis un autre poste/utilisateur
            // Windows — DPAPI refuse volontairement de déchiffrer.
            eprintln!("[crypto] Échec déchiffrement DPAPI (autre utilisateur/poste ?) : {e}");
            String::new()
        }
    }
}

fn base64_encode(data: &[u8]) -> String {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.encode(data)
}

fn base64_decode(s: &str) -> Option<Vec<u8>> {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.decode(s).ok()
}

#[cfg(target_os = "windows")]
mod dpapi {
    //! Binding minimal à `CryptProtectData` / `CryptUnprotectData`
    //! (Crypt32.dll) via le crate `windows`, sans description ni entropie
    //! supplémentaire (protection liée à l'utilisateur/poste courant).

    use windows::Win32::Foundation::LocalFree;
    use windows::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN,
    };
    use windows::core::PCWSTR;

    pub fn protect(data: &[u8]) -> Result<Vec<u8>, String> {
        unsafe {
            let input = CRYPT_INTEGER_BLOB {
                cbData: data.len() as u32,
                pbData: data.as_ptr() as *mut u8,
            };
            let mut output = CRYPT_INTEGER_BLOB::default();

            CryptProtectData(
                &input,
                PCWSTR::null(),
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
            .map_err(|e| e.to_string())?;

            let result = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
            let _ = LocalFree(windows::Win32::Foundation::HLOCAL(output.pbData as *mut _));
            Ok(result)
        }
    }

    pub fn unprotect(blob: &[u8]) -> Result<Vec<u8>, String> {
        unsafe {
            let input = CRYPT_INTEGER_BLOB {
                cbData: blob.len() as u32,
                pbData: blob.as_ptr() as *mut u8,
            };
            let mut output = CRYPT_INTEGER_BLOB::default();

            CryptUnprotectData(
                &input,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
            .map_err(|e| e.to_string())?;

            let result = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
            let _ = LocalFree(windows::Win32::Foundation::HLOCAL(output.pbData as *mut _));
            Ok(result)
        }
    }
}

// Fallback non-Windows (dev/CI sur Linux/macOS) : pas de DPAPI disponible.
// On chiffre quand même via un simple XOR+obfuscation *n'est pas* une
// protection cryptographique sérieuse ; ce chemin ne doit jamais être
// utilisé en build de production (l'appli cible exclusivement Windows,
// cf. bundle.targets = ["msi","nsis"]). Il existe uniquement pour que
// `cargo build`/`cargo test` fonctionnent hors Windows.
#[cfg(not(target_os = "windows"))]
mod dpapi {
    pub fn protect(data: &[u8]) -> Result<Vec<u8>, String> {
        Ok(data.to_vec())
    }
    pub fn unprotect(blob: &[u8]) -> Result<Vec<u8>, String> {
        Ok(blob.to_vec())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const REFUSED: fn(&[u8]) -> Result<Vec<u8>, String> = |_| Err("refus".into());

    #[test]
    fn refused_encryption_never_writes_the_secret() {
        assert_eq!(seal_with(REFUSED, "jeton-secret", None), "");
        // Ancienne valeur en clair : elle n'est pas reconduite non plus.
        assert_eq!(seal_with(REFUSED, "jeton-secret", Some("ancien-en-clair")), "");
        // Valeur déjà chiffrée : l'enregistrement précédent est gardé.
        assert_eq!(seal_with(REFUSED, "jeton-secret", Some("dpapi:AAAA")), "dpapi:AAAA");
    }

    #[test]
    fn empty_secret_clears_the_stored_one() {
        assert_eq!(seal_with(REFUSED, "", Some("dpapi:AAAA")), "");
    }

    #[test]
    fn sealed_secret_can_be_read_back() {
        assert!(can_protect());
        assert_eq!(decrypt_secret(&seal_secret("jeton", None)), "jeton");
    }
}
