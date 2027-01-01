[← Documentation](../README.md)

# Architecture

**Stack backend :** Rust (édition 2021), Tauri 2 (plugins shell, dialog, notification, fs, opener, updater, process, window-state), tokio, SeaORM + SQLite, jwalk, reqwest (rustls), Twilight 0.16 (gateway + HTTP Discord), `fs4`, crate `windows` (DPAPI, processus, alimentation).
**Stack frontend :** SvelteKit (adapter-static) + Svelte 5 (runes), Tailwind CSS 4, Skeleton UI, layerchart, lucide, marked + DOMPurify (notes de version), Vite 8, Vitest 5.
**Autres dépendances notables :** `trash` (corbeille Windows pour l'action sur la source). Le téléchargement de FFmpeg n'ajoute aucune crate : SHA-256 par `certutil`, extraction par `tar.exe` (repli PowerShell `Expand-Archive`).

```
RencodeX/
├── .github/workflows/
│   ├── ci.yml                    # PR / push main (hors *.md) : style guard, svelte-check, build, Vitest, Clippy, cargo test
│   ├── bump-version.yml          # Bump manuel (patch/minor/major) + commit + tag
│   └── release.yml               # Tests + build + publication (tauri-action)
├── scripts/                      # check-style.mjs · style-baseline.json (garde de style : couleurs en dur interdites)
├── shared/                       # Contrats et corpus partagés Rust ↔ TypeScript
│   ├── encode_job_contract.json
│   ├── filename_cases.json
│   ├── lang_tag_cases.json
│   └── lang_tag_default_mapping.json
├── update-proxy/                 # Cloudflare Worker : relais d'updater pour dépôt privé
│   ├── worker.js · wrangler.toml · .dev.vars.example
├── release-calendar/             # Cloudflare Worker : calendrier des sorties, pour Discord (bot dédié, ou celui de l'app après `npm run fusionner`) et la page Calendrier
│   ├── worker.js                 # Passages planifiés, message du jour, clics signés sur les boutons, `GET /calendar.json`, `PUT /anime` (animes envoyés par l'app), stockage KV
│   ├── relay.js                  # Durable Object : transmet à l'app ouverte les commandes reçues par le Worker (WebSocket)
│   ├── sources.js · calendar.js  # Lecture TMDB (séries, films) · dates, fusion et rendu (sans réseau)
│   ├── set-secrets.mjs           # `npm run secrets` : vérifie le bot, envoie les logos, enregistre les secrets, relie les boutons
│   ├── link-app.mjs              # `npm run lier` : clé qui autorise l'app de ce PC à envoyer ses animes
│   └── preview.mjs               # `npm run apercu` : calendrier dans le terminal, sans rien publier
├── src-tauri/
│   ├── tauri.conf.json · Cargo.toml · build.rs · capabilities/default.json · icons/
│   ├── tests/                    # 23 fichiers (22 suites + `isolated.rs`), 264 tests
│   └── src/
│       ├── main.rs               # Entrée Tauri, plugins, invoke_handler, supervision du bot, fermeture protégée, état de fenêtre
│       ├── lib.rs                # Exporte les modules pour les tests d'intégration
│       ├── models.rs             # AppConfig, EncodingPrefs, EncodeJob, DefaultAudioRules, rapports de vérification, Stats…
│       ├── state.rs              # Atomiques (cancel/pause/skip/PID/progression), META, file d'attente, kill/suspend FFmpeg
│       ├── db.rs                 # SQLite/SeaORM : init, migrations SQL, migration stats.json, stats, historique, reset
│       ├── crypto.rs             # Chiffrement DPAPI du token Discord
│       ├── utils.rs              # Chemins, FFmpeg, resolve_config, langues, Title Case, sanitize, marqueur de crash
│       ├── startup_error.rs      # Erreur fatale au démarrage (startup-error.log + boîte de dialogue)
│       ├── commands_lang_tags.rs # set_lang_tag_mapping
│       ├── commands/             # settings · backups · encoding · encoder_test · ffmpeg_setup · files · extraction · disk
│       │                         # discord · groups · tech_tags · providers · sources · restart · changelog
│       ├── services/
│       │   ├── media/            # analyse, arguments FFmpeg, boucle d'encodage (`media::…` ré-exporte tout)
│       │   │   ├── mod.rs            # start_encoding : file, progression, notifications, vérification
│       │   │   ├── analyze.rs        # ffprobe → FileAnalysis (pistes, HDR / Dolby Vision, chapitres)
│       │   │   ├── ffmpeg_args.rs    # build_ffmpeg_args, pistes par défaut, affichage de la commande
│       │   │   ├── metadata_args.rs  # titres, tags globaux, chapitres, pièces jointes, mention « encodeur »
│       │   │   └── collisions.rs     # collisions de sortie, « si le fichier existe », numérotation
│       │   ├── probe.rs          # Sondage ffprobe du fichier produit
│       │   ├── verify.rs         # Vérification post-encodage (22 critères) et rapport
│       │   ├── quality.rs        # Score VMAF / SSIM (seconde exécution FFmpeg)
│       │   ├── audio_levels.rs   # Volume audio de la sortie (muet, écrêtage)
│       │   ├── size_guard.rs     # Garde « sortie ≥ source »
│       │   ├── source_action.rs  # Action sur la source (conserver / déplacer / corbeille)
│       │   ├── eta.rs            # Estimateur de vitesse / temps restant (pur)
│       │   ├── disk_space.rs     # Estimation taille/durée, espace libre (logique pure)
│       │   ├── default_audio.rs  # Choix de la piste audio par défaut (pur)
│       │   ├── power.rs          # Blocage de la mise en veille pendant un lot
│       │   ├── notify.rs         # Envoi HTTP des embeds Discord (retry 429)
│       │   ├── discord_embed.rs  # Construction des embeds
│       │   ├── discord_history.rs # Derniers messages d\'encodage envoyés ou refusés (page Bot Discord)
│       │   ├── discord_relay.rs  # Réception des commandes par le relais du Worker (bot unique, PC relié)
│       │   ├── discord_bot.rs    # Bot Twilight : commandes, panneau, whitelist, rate limit
│       │   └── discord_fields.rs # Catalogue des champs d'embed
│       ├── naming/               # filename.rs · regex.rs · lang_tags.rs
│       ├── entities/             # stats · encode_sessions · extract_sessions · file_records · encoded_files
│       └── migrations/           # m20240101_000001_init.sql … _000004_session_video_codec.sql
├── src/
│   ├── routes/                   # +layout.svelte/.ts · +page.svelte (shell : Accueil + fenêtres d'outils, barre de menus)
│   ├── ui/                       # Composants (import #components)
│   │   ├── AppWindow · MenuBar · CommandPalette · TopBar · WindowControls · FileTable · ProgressStrip · FilesSummary
│   │   ├── TasksPopover · PreflightPopover · DockAlerts · UpdateBadge · TourOverlay · GlobalTooltip · ShortcutManager · KeyCapture
│   │   ├── base/        composants de base (Button, Menu, Modal, Tabs, SettingRow…)
│   │   ├── windows/     un wrapper par fenêtre d'outil (WINDOWS_CONTENT) : une section, sans barre latérale · WindowBody
│   │   ├── inspector/   InspectorPanel + onglets Infos · Nommage (id `apercu`) · Vérification · Pistes · Chapitre · Commande · Configuration
│   │   ├── fileTable/   FileListRow · StatusPill · InlineRename · édition des chapitres…
│   │   ├── menus/       FileContextMenu · GlobalContextMenu
│   │   ├── modals/      FileInfoModal · FileFfmpegModal · FileRenameModal · FileErrorModal · BatchSummaryModal
│   │   │                ConfigTransferModal · PresetImportModal · SimilarApplyModal · FfmpegSetupModal · OnboardingModal
│   │   ├── encoding/    Presets · PresetWizard · Audio · Pistes · Langues · Sous-titres · Conteneur · AutoPresetRules · ContentKindProfiles · PresetCompare · VerifyTab
│   │   ├── extraction/  ExtractionDrawer · List · Options · Foot
│   │   ├── verify/      VerifyBadge · VerifySummary · QualityBadge · QualitySummary
│   │   ├── renaming/    Template · LangTags · Format · Groups · Exclusions · Preview…
│   │   ├── dashboard/   Encodage · Extraction · Historique · Fichiers · CompressionChart
│   │   ├── setting/     Apparence · Notifications · FFmpeg · Chemins · Raccourcis · Discord (Bot/Notifications) · Sauvegardes · Réinitialisation · À propos · Journal des modifications
│   │   └── Log/         LogConsole
│   └── lib/
│       ├── actions/               # draggable (fenêtres déplaçables), configTransfer, presetTransfer, listAnimate
│       ├── fileTable/             # Logique pure testée : sortFilter · selection · columns · statusView · queueOrder · rowDrag · fileDrop…
│       ├── inspector/             # Modèles purs de l'inspecteur : pistes, chapitres, infos, commande, configuration…
│       ├── stores/                # Regroupés par domaine : app/ · appearance/ · encoding/ · extraction/ · files/ · prefs/ ; à la racine : encoder.svelte.ts (façade), types.ts, naming.ts
│       └── taskbar*.ts · motion.ts · utils.ts · window.ts · searchHighlight.ts
└── static/ · svelte.config.js · vite.config.ts · tsconfig.json · package.json
```

## Flux d'un encodage

```
Ajout de fichiers (dialogue / glisser-déposer / scan de dossier)
   └─ analyze_file (ffprobe, analyses concurrentes) ─► streams, langues, HDR, durée
Réglages (preset, audio, sous-titres, nommage) ─► nom de sortie (clean_filename + naming.ts)
Lancement ─► check_disk_space (avertit / demande confirmation) ─► start_encoding
   └─ pour chaque job : détection de collision ─► marqueur de crash ─► FFmpeg (-progress pipe:1)
        ├─ events : encode-progress · encode-file-done · encode-warning · output-collision
        ├─ pause/reprise (NtSuspend/ResumeProcess) · skip · annulation (+ suppression du partiel)
        ├─ après chaque fichier : vérification (probe, critères, volume audio) ─► score VMAF/SSIM (optionnel)
        │     ─► garde de taille ─► action sur la source (seulement si rapport OK)
        └─ db::record_encoded_file ─► notifications Windows + Discord
   └─ fin de file ─► encode-done ─► résumé Discord ─► statistiques SQLite
```

## Commandes Tauri exposées (95)

| Module | Commandes |
| ------ | --------- |
| settings | `load_config` `save_config` `load_encoding_prefs` `save_encoding_prefs` `get_effective_config` `get_discord_field_catalog` `get_bot_status` `stop_bot` `start_bot` `load_stats` `save_stats` `load_encoded_files` `reset_stats` `export_sessions` `export_config` `import_config` `reset_config` |
| backups | `save_config_backup` `list_config_backups` `get_backups_dir` `read_config_backup` `delete_config_backup` `get_backup_settings` `set_backup_settings` |
| encoding | `check_ffmpeg` `analyze_file` `clean_filename` `start_encoding` `preview_ffmpeg_command` `cancel_encoding` `pause_encoding` `resume_encoding` `get_paused` `skip_encoding` `reorder_queue` |
| encoder_test | `test_encoder` |
| ffmpeg_setup | `detect_ffmpeg` `apply_ffmpeg_path` `check_ffmpeg_update` `fetch_ffmpeg_changelog` `download_ffmpeg` `cancel_ffmpeg_download` |
| disk | `check_disk_space` `estimate_batch` `check_output_collisions` |
| files | `get_default_output_dir` `resolve_startup_output_dir` `list_subtitle_tracks` `extract_subtitles` `scan_folder` `expand_dropped_paths` `check_paths_exist` `apply_source_action` `recover_from_crash` `cancel_subtitle_extraction` `reset_subtitle_extraction` `generate_thumbnail` |
| extraction | `probe_extraction_plan` `run_extraction` `pause_extraction` `resume_extraction` `skip_extraction` `reveal_in_explorer` |
| groups | `get_known_groups` `add_custom_group` `remove_custom_group` |
| tech_tags | `get_tech_tags` `add_custom_tech_tag` `remove_custom_tech_tag` `set_tech_tag_enabled` |
| providers | `get_providers` `add_custom_provider` `remove_custom_provider` `set_provider_enabled` |
| sources | `get_sources` `add_custom_source` `remove_custom_source` `set_source_enabled` `set_source_aliases` |
| restart | `restart_app` |
| changelog | `fetch_all_release_notes` |
| discord | `send_discord_notification` `send_discord_test_notification` `preview_discord_embed` `send_discord_start_notification` `send_discord_file_done_notification` `send_discord_error_notification` `send_discord_stats_notification` `get_discord_user_names` `test_discord_token` `test_discord_channel` `test_discord_panel` `test_discord_access` `send_discord_progress_notification` |
| naming | `set_lang_tag_mapping` |

## Événements Tauri émis par le backend

| Événement                                             | Émis quand                                                               |
| ----------------------------------------------------- | ------------------------------------------------------------------------ |
| `encode-progress`                                     | Progression du fichier courant (index, %, vitesse, ETA fichier et total) |
| `encode-file-done`                                    | Fin d'un fichier (ok / error / cancelled / skipped), avec rapport de vérification, garde de taille et action sur la source |
| `encode-done`                                         | Fin de la file                                                           |
| `encode-paused` / `encode-cancelled`                  | Pause/reprise ou annulation (notamment depuis Discord)                   |
| `encode-warning`                                      | Repli audio (aucune piste ne correspond aux langues) et autres avertissements |
| `encode-quality-start` / `encode-quality-done`        | Début / fin du calcul du score VMAF / SSIM                               |
| `output-collision`                                    | Sortie déjà existante ou en doublon dans la file                         |
| `output-renamed`                                      | Sortie numérotée pour éviter une collision                               |
| `partial-file-deleted` / `partial-file-delete-failed` | Résultat de la suppression du fichier partiel                            |
| `scan-progress`                                       | Progression d'un scan de dossier (limitée à un événement / 120 ms)       |
| `subextract-progress`                                 | Progression de l'extraction de sous-titres                               |
| `ffmpeg-download-progress`                            | Progression du téléchargement de FFmpeg                                  |
| `config-saved`                                        | Configuration sauvegardée (redémarre/arrête le bot)                      |
| `discord-bot-connected` / `-disconnected` / `-error`  | État du bot                                                              |
| `discord-unauthorized`                                | Commande ou bouton refusé par la liste blanche                           |
