# RenCodeX — Tauri 2 · Svelte 5 · Rust

Encodeur vidéo desktop **H265/HEVC NVENC** pour **Windows 10/11 x64** (Windows uniquement), avec nettoyage et renommage intelligents des fichiers, règles audio/sous-titres par codec, estimations de taille et de durée, notifications Discord, bot de contrôle à distance et mises à jour intégrées.

> **Version documentée : 1.2.6.** La source de vérité de la version est `src-tauri/tauri.conf.json` (synchronisée avec `package.json` par le workflow de bump). `src-tauri/Cargo.toml` reste volontairement à `1.0.3` : il n'est pas modifié par le bump (cache Rust).
>
> Dernier état analysé : commit `6329cbe` (bump 1.2.6) ; dernier changement fonctionnel `b430f0f` (export/import de configuration, schéma 2). 270 commits, du 1ᵉʳ septembre au 10 octobre 2026.
>
> Les points marqués ⚠️ sont des hypothèses ou des éléments non vérifiables dans le code.

---

## Table des matières

- [Prérequis](#prérequis)
- [Installation](#installation)
- [Configuration FFmpeg](#configuration-ffmpeg)
- [Développement, tests & build](#développement-tests--build)
- [Architecture](#architecture)
- [Fonctionnalités](#fonctionnalités)
- [Interface](#interface)
- [Apparence & thèmes](#apparence--thèmes)
- [Animations](#animations)
- [Raccourcis clavier](#raccourcis-clavier)
- [Nommage des fichiers de sortie](#nommage-des-fichiers-de-sortie)
- [Encodage vidéo](#encodage-vidéo)
- [Estimations & espace disque](#estimations--espace-disque)
- [Audio](#audio)
- [Sous-titres](#sous-titres)
- [Miniatures](#miniatures)
- [Presets d'encodage](#presets-dencodage)
- [Discord](#discord)
- [Stockage & configuration](#stockage--configuration)
- [Import / Export](#import--export)
- [Mises à jour & releases](#mises-à-jour--releases)
- [Tests](#tests)
- [Notes techniques](#notes-techniques)
- [Limitations connues](#limitations-connues)
- [Historique des évolutions](#historique-des-évolutions)
- [Licence](#licence)

---

## Prérequis

| Outil            | Version                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------ |
| Windows          | 10 / 11 (x64)                                                                                          |
| GPU              | NVIDIA **Kepler+** (GTX 600 et plus) avec NVENC HEVC                                                   |
| FFmpeg + ffprobe | 6.x avec `hevc_nvenc` (ffprobe doit être dans le même dossier que ffmpeg)                              |
| Rust             | toolchain **stable** (aucun `rust-version` déclaré ; la CI utilise `dtolnay/rust-toolchain@stable`) ⚠️ |
| Node.js          | **22** (version utilisée par la CI) ⚠️ minimum exact non déclaré                                       |
| Outils C++       | Visual Studio Build Tools 2022, charge « Desktop development with C++ »                                |
| WebView2         | Inclus avec Windows 11                                                                                 |

```powershell
winget install Microsoft.VisualStudio.2022.BuildTools
```

Seuls les paquets `msi` et `nsis` sont produits (`bundle.targets`). Le projet n'est pas conçu pour une autre plateforme : DPAPI, `NtSuspendProcess`/`NtResumeProcess`, `SetThreadExecutionState`, DWM et les chemins `\` sont propres à Windows.

---

## Installation

### Utilisateur

Installer le `.msi` ou l'installateur NSIS produit par la release (voir [Mises à jour & releases](#mises-à-jour--releases)). ⚠️ Le dépôt est déclaré **privé** dans `update-proxy/wrangler.toml` : l'accès aux releases dépend de vos droits sur le dépôt.

### Développeur

```powershell
git clone https://github.com/Alexl3004/RencodeX.git
cd RencodeX
npm install
```

---

## Configuration FFmpeg

Le chemin est résolu dans cet ordre (le premier qui existe gagne) :

1. variable d'environnement `RENCODEX_FFMPEG_PATH` ;
2. `ffmpeg_path` dans `%APPDATA%\RenCodeX\config.json` (modifiable dans Paramètres → FFmpeg) ;
3. `C:\Outil\ffmpeg\bin\ffmpeg.exe` ;
4. `ffmpeg` dans le `PATH`.

`ffprobe.exe` est cherché à côté de `ffmpeg`, sinon dans le `PATH`. Au tout premier lancement, un **assistant de configuration** en 3 étapes (FFmpeg, dossier de sortie par défaut, préréglage par défaut) s'ouvre ; il ne s'affiche pas pour un utilisateur ayant déjà choisi un préréglage ou un dossier, et reste rouvrable depuis Paramètres → FFmpeg (« Relancer l'assistant de configuration »). Paramètres → FFmpeg propose un bouton **Tester l'encodeur** (`test_encoder`) : encode 1 s de mire en `hevc_nvenc` main10 (sortie jetée) et explique l'échec courant (pilote NVIDIA absent ou trop ancien, FFmpeg sans NVENC, session refusée). Il propose aussi de **mettre à jour** FFmpeg : `check_ffmpeg_update` compare la version (`major.minor`) du FFmpeg utilisé (chemin configuré, où qu'il soit, sinon l'installation `%APPDATA%\RenCodeX\ffmpeg`) à la dernière build stable BtbN listée dans `checksums.sha256`, sans rien télécharger. L'installation réutilise `download_ffmpeg` (SHA-256 vérifié) : la build stable est placée dans `%APPDATA%\RenCodeX\ffmpeg` et le chemin configuré y est basculé ; un FFmpeg externe n'est jamais modifié. Le bouton « Voir les nouveautés » (`fetch_ffmpeg_changelog`) affiche les entrées du `Changelog` officiel FFmpeg entre votre version et la stable. Une vérification discrète (ligne de log) a lieu ~20 s après le démarrage. Une build `master` ou à numéro non reconnu est signalée « non comparable » mais peut être réinstallée en stable. Au démarrage, l'application vérifie FFmpeg (`check_ffmpeg`) et écrit la version ou un avertissement dans les logs.

### Variables d'environnement

| Variable                       | Rôle                   | Priorité                                                              |
| ------------------------------ | ---------------------- | --------------------------------------------------------------------- |
| `RENCODEX_FFMPEG_PATH`         | Chemin de ffmpeg       | **Prioritaire** sur la config UI                                      |
| `RENCODEX_DISCORD_TOKEN`       | Token du bot           | Repli si le champ est vide dans l'UI (active aussi `discord_enabled`) |
| `RENCODEX_DISCORD_LOG_CHANNEL` | Salon de notifications | Repli si vide dans l'UI                                               |
| `RENCODEX_DISCORD_CMD_CHANNEL` | Salon de commandes     | Repli si vide dans l'UI                                               |

Quand une de ces variables prend effet, Paramètres → FFmpeg et Discord › Connexion affichent une note « Surchargé par… » / « Champ vide : … vient de… » sous le champ concerné. L'application ne recopie jamais le token dans une variable d'environnement.

---

## Développement, tests & build

```powershell
npm run tauri dev          # développement (hot-reload, port 5173)

npm test                   # Vitest (svelte-kit sync && vitest run)
npm run test:watch         # Vitest en mode watch

cd src-tauri
cargo test                 # tests d'intégration Rust

npm run tauri build        # production : .msi + NSIS dans src-tauri/target/release/bundle/
```

- `tauri::generate_context!` exige que `frontendDist` (`../build`) existe, même pour `cargo test` : si le frontend n'est pas construit, créer un dossier `build/` vide.
- Profils dev/test : `debug = "line-tables-only"` et dépendances optimisées (`opt-level = 1`) pour accélérer l'édition de liens et les tests DB.

| Script npm | Commande                        |
| ---------- | ------------------------------- |
| `dev`      | `vite dev`                      |
| `build`    | `vite build` (adapter-static)   |
| `preview`  | `vite preview`                  |
| `test`     | `svelte-kit sync && vitest run` |
| `tauri`    | `tauri` (CLI)                   |

---

## Architecture

**Stack backend :** Rust (édition 2021), Tauri 2 (plugins shell, dialog, notification, fs, opener, updater, process, window-state), tokio, SeaORM + SQLite, jwalk, reqwest (rustls), Twilight 0.16 (gateway + HTTP Discord), `fs4`, crate `windows` (DPAPI, processus, alimentation).
**Stack frontend :** SvelteKit (adapter-static) + Svelte 5 (runes), Tailwind CSS 4, Skeleton UI, layerchart, lucide, ldrs, marked + DOMPurify (notes de version), Vite 8, Vitest 5.

```
RencodeX/
├── .github/workflows/
│   ├── bump-version.yml          # Bump manuel (patch/minor/major) + commit + tag
│   └── release.yml               # Tests + build + publication (tauri-action)
├── shared/                       # Contrats et corpus partagés Rust ↔ TypeScript
│   ├── encode_job_contract.json
│   ├── filename_cases.json
│   ├── lang_tag_cases.json
│   └── lang_tag_default_mapping.json
├── update-proxy/                 # Cloudflare Worker : relais d'updater pour dépôt privé
│   ├── worker.js · wrangler.toml · .dev.vars.example
├── src-tauri/
│   ├── tauri.conf.json · Cargo.toml · build.rs · capabilities/default.json · icons/
│   ├── tests/                    # 22 fichiers de tests d'intégration
│   └── src/
│       ├── main.rs               # Entrée Tauri, plugins, invoke_handler, supervision du bot, fermeture protégée
│       ├── lib.rs                # Exporte les modules pour les tests d'intégration
│       ├── models.rs             # AppConfig, EncodingPrefs, EncodeJob, DefaultAudioRules, Stats…
│       ├── state.rs              # Atomiques (cancel/pause/skip/PID/progression), META, file d'attente, kill/suspend FFmpeg
│       ├── db.rs                 # SQLite/SeaORM : init, DDL, migration stats.json, stats, historique, reset
│       ├── crypto.rs             # Chiffrement DPAPI du token Discord
│       ├── utils.rs              # Chemins, FFmpeg, resolve_config, langues, Title Case, sanitize, marqueur de crash
│       ├── commands_lang_tags.rs # set_lang_tag_mapping
│       ├── commands/             # settings · encoding · files · disk · discord · groups · tech_tags · providers · sources · window · changelog
│       ├── services/
│       │   ├── media/            # analyse, arguments FFmpeg, boucle d'encodage (`media::…` ré-exporte tout)
│       │   │   ├── mod.rs            # start_encoding : file, progression, notifications
│       │   │   ├── analyze.rs        # ffprobe → FileAnalysis (pistes, HDR / Dolby Vision, chapitres)
│       │   │   ├── ffmpeg_args.rs    # build_ffmpeg_args, pistes par défaut, affichage de la commande
│       │   │   ├── metadata_args.rs  # titres, tags globaux, chapitres, pièces jointes, mention « encodeur »
│       │   │   └── collisions.rs     # collisions de sortie, « si le fichier existe », numérotation
│       │   ├── eta.rs            # Estimateur de vitesse / temps restant (pur)
│       │   ├── disk_space.rs     # Estimation taille/durée, espace libre (logique pure)
│       │   ├── default_audio.rs  # Choix de la piste audio par défaut (pur)
│       │   ├── power.rs          # Blocage de la mise en veille pendant un lot
│       │   ├── notify.rs         # Embeds Discord (HTTP, retry 429)
│       │   ├── discord_bot.rs    # Bot Twilight : commandes, panneau, whitelist, rate limit
│       │   └── discord_fields.rs # Catalogue des champs d'embed
│       ├── naming/               # filename.rs · regex.rs · lang_tags.rs
│       ├── entities/             # stats · encode_sessions · extract_sessions · file_records · encoded_files
│       └── migrations/m20240101_000001_init.sql
├── src/
│   ├── routes/                   # +layout.svelte/.ts · +page.svelte (shell : Accueil + fenêtres d'outils, barre de menus)
│   ├── ui/                       # Composants (import #components)
│   │   ├── TopBar · FileToolbar · FileTable · ProgressStrip · FilesSummary · OutputDirPicker
│   │   ├── ShortcutManager · KeyCapture · ShortcutKbd · SidebarToggle (Logs uniquement)
│   │   ├── windows/   un wrapper par fenêtre d'outil (WINDOWS_CONTENT) : une section, sans barre latérale · WindowBody · SaveBar
│   │   ├── Log/LogConsole · menus/FileContextMenu · popovers/LangSelector · fileTable/*
│   │   ├── modals/    FileInfoModal · FileFfmpegModal · FileLangModal · FileRenameModal · ThumbnailModal
│   │   ├── encoding/  Presets · Video · Audio · Container · Subtitles · Languages · DefaultAudio · DefaultSubs · PresetCompare
│   │   ├── renaming/  Tags · LangTags · Template · Format · Team · Groups(Exclusions/Sources) · Preview
│   │   ├── dashboard/ Encodage · Extraction · Historique · Fichiers · CompressionChart
│   │   └── setting/   Apparence (thème, taille, couleurs d'état, animations) · Notifications · FFmpeg · Chemins · Raccourcis · Discord(Bot/Notifications) · Sauvegardes (export / import inclus)  (Aide : « À propos » = `AboutTab`, « Journal des modifications » = `Changelog`)
│   └── lib/
│       ├── actions/draggable.ts   # Modales déplaçables / redimensionnables
│       ├── fileTable/             # Logique pure testée : sortFilter · selection · columns · langs · statusView · queueOrder · rowDrag · fileDrop
│       ├── stores/                # Regroupés par domaine : app/ · appearance/ · encoding/ · files/ · prefs/ ; à la racine : encoder.svelte.ts (façade), types.ts, naming.ts
│       └── utils.ts · window.ts · searchHighlight.ts
└── static/ · svelte.config.js · vite.config.ts · tsconfig.json · package.json
```

### Flux d'un encodage

```
Ajout de fichiers (dialogue / glisser-déposer / scan de dossier)
   └─ analyze_file (ffprobe, analyses concurrentes) ─► streams, langues, HDR, durée
Réglages (preset, audio, sous-titres, nommage) ─► nom de sortie (clean_filename + naming.ts)
Lancement ─► check_disk_space (avertit / demande confirmation) ─► start_encoding
   └─ pour chaque job : détection de collision ─► marqueur de crash ─► FFmpeg (-progress pipe:1)
        ├─ events : encode-progress · encode-file-done · encode-warning · output-collision
        ├─ pause/reprise (NtSuspend/ResumeProcess) · skip · annulation (+ suppression du partiel)
        └─ db::record_encoded_file ─► notifications Windows + Discord
   └─ fin de file ─► encode-done ─► résumé Discord ─► statistiques SQLite
```

### Commandes Tauri exposées (73)

| Module    | Commandes                                                                                                                                                                                                                                                                                                                    |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| settings  | `load_config` `save_config` `load_encoding_prefs` `save_encoding_prefs` `get_effective_config` `get_discord_field_catalog` `get_bot_status` `stop_bot` `start_bot` `load_stats` `save_stats` `load_encoded_files` `reset_stats` `export_sessions` `export_config` `import_config`                                            |
| encoding  | `check_ffmpeg` `test_encoder` `analyze_file` `clean_filename` `start_encoding` `preview_ffmpeg_command` `cancel_encoding` `pause_encoding` `resume_encoding` `get_paused` `skip_encoding` `reorder_queue`                                                                                                                                   |
| disk      | `check_disk_space` `estimate_batch`                                                                                                                                                                                                                                                                                          |
| files     | `get_default_output_dir` `resolve_startup_output_dir` `list_subtitle_tracks` `extract_subtitles` `scan_folder` `expand_dropped_paths` `check_paths_exist` `recover_from_crash` `cancel_subtitle_extraction` `reset_subtitle_extraction` `generate_thumbnail`                                                                 |
| groups    | `get_known_groups` `add_custom_group` `remove_custom_group`                                                                                                                                                                                                                                                                  |
| tech_tags | `get_tech_tags` `add_custom_tech_tag` `remove_custom_tech_tag` `set_tech_tag_enabled`                                                                                                                                                                                                                                        |
| providers | `get_providers` `add_custom_provider` `remove_custom_provider` `set_provider_enabled`                                                                                                                                                                                                                                        |
| sources   | `get_sources` `add_custom_source` `remove_custom_source` `set_source_enabled` `set_source_aliases`                                                                                                                                                                                                                           |
| window    | `set_titlebar_color`                                                                                                                                                                                                                                                                                                         |
| changelog | `fetch_all_release_notes`                                                                                                                                                                                                                                                                                                    |
| discord   | `send_discord_notification` `send_discord_start_notification` `send_discord_file_done_notification` `send_discord_error_notification` `send_discord_stats_notification` `send_discord_progress_notification` `get_discord_user_names` `test_discord_token` `test_discord_channel` `test_discord_panel` `test_discord_access` |
| naming    | `set_lang_tag_mapping`                                                                                                                                                                                                                                                                                                       |

### Événements Tauri émis par le backend

| Événement                                             | Émis quand                                                               |
| ----------------------------------------------------- | ------------------------------------------------------------------------ |
| `encode-progress`                                     | Progression du fichier courant (index, %, vitesse, ETA fichier et total) |
| `encode-file-done`                                    | Fin d'un fichier (ok / error / cancelled / skipped)                      |
| `encode-done`                                         | Fin de la file                                                           |
| `encode-paused` / `encode-cancelled`                  | Pause/reprise ou annulation (notamment depuis Discord)                   |
| `encode-warning`                                      | Repli audio (aucune piste ne correspond aux langues)                     |
| `output-collision`                                    | Sortie déjà existante ou en doublon dans la file                         |
| `partial-file-deleted` / `partial-file-delete-failed` | Résultat de la suppression du fichier partiel                            |
| `scan-progress`                                       | Progression d'un scan de dossier (limitée à un événement / 120 ms)       |
| `config-saved`                                        | Configuration sauvegardée (redémarre/arrête le bot)                      |
| `discord-bot-connected` / `-disconnected` / `-error`  | État du bot                                                              |
| `discord-unauthorized`                                | Commande ou bouton refusé par la liste blanche                           |

---

## Fonctionnalités

| Fonctionnalité                                                                                                                                    | Statut                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Ajout par dialogue, glisser-déposer (fichiers **et dossiers**), scan récursif (profondeur 32, `jwalk`) — extensions `mp4` `mkv` `avi` `mov` `flv` | ✅                                                       |
| Analyse ffprobe concurrente (de 2 à 8 analyses selon les cœurs logiques)                                                                          | ✅                                                       |
| Modale d'infos : détails par piste (profil, pix_fmt, profondeur, débit, canaux, ratio…), Dolby Vision (profil/niveau/RPU), chapitres et tags globaux du conteneur | ✅ |
| Éditeur de chapitres (panneau de pistes) : renommer, supprimer, ajouter un chapitre à un timecode précis, décaler un début (double-clic sur le timecode), fusionner avec le suivant, importer / exporter en fichier texte (format OGM de MKVToolNix ; l'import lit aussi `0:00 Titre`), ou générer un chapitre toutes les N minutes quand il n'y en a pas ; relus par FFmpeg via un fichier FFMETADATA temporaire | ✅ |
| Analyse ffprobe robuste : message d'erreur explicite (stderr), durée de repli (flux / tag `DURATION`), fps correct en VFR (`avg_frame_rate`) | ✅ |
| Détection HDR10 / HDR10+ / HLG / Dolby Vision (nom de fichier d'abord ; sinon métadonnées ffprobe : `side_data_list`, profil DV, combinaisons `DV HDR10`, `DV HLG`…) | ✅ |
| Encodage H265 NVENC (`-cq`, preset p1–p7, `main10`, `p010le`), AQ spatiale/temporelle, multipass                                                  | ✅                                                       |
| Mode vidéo **copie** (remux sans réencodage)                                                                                                      | ✅                                                       |
| Préservation HDR (primaires, transfert, espace colorimétrique, `color_range tv`) et option Dolby Vision                                           | ✅                                                       |
| Conteneur MKV ou MP4                                                                                                                              | ✅                                                       |
| Règles audio par codec source (copie / AAC, AC3, Opus)                                                                                            | ✅                                                       |
| Règles sous-titres par codec source (copie / SRT, ASS, `mov_text`)                                                                                | ✅                                                       |
| Sous-titres externes `.srt` / `.ass` (ajout manuel par fichier)                                                                                   | ✅                                                       |
| Piste audio par défaut pilotée par règles ordonnées                                                                                               | ✅                                                       |
| Piste de sous-titres par défaut (langue, ou aucune)                                                                                               | ✅                                                       |
| Extraction de sous-titres (SRT/ASS), annulable                                                                                                    | ✅                                                       |
| 6 presets intégrés + presets d'encodage **personnalisés** + presets audio personnalisés                                                           | ✅                                                       |
| Comparaison de presets (`PresetCompare`)                                                                                                          | ✅                                                       |
| Préréglage d'encodage **par fichier** (menu contextuel, colonne « Préréglage », multi-sélection)                                                  | ✅                                                       |
| Nommage par tags (14 tags, ordre et activation configurables) **ou** par template libre (film / série / anime)                                    | ✅                                                       |
| Tags de langue éditables (règles + alias + régions VFF/VFQ)                                                                                       | ✅                                                       |
| Listes personnalisables : groupes de release, tags techniques, providers, sources (+ alias)                                                       | ✅                                                       |
| Renommage par fichier (inline `F2`, fenêtre dédiée) avec aperçu                                                                                   | ✅                                                       |
| Détection des collisions de nom de sortie                                                                                                         | ✅                                                       |
| Pré-vérification d'espace disque + estimation taille/durée du lot                                                                                 | ✅                                                       |
| ETA par vitesse marginale (fenêtre glissante)                                                                                                     | ✅                                                       |
| Pause / reprise, skip, annulation avec suppression du partiel                                                                                     | ✅                                                       |
| Réordonnancement de la file, y compris pendant l'encodage (fichiers non démarrés)                                                                 | ✅                                                       |
| Mise en veille bloquée pendant un lot                                                                                                             | ✅                                                       |
| Récupération après crash (suppression du fichier partiel)                                                                                         | ✅                                                       |
| Restauration de la session de fichiers au démarrage                                                                                               | ✅                                                       |
| Fermeture protégée pendant un encodage                                                                                                            | ✅                                                       |
| Notifications Windows natives (fichier terminé, échec, annulé, ignoré, file terminée)                                                             | ✅                                                       |
| Aperçu de la commande FFmpeg d'un fichier                                                                                                         | ✅                                                       |
| Miniatures source / encodé multi-frames avec comparaison                                                                                          | ✅                                                       |
| Statistiques (encodage, extraction, historique des sessions, détail par fichier, records)                                                         | ✅                                                       |
| Export des sessions (CSV / JSON)                                                                                                                  | ✅                                                       |
| Export / import de configuration par section (schéma 2)                                                                                           | ✅                                                       |
| Notifications Discord riches (5 types, champs et notes configurables)                                                                             | ✅                                                       |
| Bot Discord (commandes `!…`, panneau à boutons, liste blanche, rate limit, reconnexion)                                                           | ✅                                                       |
| Thème sombre/clair, 14 palettes, thèmes personnalisés, couleur de barre de titre                                                                  | ✅ (barre de titre : Windows 11 build 22000+ uniquement) |
| Réglages d'apparence : zoom, densité, taille du texte, arrondi, polices, couleurs d'état                                         | ✅                                                       |
| Statut global dans la barre du haut (« 1 en cours · 2 en attente… »)                                                                              | ✅                                                       |
| Retours d'action dans le journal, sans bulle (erreurs expliquées avec piste d'action) ; annulation au clavier (Ctrl+Z)                            | ✅                                                       |
| Annulation de « Vider la session » et de la dernière suppression de fichiers                                                                      | ✅                                                       |
| Avertissement « source déjà AV1 / HEVC efficace » et suggestion du mode copie (configurable : codecs, portée, seuil, affichage)                   | ✅                                                       |
| Recherche et filtre par niveau dans les logs                                                                                                      | ✅                                                       |
| Menus latéraux réductibles (icônes seules)                                                                                                        | ✅                                                       |
| Recherche globale dans les réglages (Paramètres, Encodage, Nommage)                                                                               | ✅                                                       |
| Barre de menus (Encodage · Nommage · Statistiques · Paramètres · Aide) + palette « Aller à » ; sous-menus rapides dans Nommage (Modèle ▸ Format ▸ Team ▸ Aperçu ▸) ; une seule fenêtre d'outil à la fois                                                                                             | ✅                                                       |
| Raccourcis clavier entièrement configurables                                                                                                      | ✅                                                       |
| Mise à jour avec confirmation + notes de version dans « À propos »                                                                                | ✅                                                       |
| Release GitHub Actions signée                                                                                                                     | ✅ (secrets requis)                                      |
| Encodage CPU (`libx265`)                                                                                                                          | ❌ NVENC uniquement                                      |
| Autres systèmes d'exploitation                                                                                                                    | ❌ Windows uniquement                                    |
| Détection automatique de sous-titres externes voisins                                                                                             | ❌ ajout manuel uniquement                               |

---

## Interface

L'**Accueil** (barre d'outils, tableau des fichiers, inspecteur, barre de progression, barre de statut) reste toujours affiché. Les outils s'ouvrent dans une **fenêtre déplaçable et redimensionnable** par-dessus l'Accueil, **une seule à la fois** : en ouvrir une autre remplace la courante (une garde de fermeture demande confirmation si des modifications seraient perdues, ex. token Discord non enregistré). Il n'y a plus d'onglets principaux, de `Ctrl+1…6` ni de navigation verticale/horizontale.

La **barre de menus** (dans la barre de titre) mène directement à chaque section :

| Menu             | Entrées                                                                                                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **Encodage**     | Préréglages (éditeur : Vidéo, Audio, Conteneur, Pistes, Sous-titres) · Audio · Vérification                                  |
| **Nommage**      | Modèle (tags + modèle libre) · Étiquettes (langues) · Format et groupe (team incluse) · Exclusions · Aperçu                  |
| **Statistiques** | Encodage · Extraction · Historique (sessions, records) · Historique par fichier (détail et réglages) — périodes 7 j / 30 j / tout |
| **Paramètres**   | Apparence · Notifications · FFmpeg · Chemins · Raccourcis · Discord (Connexion, Notifications) · Sauvegardes (sauvegarde, export et import) ; recherche dans les réglages |
| **Aide**         | À propos (version, mises à jour) · Visite guidée · Journal des modifications (notes de chaque version)                      |

**Logs** s'ouvre en fenêtre (`Ctrl+L`, bouton Logs) : console (info / warn / error / success) avec compteurs, filtre par niveau, **recherche** et copie ; au-delà de 500 lignes, seules les 400 dernières sont conservées. La palette de commandes (`Ctrl+K`) propose aussi « Aller à… » vers n'importe quelle fenêtre, section ou réglage. `F1` ouvre « À propos ».


Le tableau de fichiers offre tri, filtre, surlignage de recherche, colonnes masquables, sélection (clic, Maj, Ctrl, clavier), menu contextuel, glisser-déposer pour réordonner et renommage inline. La barre du haut affiche un **statut global** (inactif, prêt, en cours avec pourcentage, en pause, terminé, erreurs). Pendant un encodage, « Encoder » est remplacé par **Pause** et **Annuler** (plus **Suivant** s'il reste des fichiers) ; pendant une extraction, « Extraire » devient « Annuler ». La progression tient dans une **bande d'une ligne** (`ProgressStrip`) et les estimations sont dans la barre de statut. Les erreurs brutes (FFmpeg, système de fichiers, commandes Tauri) sont traduites par `errorExplain.ts` en cause + action suggérée (espace disque, accès refusé, fichier introuvable, FFmpeg introuvable, source corrompue…). Les menus latéraux internes se réduisent en icônes seules (bouton en haut du menu, sans raccourci). Le tableau affiche des pastilles de statut (`StatusPill`) et une colonne **Préréglage** (masquable) qui indique le préréglage appliqué à chaque fichier ; une ligne dont la source est déjà en AV1/HEVC efficace alors que le profil n'est pas en mode copie est teintée.

Une fenêtre fait 800 × 850 px par défaut (minimum 800 × 700) ; sa taille et sa position sont mémorisées.

---

## Apparence & thèmes

Paramètres → Apparence. Les réglages sont persistés dans le `localStorage` (`rencodex.appearance`, `theme`, `accentColor`, `bgColor`) et inclus dans l'export de configuration (section `appearance`).

| Réglage                                                           | Valeurs                                                                           | Défaut                    |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------- |
| Taille de l'interface (zoom)                                      | 90 · 100 · 110 · 125 · 150 %                                                      | 100                       |
| Taille du texte (échelle `--fs-*`, sans toucher icônes ni marges) | petit (×0,92) · normal · grand (×1,1) · très grand (×1,2)                         | normal                    |
| Densité                                                           | compacte (×0,85) · normale · confortable (×1,15)                                  | normale                   |
| Arrondi des coins                                                 | 0 à 16 px                                                                         | 6                         |
| Police de l'interface / police monospace                          | nom libre (nettoyé), vide = police par défaut (Segoe UI Variable / Cascadia Mono) | par défaut                |
| Couleurs d'état (succès, danger, avertissement)                   | couleur libre, différente en sombre et en clair                                   | voir `appearanceModel.ts` |

**Thèmes** : 7 sombres (Default, Classic, Midnight, Forest, Crimson, Violet, Slate) et 7 clairs (Default, Paper, Stone, Sky, Rose, Sage, Sand) = 14 palettes. On peut créer des thèmes personnalisés (fond + accent + mode), modifier un thème intégré sans perdre l'original (surcharge), masquer un thème intégré, et importer / exporter un thème. La couleur de la barre de titre suit le thème (Windows 11 build 22000+ uniquement).

---

## Animations

Paramètres → Apparence › Animations (niveau, vitesse et réglage Windows visibles ; détail par famille dans « Réglages par famille », replié par défaut). Même stockage que l'apparence (`rencodex.appearance`, clé `motion`) et même export de configuration (section `appearance`). Le niveau global plafonne les autres réglages ; `resolveMotion()` (`motionModel.ts`) calcule ce qui est réellement appliqué.

| Réglage                                      | Valeurs                                        | Défaut     |
| -------------------------------------------- | ---------------------------------------------- | ---------- |
| Niveau d'animation                           | complet · réduit · aucun                       | complet    |
| Vitesse globale                              | rapide (×0,6) · normale · lente (×1,6)         | normale    |
| Réglage de Windows « Réduire les animations » | suivre Windows · toujours animer              | suivre     |
| Changement d'onglet principal                | aucune · fondu · glissement                    | glissement |
| Barre latérale (repli / dépliage)            | animée · instantanée                           | animée     |
| Défilement fluide                            | activé · désactivé                             | activé     |
| Ouverture des fenêtres (modales)             | aucune · fondu · zoom                          | fondu      |
| Ouverture des menus contextuels              | aucune · fondu · zoom                          | zoom       |
| Effets de survol                             | animés · instantanés                           | animés     |
| Mise en évidence après une recherche         | aucune · fondu · clignotement · fixe (1,2 · 1,8 · 3,2 s) | fondu · 1,8 s |
| Barres de progression                        | fluides · instantanées                         | fluides    |
| Indicateurs pulsants                         | activés · désactivés                           | activés    |

- **Réduit** : plus de glissement, de zoom, de pulsation ni de défilement animé ; fondus et retours d'état (survol, progression) conservés.
- **Aucun** : tout est instantané (`--motion-scale: 0`). Les spinners et le compte à rebours des notifications restent actifs : ce sont des indicateurs, pas des effets.

**Pour les développeurs.** `appearance.svelte.ts` pose sur `<html>` la variable `--motion-scale` et des attributs `data-m-*` ; `app.css` en tire les règles de chaque famille. Toute durée de transition / d'animation s'écrit `calc(0.15s * var(--motion-scale, 1))` (les classes Tailwind `transition-*` sont couvertes via `--default-transition-duration`). Une fenêtre déplaçable porte `data-surface="modal"`, un menu contextuel `data-surface="menu"`. Côté JS : `scrollBehavior()`, `hitStyle()` et `hitDurationMs()` dans `src/lib/motion.ts`.

---

## Raccourcis clavier

Tous sont **configurables** (Paramètres → Raccourcis, détection de conflits, réinitialisation, inclus dans l'export de config). Ils sont ignorés quand un champ de saisie a le focus (sauf la recherche). La palette de commandes (liste de toutes les actions et de leurs raccourcis) s'ouvre avec **`Ctrl+K`**. Les chiffres fonctionnent en AZERTY (lecture de la touche physique).

| Groupe                      | Défaut                                  | Action                                                           |
| --------------------------- | --------------------------------------- | ---------------------------------------------------------------- |
| Fichiers                    | `Ctrl+O`                                | Ajouter des fichiers                                             |
|                             | `Ctrl+Maj+O`                            | Scanner un dossier                                               |
|                             | `Ctrl+F`                                | Focaliser le champ de recherche de l'onglet actif                |
|                             | `Suppr` (alias fixe : `Retour arrière`) | Supprimer la sélection (onglet Accueil)                          |
|                             | `Ctrl+Maj+Suppr`                        | Vider la session (refusé pendant un encodage/une extraction)     |
|                             | `F2`                                    | Renommer inline le fichier focalisé                              |
|                             | `Ctrl+A` / `Ctrl+Maj+A`                 | Tout sélectionner (Accueil) / tout désélectionner                |
| Encodage                    | `Ctrl+Entrée`                           | Lancer l'encodage                                                |
|                             | `Espace`                                | Pause / reprise (seulement pendant un encodage)                  |
|                             | `Ctrl+P`                                | Préréglage suivant (jamais pendant un encodage)                  |
| Navigation                  | `Ctrl+Maj+E` / `Ctrl+Maj+N` / `Ctrl+Maj+S` | Ouvrir Encodage / Nommage / Statistiques                      |
|                             | `Ctrl+,` / `Ctrl+L` / `F1`              | Paramètres / Logs / À propos                                     |
| Liste de fichiers (Accueil) | `↑` `↓` / `Maj+↑↓`                      | Déplacer le curseur / étendre la sélection (non configurable)    |
|                             | `I`                                     | Infos du fichier                                                 |
|                             | `A`                                     | Aperçu (miniatures)                                              |
|                             | `F`                                     | Commande FFmpeg                                                  |
|                             | `R`                                     | Renommer (fenêtre)                                               |
|                             | `M`                                     | Menu contextuel                                                  |
|                             | `Entrée`                                | Encoder / relancer le fichier focalisé (ou la sélection)         |
|                             | `Maj+R`                                 | Réessayer le fichier en échec (ou la sélection)                  |
|                             | `O`                                     | Ouvrir le dossier de destination (fichier terminé ou sélection)  |
|                             | `C`                                     | Ajouter un chapitre (déplie la ligne, ouvre le formulaire)       |
|                             | `Maj+I` / `Maj+E`                       | Importer / exporter les chapitres en fichier texte               |
| Interface                   | `Ctrl+K`                                | Palette de commandes                                             |

### Actions d'état et sélection multiple

L'en-tête du menu clic droit propose les actions utiles à l'**état** du fichier (encoder / relancer, réessayer, ouvrir la destination, pause, rapport de vérification, erreur FFmpeg…). `Entrée`, `Maj+R` et `O` déclenchent les trois premières depuis le clavier ; leur raccourci est affiché dans le menu et se change dans Paramètres → Raccourcis. (`R` étant déjà « Renommer », « Réessayer » prend `Maj+R`.) Ces touches n'agissent que si l'action existe pour l'état du fichier focalisé : sinon `Entrée` garde son rôle normal, comme quand un bouton a le focus ou qu'une fenêtre modale est ouverte.

En mode sélection (bouton **Sélection**, `Ctrl+clic` ou `Maj+clic`), les fichiers **non prêts** (en échec, annulés, ignorés, terminés) peuvent aussi être cochés. Ils n'entrent jamais dans « Encoder (N) » : ils servent aux actions groupées du menu, avec le compteur dans le libellé — **Encoder / Relancer (N)**, **Réessayer (N)**, **Ouvrir la destination (N)** (un seul explorateur par dossier, 5 fenêtres au plus). Les coches se vident avec « Aucun », en quittant le mode sélection ou au lancement d'un lot.

**Panneau de pistes (ligne dépliée).** Le chevron ▶ au début du nom déplie, sous la ligne du fichier, la liste de **toutes** ses pistes, façon MKVToolNix : une case « inclure » par piste, puis ordre (↑↓), titre (double-clic pour le modifier ; Entrée valide, Échap annule), drapeaux Défaut / Forcé, et sous-titres externes avec décalage. Les modifications sont appliquées **directement** (pas de bouton « Appliquer »). Une case cochée à la main (`TrackEdit.included`) l'emporte sur la règle de langue ; revenir à ce que la règle donnerait retire la correction, et « Auto » rend toutes les cases d'un type à la règle de langue. Décocher volontairement toute les pistes audio donne une sortie sans audio (le repli « toutes les pistes » ne s'applique que si rien n'a été décidé à la main). Le nombre de lignes dépliées en même temps se règle dans `src/lib/fileTable/expandedRows.ts` (`MAX_EXPANDED_ROWS`, `1` par défaut, `Infinity` pour illimité). Le panneau est en lecture seule tant que le fichier n'est pas prêt. **Attributs de piste** : le détail d'une piste audio ou de sous-titres propose, en plus de Défaut / Forcé, les drapeaux MKVToolNix **sourds et malentendants** (sous-titres), **audiodescription** (audio), **commentaire** et **langue originale** (audio et sous-titres), aussi réglables sur une sélection multiple. Ils sont écrits via `-disposition` (`hearing_impaired`, `visual_impaired`, `comment`, `original`, dans la même valeur que défaut / forcé) : plus besoin de passer par le titre pour marquer un SDH. Sans correction, le drapeau de la source est conservé ; revenir à la valeur de la source retire la correction. Le MP4 ne conserve pas toujours ces drapeaux (le contrôle de fin d'encodage ne fait alors que prévenir) : préférer le MKV. Le titre affiché pour chaque piste est celui que la **sortie** aura (mode des titres du profil appliqué) ; la ligne vidéo résume le profil effectif du fichier (préréglage, CRF, vitesse, AQ, multipass, audio, conteneur…).

**Codec cité dans le titre.** Quand une piste est ré-encodée (audio) ou convertie (sous-titres), le codec que son titre cite est mis à jour : « JP FLAC 2.0 » devient « JP AAC 2.0 », « FR ASS » devient « FR SRT ». Cela ne s'applique qu'aux titres reportés de la source (modes « conservés » ou « normalisés » avec langue inconnue) ; un titre corrigé à la main n'est jamais retouché (`refresh_codec_in_title` côté Rust, miroir dans `trackTitles.ts`).

---

## Nommage des fichiers de sortie

Deux modes (Nommage → Template) : **tags ordonnés** (défaut) ou **template libre** par type de média (`movie`, `series`, `anime`, détecté par `detectMediaKind` : pistes japonaises, numérotation, nom, durée). Le nom est analysé côté Rust (`clean_filename`) puis assemblé côté front (`naming.ts`).

### Tags (14)

| Id           | Description                                                                                                | Exemple                     |
| ------------ | ---------------------------------------------------------------------------------------------------------- | --------------------------- |
| `title`      | Titre nettoyé                                                                                              | `Jujutsu Kaisen`            |
| `year`       | Année                                                                                                      | `(2021)`                    |
| `se`         | Saison / épisode                                                                                           | `S03E01`                    |
| `edition`    | Édition spéciale (Extended, Director's Cut, IMAX, Theatrical, Unrated, Remastered, Criterion, Anniversary) | `IMAX`                      |
| `audio`      | Tag de langue (voir ci-dessous)                                                                            | `VOSTFR`                    |
| `resolution` | Résolution                                                                                                 | `1080P`                     |
| `provider`   | Plateforme détectée                                                                                        | `AMZN`, `NF`                |
| `source`     | Source                                                                                                     | `BluRay`, `WEB-DL`, `Remux` |
| `hdr`        | HDR (`DV` toujours en premier)                                                                             | `DV HDR10`                  |
| `codec`      | Codec de sortie (codec source en mode copie)                                                               | `H265`                      |
| `bitdepth`   | `10bit` en mode encodage, vide en mode copie                                                               | `10bit`                     |
| `audioCodec` | Codec(s) audio de sortie                                                                                   | `AAC`                       |
| `team`       | Tag libre, ignoré si vide                                                                                  | `MaTeam`                    |
| `japver`     | `(Japanese ver.)` si l'option est activée                                                                  |                             |

Ordre par défaut : `title · year · se · edition · audio · resolution · provider · source · hdr · codec · bitdepth · audioCodec · team · japver`. Chaque tag est déplaçable et désactivable.

### Template libre

Variables : `{title}` `{year}` `{se}` `{edition}` `{audio}` `{resolution}` `{provider}` `{source}` `{hdr}` `{codec}` `{bitdepth}` `{audioCodec}` `{team}` `{japver}`. `{year}` suit le réglage « Année » ; `({year})` force les parenthèses. Les variables inconnues sont signalées. Modèles par défaut : voir `DEFAULT_TEMPLATES` dans `src/lib/stores/naming.ts`.

### Options de format

| Option                      | Valeurs                                      | Défaut      |
| --------------------------- | -------------------------------------------- | ----------- |
| Saison/épisode              | `S01E01`, `S1E01`, `S1 E01`, `1x01`          | `S01E01`    |
| Épisode sans saison         | `EP1180`, `EP 1180`, `EP.1180`, `EP-1180`    | `EP1180`    |
| Casse du titre              | original, majuscules, minuscules, Title Case | original    |
| Casse de la résolution      | majuscules, minuscules                       | majuscules  |
| Format du codec             | `H265`, `H.265`, `HEVC`                      | `H265`      |
| Casse de la source          | original, majuscules, minuscules             | original    |
| Format WEB                  | `WEB-DL`, `WEBDL`, `Web-DL`                  | `WEB-DL`    |
| Année                       | `(2021)` ou `2021`                           | parenthèses |
| Provider                    | original, majuscules, minuscules, masqué     | original    |
| Séparateur                  | espace, `.`, `_`                             | espace      |
| Conserver `(Japanese ver.)` | oui / non                                    | non         |

### Tag de langue (`audio`)

Calculé à partir des pistes audio/sous-titres **sélectionnées** par une liste de règles ordonnées et éditables (Nommage → Langues), partagée entre Rust et TypeScript (`shared/lang_tag_default_mapping.json`). Première règle activée qui correspond ; sinon code de la 1ʳᵉ langue en majuscules ; aucun tag si aucune piste ou seulement `und`. Règles par défaut :

| Condition                                     | Tag                               |
| --------------------------------------------- | --------------------------------- |
| Plusieurs audios                              | `MULTI`                           |
| Un audio + plusieurs sous-titres              | `MULTI-Sub`                       |
| Français région CA / FR / sans région         | `VFQ` / `VFF` / `VF`              |
| Anglais                                       | `VO`                              |
| Japonais + ST français / anglais / autre      | `VOSTFR` / `VOSTA` / `VOSTFR`     |
| Coréen (+ ST français)                        | `VOSTKR` / `VO-KR`                |
| Chinois (+ ST français)                       | `VOSTCH` / `VO-ZH`                |
| Allemand, espagnol, italien, portugais, russe | `GER`, `SPA`, `ITA`, `POR`, `RUS` |

La région d'une piste (`FR`, `CA`…) est lue depuis le tag langue brut (`fr-CA`) ou le titre (VFQ, Québec…) ; elle peut être forcée par fichier.

### Nettoyage du nom source

Détection (avant tout remplacement) de l'année, de la résolution, de la source, du HDR, de l'édition et du provider, puis nettoyage du titre : points/tirets bas, crochets, groupes de release (liste intégrée + personnalisée), tags techniques (liste intégrée, personnalisable et désactivable), saison/épisode (`S01E01`, `1x01`, `Saison 1 Episode 2`, `S3 - 01`, OVA/OAD/ONA, numéro final…). Sources intégrées : Remux, WEB-DL, WEBRip, BluRay, BDRip, BRRip, HDTV, DVDRip, HDRip, WEB, BD ; providers intégrés : 24 sigles (AMZN, NF, DSNP, ATVP, CR, ADN…). Les noms réservés Windows et caractères interdits sont neutralisés ; les noms sont tronqués à 200 caractères.

---

## Encodage vidéo

### Options

| Option                   | Description                                                                           | Défaut      |
| ------------------------ | ------------------------------------------------------------------------------------- | ----------- |
| CRF                      | Qualité transmise à NVENC via `-cq`                                                   | 28          |
| Preset NVENC             | p1 (rapide) … p7 (lent)                                                               | p5          |
| AQ spatiale / temporelle | `-spatial-aq` / `-temporal-aq`                                                        | désactivées |
| Force AQ                 | `-aq-strength`, appliquée si une AQ est active                                        | 8           |
| Multipass                | `disabled`, `qres`, `fullres`                                                         | disabled    |
| Mode vidéo               | `encode` (hevc_nvenc, main10, p010le) ou `copy` (`-c:v copy`, réglages NVENC ignorés) | encode      |
| HDR                      | Primaires, transfert, espace + `-color_range tv` si HDR                               | auto        |
| Dolby Vision             | `preserve_dv` ajoute `-strict experimental`                                           | désactivé   |
| Conteneur                | MKV (`matroska`) ou MP4                                                               | MKV         |

Commande générée : seul le premier flux vidéo est conservé (`-map 0:v:0`), métadonnées et **chapitres** copiés (`-map_metadata 0 -map_chapters 0`), progression via `-progress pipe:1 -nostats -stats_period 1`, sortie avec `-y`. `preview_ffmpeg_command` affiche la commande exacte sans l'exécuter (touche `F`).

### Garde-fous

- **Collisions** : avant le spawn, un job dont la sortie existe déjà ou dont le nom est déjà visé par un job précédent est rejeté (statut `error`, événement `output-collision`).
- **Nettoyage** : échec ou skip → fichier partiel supprimé ; annulation → suppression différée (500 ms) après le kill.
- **Crash** : un marqueur `encoding_in_progress.json` est écrit à chaque fichier. S'il subsiste au démarrage suivant, le fichier partiel est supprimé et l'utilisateur est prévenu.
- **Veille** : `ES_SYSTEM_REQUIRED` est posé pour toute la durée du lot (l'écran peut s'éteindre).
- **Pause** : `NtSuspendProcess` / `NtResumeProcess` ; en cas d'annulation pendant une pause, FFmpeg est repris puis tué.

### Progression et ETA

Le pourcentage utilise `out_time`, puis le numéro de frame, puis vitesse × temps. L'ETA vient d'une **vitesse marginale** sur fenêtre glissante de 15 s (minimum 2 s, remise à zéro après un arrêt de plus de 10 s), pour exclure le coût de démarrage ; tant que rien n'est mesuré, la vitesse finale du fichier précédent sert de repli, sinon l'UI affiche « — ».

---

## Estimations & espace disque

Avant un lot, `check_disk_space` compare l'espace estimé à l'espace libre de chaque volume de sortie, avec une **marge de 2 Gio**. Résultat « juste » : avertissement dans le journal et dans les contrôles avant encodage ; « insuffisant » : confirmation « Lancer quand même ? ». Une erreur technique ne bloque jamais l'encodage.

`estimate_batch` alimente l'aperçu durée + taille de la barre de statut (infobulle avec le pire cas, +15 % minimum).

| Estimation | Sources, par ordre de priorité                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Taille     | ≥ 3 fichiers déjà encodés aux mêmes réglages (CRF + preset + mode vidéo, 100 derniers) → 30 dernières sessions → ratio global des compteurs |
| Durée      | Vitesse observée sur les fichiers aux mêmes réglages (≥ 3), sinon tous les encodages en mode `encode` ; mode copie non compté               |

---

## Audio

### Règles par codec source

Pour chaque codec détecté (AAC, AC3, E-AC3, DTS, TrueHD, FLAC, MP3, Opus, Vorbis, PCM 16/24, « Autre »), choisir `copy` ou `reencode` vers `aac`, `ac3` ou `opus` (Opus : **MKV uniquement**). Débit commun configurable (défaut 192 kb/s). Trois presets audio intégrés — _Tout copier_, _Intelligent_ (copie AAC/AC3/E-AC3/Opus, réencode le reste en AAC), _Tout réencoder_ — plus des presets audio personnalisés (stockés dans `encoding_prefs.json`, migrés depuis l'ancien `localStorage`, inclus dans l'export).

**Sélection des pistes :** seules les pistes dont la langue (après override) est sélectionnée sont conservées. Si aucune ne correspond, **toutes** les pistes audio sont incluses (`encode-warning`, notification et log). Les pistes copiées gardent uniquement la métadonnée de langue.

### Piste audio par défaut

Réglage Encodage → Par défaut → Audio (désactivé par défaut). Liste de règles ordonnées : chaque règle a des **conditions** (toutes facultatives, cumulées) et une **piste visée** (langue + région facultative). La première règle activée dont les conditions correspondent **et** dont la piste existe en sortie gagne.

| Condition             | Valeurs                         |
| --------------------- | ------------------------------- |
| Type de contenu       | animé · série · film            |
| Nombre d'audios       | un · plusieurs                  |
| Audio contenant       | liste de langues (au moins une) |
| Sous-titres contenant | liste de langues (au moins une) |
| Nombre de sous-titres | aucun · un · plusieurs          |

Règles d'usine : animé → jpn, série → eng, film → eng, puis fre › eng › jpn. Si aucune règle ne désigne de piste : `first` (1ʳᵉ piste hors commentaire/audiodescription) ou `keep` (flags de la source conservés). Les anciennes configurations (`preferred` / `fallback`) sont migrées automatiquement. Le flag n'est pas posé dans le repli « toutes les pistes ».

---

## Sous-titres

| Codec source          | Action par défaut                |
| --------------------- | -------------------------------- |
| SRT, ASS, SSA, WebVTT | Copie                            |
| `mov_text`            | Conversion → SRT                 |
| PGS, DVD (VobSub)     | Copie (images, non convertibles) |

Cibles de conversion : `srt`, `ass` (MKV uniquement), `mov_text` (MP4 uniquement). Sans règle, le défaut est `mov_text` en MP4 et copie en MKV. Sans sous-titre retenu, la sortie utilise `-sn`.

- **Externes** : un `.srt` / `.ass` s'ajoute par fichier (menu contextuel ou fenêtre d'infos), avec langue et titre modifiables.
- **Import** : après le choix du fichier, une fenêtre permet de vérifier la langue (devinée depuis le nom, ex. `Film.fr.forced.srt`), le titre et le décalage, avec un aperçu des premières répliques. Rien n'est ajouté avant « Ajouter ».
- **Décalage de synchronisation** : chaque sous-titre externe a un champ « décalage » (secondes, positif = plus tard, négatif = plus tôt ; ±10 min), appliqué via `-itsoffset` sur son entrée. Les pistes internes ne sont pas décalables.
- **Piste par défaut** (Encodage → Préréglages → Pistes → Sous-titres par défaut) : vide = flags de la source conservés ; `__none__` = aucune piste par défaut ; une langue = première piste de cette langue (en évitant forcée/SDH si possible).
- **Extraction** : bouton _Extraire_ → `<nom>.<langue>.<ext>`. Options : format SRT/ASS, nommage (nom source ou nettoyé), dossier (source, Téléchargements ou personnalisé). Annulable à tout moment (FFmpeg tué immédiatement). Les sous-titres image ne peuvent pas être extraits en texte.

---

## Miniatures

`generate_thumbnail` extrait une frame JPEG (largeur 480 px, seek rapide avant `-i`, défaut `00:00:30`) dans `%TEMP%\renc_thumb_<hash>.jpg`, lue puis supprimée immédiatement ; l'image est renvoyée en base64. La modale (touche `A`) capture **1 à 7 frames** selon la durée (1 si < 2 min, 3 si < 10 min, 5 si < 30 min, 7 au-delà) et, si le fichier encodé existe, affiche un **comparateur source / encodé** au même timestamp.

> Les embeds Discord n'utilisent **pas** ces miniatures : ils affichent une icône statique hébergée sur imgur, choisie selon la couleur de l'embed.

---

## Presets d'encodage

Six presets intégrés ; en appliquer un règle CRF, preset NVENC, mode vidéo, règles audio, débit audio, AQ et multipass.

| Preset                         | CRF | NVENC | Mode vidéo | Audio                | Débit | AQ (spatiale + temporelle) | Multipass |
| ------------------------------ | --- | ----- | ---------- | -------------------- | ----- | -------------------------- | --------- |
| Rapide                         | 30  | p3    | encode     | Tout copier          | 192   | non                        | disabled  |
| **Équilibré** (défaut d'usine) | 28  | p5    | encode     | Intelligent          | 192   | non                        | disabled  |
| Haute qualité                  | 24  | p7    | encode     | Intelligent          | 320   | oui                        | qres      |
| Archive                        | 20  | p7    | encode     | Tout copier          | 192   | oui                        | fullres   |
| Copie / Remux                  | —   | —     | **copy**   | Tout copier          | 192   | non                        | disabled  |
| Vidéo copiée · audio réencodé  | —   | —     | **copy**   | Tout réencoder (AAC) | 192   | non                        | disabled  |

### Préréglage par fichier

Un fichier peut avoir son **propre préréglage**, différent de celui de l'onglet Encodage : clic droit → **Préréglage** → choisir un préréglage (intégré ou personnalisé), ou **Réglages globaux** pour revenir au comportement par défaut. Avec une sélection multiple (Ctrl+clic), le choix s'applique à tous les fichiers sélectionnés.

| Point                        | Comportement                                                                                                                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Colonne « Préréglage »       | Pastille accentuée avec icône pour un préréglage propre au fichier ; nom du préréglage global en discret sinon ; ⚠ si le préréglage choisi n'existe plus (les réglages globaux s'appliquent)                                                      |
| Réglages surchargés          | CRF, preset NVENC, mode vidéo, règles et débit audio, AQ, multipass, conteneur, piste de sous-titres par défaut, règles d'audio par défaut (conteneur, piste de sous-titres et règles d'audio par défaut seulement si le préréglage les embarque) |
| Non surchargés               | Langues conservées (déjà propres à chaque fichier), règles de sous-titres par codec, options de nommage, Dolby Vision                                                                                                                             |
| Nom de sortie                | Tags `codec`, `bitdepth` et `audioCodec` calculés avec le mode vidéo et les règles audio du préréglage du fichier                                                                                                                                 |
| Estimations et aperçu        | Taille / durée du lot, aperçu de la commande FFmpeg et modales d'infos / de renommage utilisent les réglages effectifs du fichier                                                                                                                 |
| Disponibilité                | Désactivé pendant un encodage ; ignoré pour les fichiers déjà en file, en cours ou terminés                                                                                                                                                       |
| Modification d'un préréglage | Les fichiers qui l'utilisent suivent la modification ; la suppression d'un préréglage ramène ses fichiers aux réglages globaux                                                                                                                    |
| Persistance                  | Champ `preset_id` conservé avec la session de fichiers (`rencodex.session.v1`) ; **non inclus** dans l'export de configuration                                                                                                                    |

### Profils par type de contenu (film / série / animé)

Deux mécanismes **séparés** attribuent un préréglage à l'ajout d'un fichier (Encodage → Préréglages), chacun avec son interrupteur :

- les **règles automatiques** regardent la *source* (résolution, codec vidéo, codec audio) ;
- les **profils par type de contenu** associent un préréglage aux films, un autre aux séries, un autre aux animés (liste déroulante par type, aucun profil par défaut).

Quand les deux proposent un préréglage, un réglage tranche : le profil passe avant les règles (défaut) ou après.

Le type est détecté par `mediaKind.ts` (pistes japonaises, numérotation d'épisode, groupe de fansub, durée…). En cas d'erreur : clic droit sur le fichier → **Type de contenu** → Film / Série / Animé, ou **Détection automatique** pour annuler la correction. Avec une sélection multiple, la correction s'applique à tous les fichiers sélectionnés.

| Point                     | Comportement                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Réévaluation              | Après une correction, le préréglage est recalculé si il vient de l'attribution automatique (champ `preset_auto`) ou si le fichier n'en a pas                   |
| Choix manuel              | Un préréglage choisi à la main (clic droit → Préréglage) n'est jamais remplacé                                                                                |
| Autres effets             | La correction (`content_kind_override`) pilote aussi `job.media_kind` (piste audio par défaut) et le gabarit de nommage par type                              |
| Disponibilité             | Fichier analysé, ni en file, ni en cours, ni terminé ; désactivé pendant un encodage                                                                          |
| Persistance               | Session : `content_kind_override`, `preset_auto`. Préférences : `content_profiles`, `content_profiles_enabled`, `content_profiles_first` (nouveaux champs de `EncodingPrefs`) |
| Migration                 | Les règles « type » de la première version sont converties en profils (règles à une seule condition) ; celles combinées avec un autre critère sont supprimées   |

#### Film d'animation / série d'animation

Deux profils supplémentaires (hors animé japonais, qui garde le profil « Animé ») : **Film d'animation** et **Série d'animation**. Sans profil d'animation, le profil du film (resp. de la série) s'applique : une configuration existante se comporte donc comme avant.

- **Film ou série** : marqueur d'épisode (`S01E03`, `E12`, `1x03`) → série, sinon film. Pour un fichier d'animation sans marqueur, repli sur la durée (15 à 50 min) et l'absence d'année dans le nom → série (jamais si le type a été corrigé à la main).
- **Animation** : score d'indices (`scoreAnimation`, seuil 3) — dossier parent « Animation », « Dessins animés », « Films d'animation », « Séries d'animation », « Cartoons » (+4) ; mot-clé `animation` / `animated` / `cartoon` / `dessin animé` dans le nom (+3) ; studio connu dans le nom (+2, insuffisant seul).
- **Correction** : clic droit → Type de contenu → **Animation (hors animé)** → Détection automatique / Animation / Prise de vue réelle (champ `animation_override`, persisté avec la session). L'infobulle du badge de type détaille le score et le profil retenu.

### Alertes sur les sources déjà en HEVC / AV1

Réencoder une source déjà en HEVC ou AV1 ajoute une seconde compression avec perte. L'application le signale à deux endroits : un **badge** sur la ligne du tableau (« Mode copie » si la copie est conseillée, « HEVC / AV1 hors copie » sinon, avec teinte et liseré de la ligne) et un **bandeau** dans la fenêtre d'infos du fichier avec un bouton « Passer en copie ». Ni l'un ni l'autre n'apparaît quand le profil du fichier est déjà en copie.

Tout se règle dans **Paramètres › Notifications › Sources déjà en HEVC / AV1** (valeurs par défaut = comportement historique) :

| Réglage | Valeurs | Effet |
| --- | --- | --- |
| Alerter pour HEVC / pour AV1 | oui / non (chacun) | Désactive les alertes d'un codec ; les deux coupés = plus aucune alerte. |
| Quand alerter | Toutes les sources · Faible débit seulement | « Faible débit seulement » ne signale que les fichiers pour lesquels la copie est réellement conseillée. |
| Seuil de faible débit | Strict 0,06 · Standard 0,10 · Large 0,15 bit/px | Sous ce débit (bits par pixel et par image), la source est jugée déjà bien compressée. 0,10 ≈ 5 Mb/s en 1080p24. |
| Dans le tableau | Teinte + badge · Badge seul · Aucune | Aspect de l'alerte sur la ligne du fichier. |
| Bandeau dans la fenêtre d'infos | oui / non | La pastille du codec dans la barre de titre reste affichée. |

Ces réglages sont stockés avec l'apparence (`appearance.codecAlert`, modèle pur `codecAlertPrefsModel.ts`) : ils suivent l'export / import « Thème & apparence » et sa remise à zéro. Le filtrage est dans `computeCopyAlert` (`src/lib/stores/files/copyHint.ts`) et `getCopyWarning` (`src/lib/fileTable/statusView.ts`).

### Appliquer les corrections à une saison entière

Quand un fichier a été corrigé à la main (pistes audio / sous-titres cochées, langue assignée à une piste « und », ordre / titres / drapeaux / réglages des pistes, type de contenu, animation ou chapitres édités), son menu contextuel affiche **Appliquer ces corrections aux fichiers de même structure**, avec le nombre de fichiers concernés. L'entrée n'apparaît qu'en présence d'une correction, et pas en sélection multiple (les pistes y sont déjà appliquées à toute la sélection).

- **Même structure** : mêmes pistes audio et sous-titres, aux mêmes index, avec les mêmes codecs et les mêmes langues (`streamSignature` dans `src/lib/stores/files/sameStructure.ts`). La vidéo, les titres de pistes et les pièces jointes ne comptent pas. Les corrections de pistes étant indexées par flux source, un fichier à la disposition différente n'est jamais touché.
- **Chapitres** : si le fichier a des chapitres édités, la fenêtre d'aperçu propose **Copier les chapitres** (cochée par défaut) et le mode de placement, car les épisodes n'ont pas la même durée (`transferChapters` dans `src/lib/stores/encoding/chapterEdits.ts`) : *Proportionnel à la durée* (défaut, début × durée cible ÷ durée source), *Mêmes timecodes*, ou *Ancré au début / à la fin* (1ʳᵉ moitié depuis le début, 2ᵈᵉ moitié depuis la fin : intro / générique). Les titres sont conservés, les fins recalculées, et un chapitre qui sortirait du fichier cible est écarté (consigné dans le journal). Décochée, la case laisse les chapitres des cibles intacts.
- **Fichiers visés** : tous les autres fichiers de la liste, analysés, ni en file ni encodés. Indisponible pendant un encodage.
- **Ce qui est copié** : uniquement les catégories corrigées sur la source ; une catégorie recopiée **remplace** celle de la cible, une catégorie intacte sur la source laisse celle de la cible telle quelle. Les sous-titres externes et le préréglage choisi à la main ne sont pas copiés ; si le type de contenu change, les règles automatiques de préréglage sont rejouées comme pour une correction manuelle.
- Le résultat est inscrit au journal (fichiers touchés, catégories copiées).
- **Portée** : la détection d'animation ne sert qu'au choix du préréglage (`detectProfileKey`) ; le nommage et la piste audio par défaut gardent `MediaKind`. Les préférences `content_profiles` acceptent les clés `animation_movie` et `animation_series`.

Presets **personnalisés** : enregistrer l'état courant, écraser, renommer, dupliquer, supprimer, définir un preset par défaut, masquer ou surcharger un preset intégré, tout restaurer. Une modification manuelle repasse en mode « personnalisé ». `Ctrl+P` passe au preset suivant. Les presets sont stockés dans le `localStorage` du webview (voir [Stockage](#stockage--configuration)) et inclus dans l'export de config.

---

## Discord

Bibliothèque : **Twilight 0.16** (gateway WebSocket + HTTP) avec `rustls-native-roots`, sans OpenSSL.

### Préparer le bot

1. Créer une application et un bot dans le [portail développeur Discord](https://discord.com/developers/applications).
2. Activer l'intent privilégié **Message Content Intent** (intents utilisés : messages de serveur, messages privés, contenu des messages).
3. Inviter le bot avec les droits : voir le salon, envoyer des messages, intégrer des liens.
4. Renseigner dans Paramètres → Discord : token, salon de logs, salon de commandes. L'onglet _Connexion_ propose des tests (token, salon, panneau, contrôle d'accès). Le bot démarre/s'arrête depuis l'UI ; l'arrêt manuel est mémorisé (`discord_bot_stopped`).

### Contrôle d'accès

- **Liste blanche** : `restrict_access` + `allowed_user_ids` (IDs sérialisés en chaînes, un snowflake dépasse 2⁵³). Une liste vide désactive la restriction.
- La config est relue **à chaque commande** (pas de redémarrage) ; si elle est illisible, l'accès est **refusé**.
- Un utilisateur refusé déclenche l'événement `discord-unauthorized` ; les boutons répondent par un message éphémère.
- **Rate limit** : 2 commandes / 10 s par utilisateur.
- ⚠️ Sans liste blanche activée, toute personne pouvant écrire dans le salon de commandes pilote l'encodage : restreindre le salon.

### Commandes (salon de commandes uniquement, insensibles à la casse)

| Commande             | Action                                                              |
| -------------------- | ------------------------------------------------------------------- |
| `!status`            | Progression (barre, vitesse, restant, écoulé, heure de fin estimée, économie cumulée) |
| `!queue`             | File avec états (✅ fait, ⏳ en cours, ⏸ en attente), fin estimée, économie cumulée ; 15 lignes max autour du fichier courant |
| `!panel`             | Panneau interactif (Status, Queue, Pause, Reprendre, Skip, Annuler) |
| `!pause` / `!resume` | Suspendre / reprendre FFmpeg                                        |
| `!skip`              | Ignorer le fichier courant (partiel supprimé)                       |
| `!cancel`            | Annuler tout et supprimer le partiel — demande une confirmation par bouton (valable 30 s) |
| `!help`              | Aide                                                                |

### Notifications

Envoyées par le backend Rust (`reqwest`, jusqu'à 3 tentatives, gestion du 429). Chaque type est activable séparément, avec champs sélectionnables et note personnalisée ; l'intervalle de progression est configurable (défaut 30 s).

**Mentions** : dans Réglages › Discord, un ID utilisateur et/ou un ID rôle peuvent être mentionnés uniquement sur les notifications d'erreur et/ou sur le résumé de fin de file. Seuls les IDs numériques sont acceptés, et `allowed_mentions` limite le ping à ces cibles (jamais `@everyone`).

| Type        | Déclencheur                       | Champs disponibles (défauts en gras)                     |
| ----------- | --------------------------------- | -------------------------------------------------------- |
| `start`     | Lancement du lot                  | **files, size, crf, preset**                             |
| `file_done` | Fin d'un fichier                  | **size_before, size_after, gain, duration**, crf, preset |
| `progress`  | Périodique (désactivé par défaut) | **file, index, percent, speed, remaining**, elapsed      |
| `summary`   | Fin du lot                        | **files, gain, duration, saved, detail**                 |
| `error`     | Échec                             | **file, message** (fin du stderr FFmpeg)                 |

Connexion : reconnexion automatique avec backoff (5 s doublées jusqu'à 300 s) ; abandon après 5 échecs consécutifs de validation du token.

---

## Stockage & configuration

### Fichiers — `%APPDATA%\RenCodeX\`

| Fichier                                                                     | Contenu                                                                                                                                                                 |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config.json`                                                               | Chemin FFmpeg, thème, layouts, dossiers de sortie (presets, historique, défaut), Discord (token **chiffré DPAPI**, salons, notifications, champs, notes, liste blanche) |
| `encoding_prefs.json`                                                       | Réglages d'encodage, règles audio/sous-titres, langues, nommage (tags, formats, templates), règles audio par défaut, mapping des tags de langue, presets audio          |
| `data.db`                                                                   | Base SQLite (voir ci-dessous)                                                                                                                                           |
| `custom_groups.json` · `tech_tags.json` · `providers.json` · `sources.json` | Listes de nommage personnalisées / désactivées                                                                                                                          |
| `encoding_in_progress.json`                                                 | Marqueur temporaire de crash (supprimé après chaque fichier)                                                                                                            |
| `stats.json(.bak)`                                                          | Ancien format, migré vers SQLite puis renommé `.bak`                                                                                                                    |

`config.json` et `encoding_prefs.json` sont volontairement séparés : sauvegarder l'un n'écrase pas l'autre. Un `config.json` illisible retombe sur les valeurs par défaut (journalisé).

### `localStorage` du webview

| Clé                                                                                                 | Contenu                                                   |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `theme` · `accentColor` · `bgColor` · `rencodex.appearance`                                         | Thème et apparence                                        |
| `rencodeX:activePresetId` · `rencodeX:defaultEncodePresetId`                                        | Preset actif / par défaut                                 |
| `rencodeX:encodePresets` · `rencodeX:hiddenBuiltinPresets` · `rencodeX:builtinPresetOverrides`      | Presets personnalisés, intégrés masqués / surchargés      |
| `rencodeX:audioPresets`                                                                             | Ancien stockage des presets audio (migré)                 |
| `rencodex.shortcuts.v1`                                                                             | Raccourcis personnalisés                                  |
| `rencodex.session.v1`                                                                               | Session de fichiers (sauvegarde différée de 400 ms)       |
| `rencodex.fileTable.v1`                                                                             | Tri et largeurs des colonnes du tableau (filtres non mémorisés ; « Réinitialiser l'affichage » dans le menu Colonnes). Inclus dans l'export (`ui.table_view`, section _Extraction & espace de travail_) et remis à zéro avec elle |
| `rencodex.navMemory` · `rencodex.sidebar.collapsed` · `filetable.hiddenCols` | État de navigation et du tableau                          |
| `rencodex:bot:status` · `rencodex:bot:name` · `rencodex:bot:since`                                  | Cache d'affichage du bot (la vérité est `get_bot_status`) |

⚠️ Emplacement exact du dossier de données WebView2 et du fichier d'état de fenêtre (`tauri-plugin-window-state`) non vérifié : ce sont les emplacements par défaut de Tauri.

### Base SQLite — `data.db`

DDL appliqué au démarrage depuis `migrations/m20240101_000001_init.sql` (idempotent, les `ALTER TABLE` ignorent l'erreur « duplicate column »). Pool de 1 à 4 connexions.

| Table              | Contenu                                                                                                                                             |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stats`            | Compteurs globaux (une ligne, `id = 1`)                                                                                                             |
| `encode_sessions`  | Sessions d'encodage (date, fichiers, ratio, Mo économisés, durée, codec `hevc` / `h264` / `mixed`)                                                  |
| `extract_sessions` | Sessions d'extraction (date, fichiers, pistes)                                                                                                      |
| `file_records`     | Records `heaviest` et `best_ratio`                                                                                                                  |
| `encoded_files`    | Historique par fichier : tailles, durées, temps d'encodage, CRF, preset, mode vidéo — écrit à chaque fichier réussi ; `session_id` est toujours nul |

`reset_stats` vide les quatre tables et remet les compteurs à zéro dans une transaction.

---

## Import / Export

- **Configuration** (Paramètres → Sauvegardes ▸ du menu, ou fenêtre Sauvegardes ; plus de fenêtre « Export et import ») : export JSON `schema_version` 2 (`config.json`, `encoding_prefs.json`, listes de nommage, bloc `ui` : presets d'encodage, raccourcis, apparence). **Le token Discord n'est jamais exporté ni importé.** Import : schémas 1 et 2 lus, schéma plus récent refusé ; **confirmation native** qui liste les sections appliquées (sections gérées : `paths`, `discord`, `interface`, `naming_encoding`, `languages`, `groups`, `tech_tags`, `providers`, `sources`, + sections front `audio_presets`, `encode_presets`, `shortcuts`, `appearance`). Les chemins locaux sont exclus par défaut de l'export (« Exporter avec les chemins locaux… » les inclut) et jamais touchés par l'import. Conflits de noms de presets : les deux sont conservés (« Nom (2) »). Une sauvegarde `pre-import` précède toujours l'import. Les listes de nommage sont **fusionnées**, jamais effacées.
- **Sessions d'encodage** (Statistiques → Encodage) : CSV (`date,files,ratio_pct,saved_mb,encode_secs`) ou JSON.

---

## Mises à jour & releases

### Mise à jour dans l'application

Au démarrage, RenCodeX vérifie silencieusement les mises à jour. Si une version existe, une ligne du journal l'indique ; rien n'est téléchargé ni installé sans action de votre part, et l'installation est refusée pendant un encodage. On peut aussi vérifier et installer depuis Paramètres → À propos, qui affiche la progression du téléchargement et l'historique des notes de version.

Endpoint : `https://rencodex-updates.rencodex.workers.dev/latest.json`, signé par la clé publique de `tauri.conf.json`.

### Relais `update-proxy` (Cloudflare Worker)

Le dépôt de releases étant privé, un Worker relaie les requêtes sans exposer le token GitHub.

| Route                   | Rôle                                                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `GET /latest.json`      | `latest.json` de la dernière release, URLs réécrites vers le relais                                                     |
| `GET /asset/<id>/<nom>` | Redirection 302 vers l'URL signée temporaire de l'asset                                                                 |
| `GET /notes`            | Releases publiées (tag `vX.Y.Z`, hors brouillons, corps non vide), de la plus récente à la plus ancienne ; cache 10 min |

Variables : `REPO` dans `wrangler.toml`, secret `GH_TOKEN` (`wrangler secret put GH_TOKEN`, modèle dans `.dev.vars.example`). Commandes : `npm run dev`, `npm run deploy`, `npm run tail` dans `update-proxy/`.

### Pipeline GitHub Actions

| Workflow           | Déclencheur                                                                                               | Rôle                                                                                                                                                                        |
| ------------------ | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bump-version.yml` | Manuel (`workflow_dispatch`), branche `main`, choix `patch` / `minor` / `major`                           | Met à jour `version` dans `tauri.conf.json` et `package.json` (pas `Cargo.toml`), commit `chore: bump version to X`, tag `vX`, push                                         |
| `release.yml`      | Manuel, ou push sur `main` modifiant `tauri.conf.json` avec un message contenant `chore: bump version to` | Runner Windows, Node 22 + Rust stable, cache Rust, **Vitest puis `cargo test --release` (bloquants)**, puis `tauri-action` : release publiée (ni brouillon, ni pré-release) |

Secrets : `RELEASE_PAT` (bump), `TAURI_SIGNING_PRIVATE_KEY` et `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (signature des artefacts). `GITHUB_TOKEN` est fourni par GitHub.

**Procédure :** lancer _Bump version & tag_ → la release démarre automatiquement → rédiger le corps de la release (les notes vides ou « See the assets… » sont ignorées par `/notes`).

---

## Tests

La suite est volontairement **réduite à l'essentiel** : elle couvre les parties où une régression coûte cher (résultat de l'encodage, perte de fichiers, secrets, données persistées) et laisse de côté l'interface et le cosmétique. Décompte statique (`#[test]` / `it()`), à titre indicatif :

| Suite                     | Volume                          | Contenu                                                                                                                                                                                                  |
| ------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rust — `src-tauri/tests/` | ≈ 250 tests, 19 fichiers, 8 cibles | arguments FFmpeg, nommage et regex, audio/sous-titres par défaut, espace disque, file d'attente et contrôle du process, garde-fous de sortie (collisions, suppression de partiels), action sur la source, qualité VMAF/SSIM, crypto du token, config, fusion à l'import, crash recovery, contrat `EncodeJob` |
| Frontend — Vitest         | ≈ 298 tests, 24 fichiers          | nommage de sortie, tags de langue, stores fichiers/encodage, règles audio par défaut, préréglages (auto, par fichier, par type), espace disque, action sur la source, vérification, import/export de config, contrat `EncodeJob` |

- `autotests = false` : chaque cible est déclarée dans `Cargo.toml`. La cible `isolated` regroupe 10 suites sans état global (un seul link) ; les suites qui modifient des globals (`tests`, `tests_extended`, `tests_sources`, `p1_merge`, `tests_default_audio`, `tests_state`, `tests_naming_codecs`) ont chacune leur processus.
- `[lib]` et `[[bin]]` ont `test = false` : les tests inline (`#[cfg(test)]` dans `src/`) ne sont **pas exécutés**.
- Les corpus de `shared/` garantissent la cohérence Rust ↔ TypeScript (noms, tags de langue, contrat `EncodeJob`).
- **Volontairement non testés** : thèmes, animations, navigation, tour guidé, raccourcis, colonnes/tri du tableau, aperçu Discord, ETA, blocage de veille. Si l'un d'eux devient sensible, ajouter un test ciblé plutôt que de restaurer une batterie complète.

---

## Notes techniques

- **Sécurité du token** : chiffré avec **DPAPI** (`CryptProtectData`, préfixe `dpapi:`) avant écriture dans `config.json` ; lié à l'utilisateur et à la machine. Un ancien token en clair est lu puis chiffré à la prochaine sauvegarde. Jamais exporté, jamais recopié dans l'environnement.
- **CSP Tauri** : `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' asset: https://asset.localhost data:; connect-src 'self'` + `discord.com`, `discordapp.com`, `api.github.com`, `github.com`. Les appels updater, notes de version et Discord passent par le backend Rust.
- **Permissions** (`capabilities/default.json`) : core, set-theme, show, zoom webview, `shell:allow-open`, dialog, fs (lecture/écriture de texte), notification, updater, `process:allow-restart`.
- **Concurrence** : atomiques lock-free (`CANCEL`, `SKIP`, `PAUSE`, `ENCODING`, PID FFmpeg, progression) pour la boucle chaude ; `Mutex` pour les métadonnées stables (`META`) et la file en attente. Le stderr de FFmpeg est conservé dans un tampon circulaire (500 lignes). Les écritures des listes de nommage sont sérialisées avec rollback mémoire/disque.
- **TLS** : `rustls` avec le provider `ring`, magasin de certificats Windows ; aucun OpenSSL.
- **Processus** : `CREATE_NO_WINDOW` sur tous les appels FFmpeg/ffprobe.
- **Fermeture** : le frontend sauvegarde les préférences et la session ; si un encodage est actif, le backend affiche la confirmation, tue FFmpeg, supprime le partiel et efface le marqueur de crash.
- **Démarrage** : fenêtre créée cachée, affichée par le frontend quand l'interface est prête (filet de sécurité : affichage forcé après 5 s).
- **Scan** : `jwalk` sur thread bloquant, profondeur 32, fichiers cachés inclus, résultats triés.
- **Dolby Vision** : nécessite une build FFmpeg qui transmet les side-data DV et une source DV valide (profil 5, 7 ou 8) ; MKV recommandé. Le flag est inoffensif sur une source sans DV.
- **CPU** : passer à `libx265` ne se limite pas à remplacer `hevc_nvenc` : `-preset pN`, `-cq`, `-spatial-aq`, `-temporal-aq`, `-aq-strength` et `-multipass` sont propres à NVENC (non supporté officiellement).

---

## Limitations connues

- **Windows 10/11 x64 uniquement** ; GPU NVIDIA requis pour l'encodage. La couleur de barre de titre n'est appliquée que sous Windows 11 (build 22000+).
- Si le chiffrement DPAPI échoue, le token est écrit **en clair** (journalisé).
- Une config copiée sur une autre machine ou un autre utilisateur ne permet pas de relire le token (champ vide).
- Seul le **premier flux vidéo** est conservé (`-map 0:v:0`).
- Le tag `bitdepth` est fixe : `10bit` en mode encodage, vide en mode copie.
- En repli audio (« toutes les pistes »), le flag « audio par défaut » n'est pas posé.
- Les sous-titres image (PGS, VobSub) sont copiés et ne s'extraient pas en SRT/ASS ; ⚠️ leur copie vers MP4 n'a pas été vérifiée.
- Pas de détection automatique de sous-titres externes ; extensions d'entrée limitées à `mp4`, `mkv`, `avi`, `mov`, `flv`.
- Le backoff de reconnexion du bot ne se remet pas à zéro après une connexion réussie (5 s doublées jusqu'à 300 s).
- Sans liste blanche activée, le bot n'a aucun contrôle d'accès hormis le salon et le rate limit.
- Les 5 tests inline de `commands/settings.rs` ne sont pas exécutés ; le décompte Rust ci-dessus est statique.
- Préréglage par fichier : pas de raccourci clavier dédié (`Ctrl+P` ne change que le préréglage global) ; la colonne n'est pas triable ; l'extension affichée dans le tableau reste `.mkv` même si le préréglage d'un fichier force MP4 (le fichier produit a bien la bonne extension).
- `Cargo.toml` n'est pas synchronisé avec la version de l'application (choix assumé).
- Le User-Agent des requêtes Discord reste `RenCodeX/2.0`.
- Les mises à jour exigent que le Worker `update-proxy` et le secret `GH_TOKEN` soient déployés et valides.

---

## Historique des évolutions

Synthèse des 270 commits (versions publiées : 1.0.1 le 14 sept. 2026 → 1.2.6 le 9 oct. 2026).

| Version       | Évolutions majeures                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.0.x         | Mise à jour automatique (`tauri-plugin-updater`) + release CI, renommage inline et réordonnancement par glisser-déposer, scan de dossier asynchrone, modales déplaçables, groupes / tags techniques / providers personnalisables, templates de nommage, raccourcis configurables, presets personnalisés, mode Copie/Remux, tags de langue éditables avec régions, chiffrement DPAPI du token et CSP stricte, format `EP1180`, dossier de sortie par défaut |
| 1.1.0 → 1.2.2 | Workflow de bump manuel, relais Cloudflare pour le dépôt privé, onglet À propos, vérification de l'espace disque, historique par fichier et estimations, session et récupération après crash, mise à jour sur confirmation, thème neutre et barre de titre colorée, preset « vidéo copiée · audio réencodé », sous-titre par défaut, aperçu de la commande FFmpeg                                                                                          |
| 1.2.3         | ETA corrigée au début de chaque fichier, règles ordonnées pour l'audio par défaut, détection d'anime par score, correctifs de nommage (titres tronqués, source WEB perdue, faux épisodes), tests de garde-fous, mise à jour des dépendances (Vite 8, vite-plugin-svelte 7)                                                                                                                                                                                 |
| 1.2.4         | Détails techniques de la source, avertissement AV1/HEVC, raccourcis de ligne configurables, onglet historique par fichier, menus réductibles, recherche globale dans les réglages, comparaison de presets, personnalisation avancée de l'interface et sélecteur de thèmes unifié                                                                                                                                                                           |
| 1.2.5         | Barre de progression en une ligne + barre de statut, historique des versions dans À propos, restauration de la fenêtre / onglets au lancement, blocage de la mise en veille pendant l'encodage                                                                                                                                                                                                                                                             |
| 1.2.6         | Tableau de fichiers modernisé (pastilles, colonnes masquables), échelles de typo et d'espacement, taille du texte, toasts actionnables, recherche dans les logs, statut global, annulation de « Vider la session », découpage de `FileTable` en modules, stores regroupés par domaine, liste blanche et diagnostics du bot Discord, export / import de configuration étendu (schéma 2)                                                                     |

---
