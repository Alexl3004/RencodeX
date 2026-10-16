//! Binaire de test unique regroupant les suites d'intégration qui n'utilisent
//! aucun état global partagé du crate (donc sans risque de course entre elles).
//!
//! Pourquoi : chaque fichier de `tests/` liste dans un binaire séparé, et le
//! link sous Windows/MSVC coûte cher. En regrouper 7 ici évite 6 links.
//!
//! Les suites qui modifient des globals (tests.rs, tests_extended.rs,
//! tests_custom_groups.rs, tests_sources.rs, tests_p1_merge.rs) restent
//! volontairement à part : dans un même processus elles se marcheraient dessus.

// `build_ffmpeg_args` est pure (aucun global, aucun FFmpeg lancé).
#[path = "tests_build_ffmpeg_args.rs"]
mod tests_build_ffmpeg_args;

#[path = "tests_stream_extra.rs"]
mod tests_stream_extra;

#[path = "tests_crash_recovery.rs"]
mod tests_crash_recovery;

// Contrat front ↔ back : lit `shared/encode_job_contract.json` (pure, sans global).
#[path = "tests_encode_job_contract.rs"]
mod tests_encode_job_contract;

#[path = "tests_crypto.rs"]
mod tests_crypto;

#[path = "tests_default_sub.rs"]
mod tests_default_sub;

#[path = "tests_disk_space.rs"]
mod tests_disk_space;

#[path = "tests_eta.rs"]
mod tests_eta;

// Garde-fous anti-perte de données de `start_encoding` (collisions de sortie
// + suppression du fichier partiel) : fonctions pures, aucun global.
#[path = "tests_output_guards.rs"]
mod tests_output_guards;

#[path = "tests_p1_db_reset.rs"]
mod tests_p1_db_reset;

#[path = "tests_p1_settings.rs"]
mod tests_p1_settings;

#[path = "tests_p2_lang_tags_region.rs"]
mod tests_p2_lang_tags_region;

// Manipule des variables d'environnement, mais uniquement RENCODEX_* et
// sérialisées par son propre Mutex : aucune autre suite ci-dessus n'y touche.
#[path = "tests_resolve_config.rs"]
mod tests_resolve_config;

// Blocage de la mise en veille : faux backend + instance locale, aucun global.
#[path = "tests_power.rs"]
mod tests_power;

// Action sur la source après vérification OK : décision pure + disque dans un dossier
// temporaire, corbeille simulée (rien n'est envoyé à la vraie corbeille). Aucun global.
#[path = "tests_source_action.rs"]
mod tests_source_action;

// Score de qualité VMAF / SSIM : parsing, commande, persistance sur SQLite en mémoire
// (connexion explicite : aucun global du crate).
#[path = "tests_quality.rs"]
mod tests_quality;

// Embeds Discord + catalogue de champs : fonctions pures (aucun réseau, aucun global).
#[path = "tests_discord_embed.rs"]
mod tests_discord_embed;
