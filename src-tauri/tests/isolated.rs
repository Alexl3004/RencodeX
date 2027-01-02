//! Binaire de test unique regroupant les suites d'intégration qui n'utilisent
//! aucun état global partagé du crate (donc sans risque de course entre elles).
//!
//! Pourquoi : chaque fichier de `tests/` liste dans un binaire séparé, et le
//! link sous Windows/MSVC coûte cher. En regrouper plusieurs ici évite autant de links.
//!
//! Les suites qui modifient des globals (tests.rs, tests_extended.rs,
//! tests_sources.rs, tests_p1_merge.rs) restent
//! volontairement à part : dans un même processus elles se marcheraient dessus.

// `build_ffmpeg_args` est pure (aucun global, aucun FFmpeg lancé).
#[path = "tests_build_ffmpeg_args.rs"]
mod tests_build_ffmpeg_args;

// Style des sous-titres à l'encodage : conversion SRT → ASS et arguments FFmpeg (pur, sans global).
#[path = "tests_ass_style.rs"]
mod tests_ass_style;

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

// Champ `codec` de la notif Discord « fichier terminé » : fonctions pures, aucun global.
#[path = "tests_discord_file_done_codec.rs"]
mod tests_discord_file_done_codec;

// Garde-fous anti-perte de données de `start_encoding` (collisions de sortie
// + suppression du fichier partiel) : fonctions pures, aucun global.
#[path = "tests_output_guards.rs"]
mod tests_output_guards;

#[path = "tests_p1_db_reset.rs"]
mod tests_p1_db_reset;

#[path = "tests_p1_settings.rs"]
mod tests_p1_settings;

// Manipule des variables d'environnement, mais uniquement RENCODEX_* et
// sérialisées par son propre Mutex : aucune autre suite ci-dessus n'y touche.
#[path = "tests_resolve_config.rs"]
mod tests_resolve_config;

// Tri du fichier encodé en bibliothèque : décision pure + disque dans un dossier temporaire.
#[path = "tests_library_sort.rs"]
mod tests_library_sort;

// Action sur la source après vérification OK : décision pure + disque dans un dossier
// temporaire, corbeille simulée (rien n'est envoyé à la vraie corbeille). Aucun global.
#[path = "tests_source_action.rs"]
mod tests_source_action;

// Score de qualité VMAF / SSIM : parsing, commande, persistance sur SQLite en mémoire
// (connexion explicite : aucun global du crate).
#[path = "tests_quality.rs"]
mod tests_quality;

// Détection distante (phase 2) : migration du cache sur SQLite en mémoire, réglages / clé chiffrée
// (méthodes pures de AppConfig) et contrat Rust ↔ TS de `shared/remote_kind_contract.json`. Aucun global.
#[path = "tests_metadata_cache.rs"]
mod tests_metadata_cache;

#[path = "tests_detection_settings.rs"]
mod tests_detection_settings;

#[path = "tests_remote_kind_contract.rs"]
mod tests_remote_kind_contract;

// Fonctions pures de `utils` (résolutions, noms réservés Windows, nom de fichier, tailles) : aucun global.
#[path = "tests_utils_pure.rs"]
mod tests_utils_pure;

// Lot 2 : lookup TMDB + cache (faux serveur HTTP local, base mémoire, aucun global).
#[path = "tests_metadata_lookup.rs"]
mod tests_metadata_lookup;

// Boutons de miniature de la barre des tâches : description des boutons, action d'un clic, pictogrammes (pur).
#[path = "tests_taskbar_buttons.rs"]
mod tests_taskbar_buttons;

// Carte « Machine » du lot en cours : calculs purs et lecture réelle (session des pilotes propre à cette suite).
#[path = "tests_hardware_info.rs"]
mod tests_hardware_info;
#[path = "tests_machine_sensors.rs"]
mod tests_machine_sensors;
// Récap de la machine pendant un lot : totaux et résumé Discord, capteurs simulés.
#[path = "tests_batch_monitor.rs"]
mod tests_batch_monitor;
// Récap machine enregistré avec chaque lot dans l'historique (base en mémoire).
#[path = "tests_session_machine.rs"]
mod tests_session_machine;

// Mentions Discord : fonctions pures.
#[path = "tests_discord_mention.rs"]
mod tests_discord_mention;

// Codec enregistré par session : base SQLite en mémoire, aucun global.
#[path = "tests_session_codec.rs"]
mod tests_session_codec;

// Ouverture de la base sur un vrai chemin Windows : fichier temporaire, aucun global.
#[path = "tests_db_open.rs"]
mod tests_db_open;

// Mots de version lus dans les noms : listes intégrées seulement, aucun global modifié.
#[path = "tests_release_words.rs"]
mod tests_release_words;
