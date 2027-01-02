#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod models;
mod state;
mod utils;
mod crypto;
mod naming;
mod services;
mod commands;
mod db;
mod entities;
mod commands_lang_tags;
mod startup_error;

use crate::utils::resolve_config;
use crate::commands::settings::load_config;
use tauri::Manager;
use tauri::Listener;
use std::sync::{Mutex, OnceLock};
use tokio_util::sync::CancellationToken;

// ── Singleton de supervision du bot Discord ───────────────────────────────────

static BOT_TOKEN: OnceLock<Mutex<Option<CancellationToken>>> = OnceLock::new();

fn bot_token_slot() -> &'static Mutex<Option<CancellationToken>> {
    BOT_TOKEN.get_or_init(|| Mutex::new(None))
}

fn spawn_bot_supervisor(token: String, channel_id: u64, app: tauri::AppHandle) {
    let cancel = CancellationToken::new();
    let mut guard = bot_token_slot().lock().unwrap_or_else(|e| e.into_inner());
    if let Some(old) = guard.take() {
        old.cancel();
    }
    *guard = Some(cancel.clone());
    drop(guard);

    tauri::async_runtime::spawn(supervise_discord_bot(token, channel_id, app, cancel));
}

// ── Supervision du bot Discord ────────────────────────────────────────────────

async fn supervise_discord_bot(
    token: String,
    channel_id: u64,
    app: tauri::AppHandle,
    cancel: CancellationToken,
) {
    use services::discord_bot::SessionEnd;
    use tauri::Emitter;

    const MIN_BACKOFF_SECS: u64 = 5;
    const MAX_BACKOFF_SECS: u64 = 300;
    /// Refus définitifs consécutifs (token refusé…) avant d'abandonner. Les coupures réseau ne comptent pas.
    const MAX_FATAL_FAILURES: u32 = 5;
    let mut backoff_secs: u64 = MIN_BACKOFF_SECS;
    let mut current_token = token;
    let mut current_channel = channel_id;
    let mut consecutive_auth_failures: u32 = 0;

    tokio::select! {
        _ = cancel.cancelled() => return,
        _ = tokio::time::sleep(tokio::time::Duration::from_secs(3)) => {}
    }

    loop {
        eprintln!("[Discord bot] Démarrage…");

        let session_cancel = cancel.child_token();

        let result = services::discord_bot::start(
            current_token.clone(),
            current_channel,
            app.clone(),
            session_cancel,
        ).await;

        if cancel.is_cancelled() {
            eprintln!("[Discord bot] Supervision arrêtée (arrêt gracieux).");
            return;
        }

        match result {
            SessionEnd::Fatal(msg) => {
                consecutive_auth_failures += 1;
                eprintln!("[Discord bot] Échec connexion ({consecutive_auth_failures}) : {msg}");
                if consecutive_auth_failures >= MAX_FATAL_FAILURES {
                    eprintln!("[Discord bot] Supervision arrêtée après {consecutive_auth_failures} échecs consécutifs.");
                    let _ = app.emit("discord-bot-error", serde_json::json!({
                        "message": format!(
                            "Bot arrêté après {consecutive_auth_failures} refus de Discord ({msg}). \
                             Corrigez la configuration puis relancez-le depuis les réglages."
                        ),
                    }));
                    return;
                }
            }
            // Réseau absent (démarrage avant le Wi-Fi, panne) : réessai sans limite, sans compter d'échec.
            SessionEnd::Unreachable(msg) => {
                eprintln!("[Discord bot] Discord injoignable : {msg}");
            }
            SessionEnd::Ended { was_ready } => {
                consecutive_auth_failures = 0;
                // Une session qui s'était connectée remet le délai à zéro : les coupures espacées
                // n'aboutissent pas à 5 min d'attente.
                if was_ready {
                    backoff_secs = MIN_BACKOFF_SECS;
                }
            }
        }

        eprintln!("[Discord bot] Déconnecté. Nouvelle tentative dans {}s.", backoff_secs);
        tokio::select! {
            _ = cancel.cancelled() => {
                eprintln!("[Discord bot] Arrêt gracieux pendant backoff, supervision arrêtée.");
                return;
            }
            _ = tokio::time::sleep(tokio::time::Duration::from_secs(backoff_secs)) => {}
        }
        backoff_secs = (backoff_secs * 2).min(MAX_BACKOFF_SECS);

        let cfg = resolve_config(load_config());
        if !cfg.discord_bot_token.is_empty() {
            current_token = cfg.discord_bot_token;
        }
        if let Ok(id) = cfg.discord_cmd_channel_id.parse::<u64>() {
            current_channel = id;
        }
    }
}

// ── Fenêtre : sauvegarde explicite de la géométrie ────────────────────────────
// Le handler de fermeture ci-dessous appelle window.destroy() lui-même : on
// écrit l'état (taille, position, maximisé) sur disque AVANT, sans dépendre de
// la sauvegarde automatique du plugin à la sortie.

/// Tout sauf la visibilité : la fenêtre est créée cachée et affichée par le
/// frontend (une fois prêt) ; le plugin ne doit ni la montrer ni la cacher.
fn window_state_flags() -> tauri_plugin_window_state::StateFlags {
    use tauri_plugin_window_state::StateFlags;
    // DECORATIONS exclu : la fenêtre est sans cadre (tauri.conf.json) ; restaurer l'ancien état ferait
    // réapparaître la barre de titre native. (Ancien état « avec cadre » déjà enregistré : ignoré.)
    StateFlags::all() & !StateFlags::VISIBLE & !StateFlags::DECORATIONS
}

fn save_window_state_now(window: &tauri::Window) {
    use tauri_plugin_window_state::AppHandleExt;
    if let Err(e) = window.app_handle().save_window_state(window_state_flags()) {
        eprintln!("[window-state] Sauvegarde impossible : {e}");
    }
}

// ── Point d'entrée ────────────────────────────────────────────────────────────

fn main() {
    if rustls::crypto::ring::default_provider().install_default().is_err() {
        startup_error::fatal(
            "Impossible d'initialiser le chiffrement réseau (rustls).\n\n\
             Réinstallez l'application ou contactez le support.",
        );
    }

    if let Err(e) = tauri::async_runtime::block_on(db::init()) {
        startup_error::fatal(&e);
    }
    // Cache des métadonnées distantes : retire les entrées expirées (jamais bloquant).
    tauri::async_runtime::block_on(commands::metadata_lookup::purge_cache_on_startup());
    tauri::async_runtime::block_on(commands::opensubtitles::purge_subtitle_cache_on_startup());
    // Proxy de lecture : supprime les `.part` orphelins (crash) et les extraits de plus de 24 h.
    services::media::proxy::purge_proxy_cache_on_startup();
    commands::groups::load_custom_groups_from_disk();
    commands::tech_tags::load_tech_tags_from_disk();
    commands::providers::load_providers_from_disk();
    commands::sources::load_sources_from_disk();
    let cfg = resolve_config(load_config());

    if !std::path::Path::new(&cfg.ffmpeg_path).exists() {
        eprintln!(
            "[startup] AVERTISSEMENT : ffmpeg introuvable à « {} ».\n\
             Configurez le chemin dans Paramètres › FFmpeg avant d'encoder.",
            cfg.ffmpeg_path
        );
    }

    // Clic droit de l'Explorateur : chemins reçus par ce lancement, réclamés par le front une fois prêt.
    commands::explorer_menu::queue_startup_args();

    tauri::Builder::default()
        // En premier (exigence du plugin) : un 2e lancement passe ses fichiers à la fenêtre ouverte, puis se ferme.
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            commands::explorer_menu::on_second_instance(app, argv, cwd);
        }))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build()) 
        .plugin(tauri_plugin_process::init())
        // Mémorise taille, position et état maximisé de la fenêtre entre deux lancements
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(window_state_flags())
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            // apparence
            commands::appearance::get_system_accent,
            commands::appearance::get_chrome_opaque,
            commands::appearance::show_snap_layouts,
            // clic droit de l'Explorateur
            commands::explorer_menu::take_launch_paths,
            commands::explorer_menu::get_explorer_menu,
            commands::explorer_menu::set_explorer_menu,
            // boutons de miniature (barre des tâches)
            commands::taskbar::set_taskbar_controls,
            commands::machine::read_machine_sensors,
            commands::machine::read_hardware_info,
            // settings
            commands::settings::load_config,
            commands::settings::save_config,
            commands::settings::load_encoding_prefs,
            commands::settings::save_encoding_prefs,
            commands::settings::get_effective_config,
            commands::settings::get_discord_field_catalog,
            commands::settings::get_bot_status,
            commands::settings::stop_bot,
            commands::settings::start_bot,
            commands::settings::load_stats,
            commands::settings::save_stats,
            commands::settings::load_encoded_files,
            commands::settings::reset_stats,
            commands::settings::delete_encode_sessions,
            commands::settings::delete_extract_sessions,
            commands::settings::delete_encoded_files,
            commands::settings::export_sessions,
            commands::settings::export_config,
            commands::settings::import_config,
            commands::backups::save_config_backup,
            commands::backups::list_config_backups,
            commands::backups::get_backups_dir,
            commands::backups::read_config_backup,
            commands::backups::delete_config_backup,
            commands::backups::get_backup_settings,
            commands::backups::set_backup_settings,
            commands::settings::reset_config,
            // encoding
            commands::encoding::check_ffmpeg,
            commands::encoder_test::test_encoder,
            commands::encoder_test::test_temporal_aq,
            commands::sample_encode::sample_encode,
            commands::sample_encode::cancel_sample_encode,
            commands::sample_encode::open_sample_encode,
            commands::ffmpeg_setup::detect_ffmpeg,
            commands::ffmpeg_setup::apply_ffmpeg_path,
            commands::ffmpeg_setup::check_ffmpeg_update,
            commands::ffmpeg_setup::fetch_ffmpeg_changelog,
            commands::ffmpeg_setup::download_ffmpeg,
            commands::ffmpeg_setup::cancel_ffmpeg_download,
            commands::metadata_lookup::lookup_kinds,
            commands::metadata_lookup::refresh_kind,
            commands::metadata_lookup::preview_tmdb_id,
            commands::metadata_lookup::search_tmdb,
            commands::metadata_lookup::test_metadata_connection,
            commands::metadata_lookup::get_metadata_cache_stats,
            commands::metadata_lookup::clear_metadata_cache,
            commands::metadata_lookup::list_metadata_cache,
            commands::metadata_lookup::delete_metadata_cache_entries,
            commands::opensubtitles::test_opensubtitles_connection,
            commands::opensubtitles::search_subtitles,
            commands::opensubtitles::download_subtitle,
            commands::opensubtitles::get_opensubtitles_quota,
            commands::opensubtitles::clear_subtitle_search_cache,
            commands::opensubtitles::compute_moviehash,
            commands::subtitles_save::choose_subtitle_dir,
            commands::subtitles_save::save_synced_subtitle,
            commands::asset_scope::allow_asset_once,
            commands::asset_scope::release_asset,
            commands::proxy::probe_playback,
            commands::proxy::start_proxy_generation,
            commands::proxy::cancel_proxy_generation,
            commands::proxy::get_proxy_state,
            commands::proxy::clear_proxy_cache,
            commands::waveform::audio_peaks,
            commands::waveform::audio_peaks_window,
            commands::waveform::prepare_audio_peaks,
            commands::waveform::cancel_prepare_audio_peaks,
            commands::waveform::cancel_audio_peaks,
            commands::preview_stream::preview_stream_start,
            commands::preview_stream::preview_frame,
            commands::preview_stream::warm_preview,
            commands::preview_stream::preview_stream_pause,
            commands::preview_stream::preview_stream_received,
            commands::preview_stream::preview_stream_stop,
            commands::encoding::analyze_file,
            commands::encoding::clean_filename,
            commands::encoding::start_encoding,
            commands::encoding::preview_ffmpeg_command,
            commands::encoding::cancel_encoding,
            commands::encoding::pause_encoding,
            commands::encoding::resume_encoding,
            commands::encoding::get_paused,
            commands::encoding::skip_encoding,
            commands::encoding::reorder_queue,
            // espace disque
            commands::disk::check_disk_space,
            commands::disk::estimate_batch,
            commands::disk::check_output_collisions,
            commands::disk::check_output_dirs,
            // files
            commands::files::get_default_output_dir,
            commands::files::dirs_exist,
            commands::files::create_dir,
            commands::files::resolve_startup_output_dir,
            commands::files::list_subtitle_tracks,
            commands::files::extract_subtitles,
            commands::files::extract_embedded_subtitle,
            commands::files::scan_folder,
            commands::files::expand_dropped_paths,
            commands::files::find_side_subtitles,
            commands::files::check_paths_exist,
            commands::files::file_size_mb,
            commands::files::apply_source_action,
            commands::files::preview_library_path,
            commands::files::apply_library_sort,
            commands::files::rename_files_in_place,
            commands::files::recover_from_crash,
            commands::files::cancel_subtitle_extraction,
            commands::files::reset_subtitle_extraction,
            commands::extraction::probe_extraction_plan,
            commands::extraction::run_extraction,
            commands::extraction::pause_extraction,
            commands::extraction::resume_extraction,
            commands::extraction::skip_extraction,
            commands::extraction::reveal_in_explorer,
            commands::files::generate_thumbnail,
            commands::files::measure_scene_quality,
            commands::files::cancel_scene_quality,
            // groupes de release
            commands::groups::get_known_groups,
            commands::groups::add_custom_group,
            commands::groups::remove_custom_group,
            // tags techniques
            commands::tech_tags::get_tech_tags,
            commands::tech_tags::add_custom_tech_tag,
            commands::tech_tags::remove_custom_tech_tag,
            commands::tech_tags::set_tech_tag_enabled,
            // providers de streaming
            commands::providers::get_providers,
            commands::providers::add_custom_provider,
            commands::providers::remove_custom_provider,
            commands::providers::set_provider_enabled,
            // sources
            commands::sources::get_sources,
            commands::sources::add_custom_source,
            commands::sources::remove_custom_source,
            commands::sources::set_source_enabled,
            commands::sources::set_source_aliases,
            // fenêtre
            commands::restart::restart_app,
            // notes de version
            commands::calendar::calendar_sync_enabled,
            commands::calendar::push_calendar_anime,
            commands::calendar::push_followed,
            commands::calendar::calendar_control,
            commands::changelog::fetch_all_release_notes,

            // discord
            commands::discord::get_discord_history,
            commands::discord::send_discord_notification,
            // action de fin de file
            commands::end_action::get_end_action,
            commands::end_action::set_end_action,
            commands::end_action::cancel_end_action,
            commands::end_action::run_end_action_now,
            commands::discord::send_discord_test_notification,
            commands::discord::preview_discord_embed,
            commands::discord::send_discord_start_notification,
            commands::discord::send_discord_file_done_notification,
            commands::discord::send_discord_error_notification,
            commands::discord::send_discord_stats_notification,
            commands::discord::get_discord_user_names,
            commands::discord::get_discord_channel_names,
            commands::discord::get_discord_guild_names,
            commands::discord::test_discord_token,
            commands::discord::test_discord_channel,
            commands::discord::test_discord_panel,
            commands::discord::test_discord_access,
            commands::discord::send_discord_progress_notification,
            // naming
            commands_lang_tags::set_lang_tag_mapping,
        ])
        .setup(move |app| {
            // Les User-Agent OpenSubtitles et Discord doivent porter la vraie version (tauri.conf.json).
            services::subtitles::opensubtitles::set_app_version(&app.package_info().version.to_string());

            // Boutons Pause / Passer / Annuler sous l'aperçu de l'app dans la barre des tâches (masqués hors encodage).
            services::taskbar::install(app.handle());

            // Extraits « Tester 30 s » restés d'une session interrompue.
            commands::sample_encode::cleanup();

            // Dossiers « RenCodeX-x.y.z-updater-… » laissés dans %TEMP% par les mises à jour passées (installeur compris).
            std::thread::spawn(utils::cleanup_updater_temp_dirs);

            // Entrées « Ouvrir avec / Ajouter à RenCodeX » : réécrites si l'option est active (chemin de l'exe à jour).
            commands::explorer_menu::refresh_on_startup();

            // Filet de sécurité : la fenêtre est créée cachée et affichée par le
            // frontend. Si celui-ci ne charge jamais, on la montre quand même.
            let fallback = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(tokio::time::Duration::from_secs(5)).await;
                if let Some(w) = fallback.get_webview_window("main") {
                    if !w.is_visible().unwrap_or(true) {
                        let _ = w.show();
                    }
                }
            });

            if !cfg.discord_bot_stopped
                && !cfg.discord_bot_token.is_empty()
                && !cfg.discord_cmd_channel_id.is_empty()
            {
                if let Ok(cmd_channel_id) = cfg.discord_cmd_channel_id.parse::<u64>() {
                    let token = cfg.discord_bot_token.clone();
                    let app_handle = app.handle().clone();
                    spawn_bot_supervisor(token, cmd_channel_id, app_handle);
                }
            }

            let app_handle = app.handle().clone();
            app.listen("config-saved", move |_| {
                let app2 = app_handle.clone();
                tauri::async_runtime::spawn(async move {
                    let cfg = resolve_config(load_config());
                    if cfg.discord_bot_stopped {
                        let mut guard = bot_token_slot().lock().unwrap_or_else(|e| e.into_inner());
                        if let Some(old) = guard.take() {
                            eprintln!("[Discord bot] Arrêt demandé (discord_bot_stopped), supervision stoppée.");
                            old.cancel();
                        }
                    } else if !cfg.discord_bot_token.is_empty()
                        && !cfg.discord_cmd_channel_id.is_empty()
                    {
                        if let Ok(id) = cfg.discord_cmd_channel_id.parse::<u64>() {
                            eprintln!("[Discord bot] Config mise à jour, redémarrage…");
                            spawn_bot_supervisor(cfg.discord_bot_token, id, app2);
                        }
                    } else {
                        let mut guard = bot_token_slot().lock().unwrap_or_else(|e| e.into_inner());
                        if let Some(old) = guard.take() {
                            eprintln!("[Discord bot] Config mise à jour, arrêt du bot…");
                            old.cancel();
                        }
                    }
                });
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                // Extraits « Tester 30 s » : test arrêté, fichiers temporaires supprimés.
                commands::sample_encode::cleanup();
                let is_encoding = crate::state::ENCODING.load(std::sync::atomic::Ordering::Acquire);

                if !is_encoding {
                    save_window_state_now(window);
                    // L'interface enregistre d'abord la saisie, les réglages et la file, puis détruit la fenêtre
                    // (`onCloseRequested`). Si elle ne répond pas, on ferme quand même.
                    api.prevent_close();
                    let window = window.clone();
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(tokio::time::Duration::from_secs(2)).await;
                        window.destroy().ok();
                    });
                    return;
                }

                api.prevent_close();

                let window = window.clone();
                tauri::async_runtime::spawn(async move {
                    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

                    let (tx, rx) = tokio::sync::oneshot::channel::<bool>();

                    window
                        .app_handle()
                        .dialog()
                        .message(
                            "Un encodage est en cours. Si vous fermez, il s'arrête et la copie incomplète est supprimée.\n\n\
                             Vos vidéos d'origine ne sont pas touchées. Vous retrouverez votre liste au prochain démarrage.",
                        )
                        .title("Fermer pendant l'encodage ?")
                        .buttons(MessageDialogButtons::OkCancelCustom(
                            "Fermer quand même".to_string(),
                            "Continuer l'encodage".to_string(),
                        ))
                        .show(move |confirmed| {
                            let _ = tx.send(confirmed);
                        });

                    let confirmed = rx.await.unwrap_or(false);

                    if !confirmed {
                        return;
                    }

                    let out_opt = crate::state::kill_ffmpeg_process();

                    if let Some(out_path) = out_opt {
                        tokio::time::sleep(tokio::time::Duration::from_millis(600)).await;
                        let _ = crate::utils::delete_partial_output(&out_path);
                    }
                    // Fermeture volontaire : le nettoyage est fait, pas un crash
                    crate::utils::clear_encode_marker();

                    save_window_state_now(&window);
                    window.destroy().ok();
                });
            }
        })
        .build(tauri::generate_context!())
        .unwrap_or_else(|e| {
            startup_error::fatal(&format!(
                "Impossible de démarrer l'interface : {e}\n\n\
                 Vérifiez que Microsoft Edge WebView2 Runtime est installé \
                 (https://developer.microsoft.com/microsoft-edge/webview2/)."
            ))
        })
        .run(|_app, event| {
            // Fermeture normale : la base est fermée proprement (point de contrôle WAL), sans quoi
            // data.db-wal et data.db-shm restaient à côté de data.db jusqu'au lancement suivant.
            if let tauri::RunEvent::Exit = event {
                tauri::async_runtime::block_on(crate::db::close());
            }
        });
}