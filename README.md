# RenCodeX — Tauri 2 · Svelte 5 · Rust

Encodeur vidéo desktop **H265/HEVC NVENC** pour Windows, avec renommage intelligent des fichiers entièrement personnalisable (groupes de release, tags techniques, providers, sources, tags de langue et templates par type de média), notifications Discord riches, bot de contrôle à distance, scan de dossiers récursif, extraction de sous-titres et mises à jour automatiques.

> Version documentée : **1.0.6** (`tauri.conf.json` / `package.json`). ⚠️ `src-tauri/Cargo.toml` affiche encore `1.0.3` : le pipeline `bump-version.yml` ne touche pas ce fichier (voir [Limitations connues](#limitations-connues)).
> Les points marqués ⚠️ renvoient à la section [Limitations connues](#limitations-connues).

---

## Table des matières

- [Prérequis](#prérequis)
- [Installation](#installation)
- [Développement, tests & build](#développement-tests--build)
- [Mises à jour & releases](#mises-à-jour--releases)
- [Architecture](#architecture)
- [Fonctionnalités](#fonctionnalités)
- [Raccourcis clavier](#raccourcis-clavier)
- [Personnalisation du nom de sortie](#personnalisation-du-nom-de-sortie)
- [Tags de langue](#tags-de-langue)
- [Listes personnalisables (groupes, tags techniques, providers, sources)](#listes-personnalisables-groupes-tags-techniques-providers-sources)
- [Encodage vidéo](#encodage-vidéo)
- [Règles audio](#règles-audio)
- [Sous-titres](#sous-titres)
- [Miniatures vidéo](#miniatures-vidéo)
- [Configuration Discord](#configuration-discord)
- [Presets d'encodage](#presets-dencodage)
- [Stockage des données](#stockage-des-données)
- [Import / Export](#import--export)
- [Notes techniques](#notes-techniques)
- [Limitations connues](#limitations-connues)

---

## Prérequis

| Outil                                   | Version minimale   |
| --------------------------------------- | ------------------ |
| [Rust + Cargo](https://rustup.rs/)      | 1.77+ (stable)     |
| [Node.js](https://nodejs.org/)          | 18+ (20 en CI)     |
| [FFmpeg + ffprobe](https://ffmpeg.org/) | 6.x (avec NVENC)   |
| GPU NVIDIA                              | Kepler+ (GTX 600+) |
| Windows                                 | 10/11 (x64)        |

L'application est **Windows uniquement** en pratique (voir [Notes techniques](#notes-techniques)). `ffprobe` doit se trouver dans le même dossier que `ffmpeg`.

### Outils C++ requis par Tauri

```powershell
winget install Microsoft.VisualStudio.2022.BuildTools
# Cocher "Desktop development with C++" dans l'installateur
# WebView2 est inclus nativement dans Windows 11
```

---

## Installation

```powershell
# 1. Cloner le dépôt
git clone https://github.com/Alexl3004/RencodeX.git
cd RencodeX

# 2. Installer les dépendances JS
npm install
```

### Configurer le chemin FFmpeg

Le chemin est résolu dans cet ordre (le premier qui existe gagne) :

1. Variable d'environnement `RENCODEX_FFMPEG_PATH`
2. Valeur `ffmpeg_path` de `%APPDATA%\RenCodeX\config.json` (modifiable dans Paramètres → _FFmpeg_)
3. Chemin par défaut `C:\Outil\ffmpeg\bin\ffmpeg.exe`
4. `ffmpeg` trouvé dans le `PATH` système

```powershell
$env:RENCODEX_FFMPEG_PATH = "C:\chemin\vers\ffmpeg.exe"
```

Au démarrage, l'application vérifie FFmpeg et écrit le résultat (version ou avertissement) dans les logs. L'onglet Paramètres → _FFmpeg_ affiche l'état (introuvable / non exécutable / version).

> **Priorités :** pour le chemin FFmpeg, la variable d'environnement est prioritaire sur la config UI. Pour les identifiants Discord, c'est l'inverse : la config UI est prioritaire, et les variables d'environnement ne servent que de fallback si les champs sont vides. Paramètres → _Environnement_ indique quelles variables sont détectées.

---

## Développement, tests & build

```powershell
# Lancer en mode développement (hot-reload)
npm run tauri dev

# Tests Rust (nommage, langues, groupes, sources, casse, regex : ~195 tests)
cd src-tauri
cargo test

# Tests frontend (moteur de tags de langue TypeScript, via Vitest)
# Aucun script npm dédié n'est déclaré dans package.json : lancer directement
npx vitest run

# Build production (génère .msi et .exe NSIS)
npm run tauri build
# Installateur généré dans :
# src-tauri/target/release/bundle/
```

Les tests d'intégration Rust (`src-tauri/tests/`) n'exercent que les modules exposés par `lib.rs` : `models`, `naming` et `utils`. Ils sont répartis sur 4 fichiers (`tests.rs`, `tests_extended.rs`, `tests_custom_groups.rs`, `tests_sources.rs`). L'encodage, le bot Discord et la base de données ne sont pas couverts par des tests automatisés.

Le moteur de tags de langue est testé **des deux côtés** (Rust et TypeScript) contre un même jeu de cas de référence, `shared/lang_tag_cases.json`, afin de garantir que le frontend (aperçu en temps réel) et le backend (calcul appliqué) produisent le même résultat.

---

## Mises à jour & releases

### Mise à jour automatique dans l'application

Au démarrage, RenCodeX interroge `tauri-plugin-updater`. Si une version plus récente existe, elle est **téléchargée, installée puis l'application redémarre automatiquement**, sans confirmation. En cas d'échec, l'erreur est ignorée en silence (vérification « silencieuse »).

Pour que cela fonctionne, il faut renseigner dans `src-tauri/tauri.conf.json` :

- `plugins.updater.endpoints` : l'URL du `latest.json` de vos releases. Elle pointe désormais vers `https://github.com/Alexl3004/RencodeX/releases/latest/download/latest.json` ;
- `plugins.updater.pubkey` : la clé publique associée à votre clé de signature.

### Pipeline GitHub Actions

| Workflow                          | Déclencheur                                               | Rôle                                                                                                                           |
| --------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `.github/workflows/bump-version.yml` | Push sur `main` touchant `src/`, `src-tauri/` ou `package.json` | Incrémente le **patch** dans `tauri.conf.json` et `package.json` (pas `Cargo.toml`), commit `chore: bump version to X`, crée le tag `vX` |
| `.github/workflows/release.yml`      | Push sur `main` touchant `tauri.conf.json` avec un commit `chore: bump version to …` | Build Windows via `tauri-action`, publie la release GitHub signée                                                              |

Secrets requis : `RELEASE_PAT`, `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

> Le décalage entre `Cargo.toml` (1.0.3) et `tauri.conf.json`/`package.json` (1.0.6) vient de ce que `bump-version.yml` ne met à jour ni ne lit `Cargo.toml` : la version affichée par Tauri/npm avance, celle du crate Rust reste figée.

---

## Architecture

```
RenCodeX/
├── .github/workflows/
│   ├── bump-version.yml                    # Bump de version + tag
│   └── release.yml                         # Build & publication (tauri-action)
│
├── shared/                                 # Sources de vérité partagées Rust ↔ TypeScript
│   ├── lang_tag_default_mapping.json       # Mapping par défaut du moteur de tags de langue (alias + règles)
│   └── lang_tag_cases.json                 # Jeu de cas de test partagé (validé par cargo test ET vitest)
│
├── src-tauri/                              # Backend Rust
│   ├── src/
│   │   ├── main.rs                         # Point d'entrée Tauri, plugins, supervision du bot Discord (backoff), fermeture protégée
│   │   ├── lib.rs                          # Exporte models, naming, utils pour les tests d'intégration
│   │   ├── models.rs                       # Structs partagées (AppConfig, EncodingPrefs, EncodeJob, Stats…)
│   │   ├── state.rs                        # État global : atomiques cancel/pause/skip, métriques, PID FFmpeg, état du bot
│   │   ├── db.rs                           # SQLite via SeaORM (init, migration DDL, migration stats.json, CRUD, reset complet)
│   │   ├── utils.rs                        # Chemins FFmpeg/config, langues, Title Case, sanitize, resolve_config
│   │   ├── commands_lang_tags.rs           # Commande set_lang_tag_mapping : pousse le mapping édité en UI vers le moteur Rust
│   │   ├── commands/                       # Commandes Tauri exposées au frontend
│   │   │   ├── encoding.rs                 # check_ffmpeg, analyze_file, clean_filename, start/cancel/pause/resume/skip, reorder_queue
│   │   │   ├── files.rs                    # get_default_output_dir, scan_folder, expand_dropped_paths, list_subtitle_tracks, extract_subtitles (+cancel/reset), generate_thumbnail
│   │   │   ├── settings.rs                 # load/save config & prefs, stats, reset_stats, export/import config, export sessions, catalogue Discord, start/stop/statut du bot
│   │   │   ├── discord.rs                  # send_discord_* (notifications de test / envoi manuel)
│   │   │   ├── groups.rs                   # Groupes de release intégrés + personnalisés (persistés dans custom_groups.json)
│   │   │   ├── tech_tags.rs                # Tags techniques intégrés + personnalisés + désactivation (tech_tags.json)
│   │   │   ├── providers.rs                # Providers de streaming intégrés + personnalisés + désactivation (providers.json)
│   │   │   └── sources.rs                  # Sources vidéo intégrées + personnalisées + alias + désactivation (sources.json)
│   │   ├── services/
│   │   │   ├── media.rs                    # Analyse ffprobe + construction de la commande FFmpeg + boucle de progression + détection de collision de sortie
│   │   │   ├── notify.rs                   # Embeds Discord (avec miniature)
│   │   │   ├── discord_bot.rs              # Bot Twilight (gateway WebSocket) : commandes, panneau interactif
│   │   │   └── discord_fields.rs           # Catalogue et valeurs par défaut des champs d'embed
│   │   ├── naming/
│   │   │   ├── filename.rs                 # Pipeline de nettoyage / parsing des noms de fichiers
│   │   │   ├── regex.rs                    # Regex pré-compilées (once_cell) + gestion des listes groupes/tags/providers/sources personnalisables
│   │   │   └── lang_tags.rs                # Moteur de tags de langue piloté par règles (VF, VOSTFR, MULTI…), mapping éditable en mémoire (RwLock)
│   │   ├── entities/                       # Entités SeaORM (stats, encode_sessions, extract_sessions, file_records, encoded_files)
│   │   └── migrations/m20240101_000001_init.sql
│   ├── tests/                              # tests.rs, tests_extended.rs, tests_custom_groups.rs, tests_sources.rs (~195 tests)
│   ├── capabilities/default.json           # Permissions Tauri (dialog, fs, shell:open, notification, updater, process:restart)
│   ├── build.rs · Cargo.toml · tauri.conf.json · icons/
│
├── src/                                    # Frontend SvelteKit (adapter-static, SSR désactivé) + Svelte 5 (runes)
│   ├── app.css · app.html · app.d.ts
│   ├── routes/
│   │   ├── +layout.svelte · +layout.ts
│   │   └── +page.svelte                    # Shell principal + navigation (verticale / horizontale) + contrôle des mises à jour au démarrage
│   ├── ui/                                 # Composants (alias `$components`)
│   │   ├── TopBar.svelte                   # Logo, statut, onglets, thème, raccourcis, « vider la session »
│   │   ├── ControlBar.svelte               # Encoder / Pause / Reprendre / Annuler / Skip / Extraire
│   │   ├── FileToolbar.svelte              # Ajout de fichiers, scan de dossier, dossier de sortie
│   │   ├── FileTable.svelte                # Liste des fichiers, sélection clavier, drag & drop natif Tauri
│   │   ├── ProgressPanel.svelte            # Progression, vitesse moyennée, ETA fichier et total
│   │   ├── KeyCapture.svelte                # Capture d'une combinaison clavier (utilisé par l'onglet Raccourcis)
│   │   ├── OutputDirPicker.svelte · ToastNotif.svelte
│   │   ├── ShortcutManager.svelte          # Applique les raccourcis clavier (désormais configurables) globalement
│   │   ├── Log/LogConsole.svelte           # Console de logs (info / warn / error / success)
│   │   ├── menus/FileContextMenu.svelte    # Menu clic droit par fichier
│   │   ├── modals/                         # FileModal (détail), FileLangModal (pistes), FileRenameModal, ThumbnailModal, ShortcutsModal
│   │   ├── popovers/                       # LangPopover, LangSelector
│   │   ├── encoding/                       # EncodingSettings + PresetsTab, VideoTab, AudioTab, ContainerTab, SubtitlesTab, LanguagesTab
│   │   ├── renaming/                       # RenamingSettings + FormatTab, TagsTab, TeamTab, LangTagsTab, GroupsTab, PreviewTab, TemplateEditor, SourceList, RegionSelect, ExclusionList
│   │   ├── dashboard/                      # Dashboard + EncodageTab, ExtractionTab, HistoryTab, CompressionChart
│   │   └── setting/                        # Settings + InterfaceTab, FfmpegTab, PresetsTab (chemins), DiscordTab, BotTab, NotifRow, EnvTab, ConfigTransfer, ShortcutsTab
│   └── lib/
│       ├── actions/draggable.ts            # Action Svelte pour déplacer les fenêtres/modales
│       ├── stores/
│       │   ├── encoder.svelte.ts           # Façade : réunit les stores, dossier de sortie, navigation, reset
│       │   ├── encoding.store.svelte.ts    # Construction des jobs, événements Tauri (progression, avertissements, fichiers partiels, collisions de sortie), pause/annulation, extraction de sous-titres
│       │   ├── files.store.svelte.ts       # Fichiers, analyse ffprobe (concurrente), sélections, overrides de langue, sous-titres externes
│       │   ├── prefs.store.svelte.ts       # Préférences d'encodage/nommage (dont le mapping de tags de langue), presets intégrés, presets audio/encodage personnalisés
│       │   ├── naming.ts                   # Tag order legacy + moteur de templates par type de média (buildOutputNameFromTemplate), détection movie/series/anime
│       │   ├── langTags.ts                 # Portage TypeScript du moteur de tags de langue (miroir de naming/lang_tags.rs), testé par langTags.test.ts
│       │   ├── shortcuts.store.svelte.ts   # Raccourcis clavier configurables (persistés en localStorage), lus par ShortcutManager, écrits par ShortcutsTab
│       │   ├── stats.svelte.ts             # Statistiques et sessions (lecture/écriture/réinitialisation SQLite via Tauri)
│       │   ├── theme.svelte.ts             # Thème sombre/clair, palettes, couleurs personnalisées
│       │   └── toasts.svelte.ts · updater.svelte.ts · types.ts
│       └── utils.ts                        # Formatage durée / taille
│
├── static/favicon.ico
└── svelte.config.js · vite.config.ts · tsconfig.json · package.json
```

**Stack :** Tauri 2 (plugins shell, dialog, fs, notification, opener, updater, process), SvelteKit + Svelte 5, Tailwind CSS 4, Skeleton UI, layerchart, lucide, ldrs ; côté Rust : tokio, SeaORM/SQLite, jwalk, reqwest (rustls), Twilight (Discord), crate `windows` ; tests frontend via Vitest.

---

## Fonctionnalités

| Fonctionnalité                                                                                | Statut |
| --------------------------------------------------------------------------------------------- | ------ |
| Drag & drop de fichiers **et de dossiers** (natif Tauri) — les dossiers déposés sont scannés  | ✅     |
| Ajout de fichiers par sélection multiple (`mp4`, `mkv`, `avi`, `mov`, `flv`)                  | ✅     |
| Scan de dossier récursif (profondeur max 32) avec compteur en direct                          | ✅     |
| Presets de dossiers de sortie + historique de dossiers                                        | ✅     |
| Analyse ffprobe asynchrone et concurrente (2 à 8 analyses simultanées)                        | ✅     |
| Détection des pistes audio & sous-titres, sélection par langue globale ou par fichier         | ✅     |
| Override de langue par piste (par fichier), notamment pour les pistes `und`                   | ✅     |
| Encodage H265 NVENC (CRF/`-cq`, preset p1–p7, profil main10, `p010le`)                        | ✅     |
| Mode vidéo copie (passe-through sans réencodage)                                              | ✅     |
| Préservation des métadonnées HDR (primaires, transfert, espace colorimétrique)                | ✅     |
| Détection HDR10 / HDR10+ / HLG / Dolby Vision (nom de fichier puis métadonnées ffprobe)       | ✅     |
| Dolby Vision (`preserve_dv` avec `-strict experimental`, MKV recommandé)                      | ✅     |
| AQ spatiale / temporelle + force de l'AQ configurable                                         | ✅     |
| Multipass NVENC (`disabled` / `qres` / `fullres`)                                             | ✅     |
| Conteneur MKV ou MP4                                                                          | ✅     |
| Règles audio par codec source (copie / réencodage AAC, AC3, Opus) + débit configurable        | ✅     |
| Presets audio intégrés (Tout copier / Intelligent / Tout réencoder) et **presets audio personnalisés** | ✅     |
| Règles de sous-titres par codec source (copie / conversion SRT, ASS, mov_text)                | ✅     |
| Intégration de sous-titres externes `.srt` / `.ass` (ajout manuel par fichier)                | ✅     |
| Presets d'encodage intégrés (Rapide / Équilibré / Haute qualité / Archive) + **presets d'encodage personnalisés** | ✅     |
| Sélection d'une partie de la file pour encoder / extraire                                     | ✅     |
| Réordonnancement de la file, suppression avec annulation                                      | ✅     |
| Progression temps réel (vitesse moyennée, ETA fichier + total)                                | ✅     |
| Annulation depuis l'interface (suppression du fichier partiel)                                | ✅     |
| Annulation / skip depuis Discord (fichier partiel supprimé, comme depuis l'UI)                | ✅     |
| Pause / Reprise (suspension OS native via NtSuspendProcess/NtResumeProcess)                   | ✅     |
| Skip du fichier en cours                                                                      | ✅     |
| Protection à la fermeture si encodage actif                                                   | ⚠️ à vérifier |
| Détection des collisions de nom de sortie (fichier existant ou doublon dans la file)          | ✅     |
| Notifications Windows natives (fichier terminé, échec, annulé, ignoré, file terminée)         | ✅     |
| Génération de miniature avec sélecteur de timestamp                                           | ✅     |
| Nettoyage intelligent de noms de fichiers (regex pré-compilées)                               | ✅     |
| Renommage par **templates éditables par type de média** (film / série / anime), variables librement positionnables | ✅ |
| Mode legacy : ordre des tags du nom de sortie personnalisable, tags désactivables             | ✅     |
| Casse, séparateur, format S/E, année, source WEB, provider configurables                      | ✅     |
| Tag `team` insérable à n'importe quelle position                                              | ✅     |
| Moteur de **tags de langue basé sur des règles** (VF, VO, VOSTFR, MULTI…), éditable dans l'UI et partagé Rust/TypeScript | ✅ |
| **Groupes de release, tags techniques, providers et sources** personnalisables (ajout, désactivation, alias) | ✅ |
| Renommage assisté par fichier avec aperçu en temps réel                                       | ✅     |
| Extraction de sous-titres (SRT / ASS), annulable                                              | ✅     |
| Menu contextuel par fichier (infos, aperçu, renommer, langues, sous-titres externes)          | ✅     |
| **Raccourcis clavier entièrement reconfigurables** (Paramètres → Raccourcis) + modale d'aide (`Ctrl+:`) | ✅ |
| Console de logs avec compteur d'erreurs/avertissements (500 lignes max)                       | ✅     |
| Thème sombre / clair, 12 palettes, couleurs d'accent et de fond personnalisées                | ✅     |
| Layout de navigation configurable (vertical / horizontal, global et interne)                  | ✅     |
| Préférences d'encodage et config générale persistantes (JSON)                                 | ✅     |
| Export / Import de configuration (JSON)                                                       | ✅     |
| Export des sessions d'encodage (JSON / CSV)                                                   | ✅     |
| Base SQLite (SeaORM) : statistiques cumulées, sessions, records, réinitialisation complète    | ✅     |
| Dashboard de statistiques (encodage + extraction) et historique des **sessions**              | ✅     |
| Historique détaillé **par fichier**                                                           | ❌ la table `encoded_files` existe mais n'est pas alimentée |
| Notifications Discord riches (embeds colorés + miniature), notes personnalisées               | ✅     |
| Champs Discord activables/désactivables par type de notification                              | ✅ pris en compte pour toutes les notifications (test **et** encodage réel) |
| Bot Discord avec commandes à distance (Twilight gateway)                                      | ✅     |
| Panneau de contrôle interactif Discord (boutons inline, réponses éphémères)                   | ✅     |
| Rate limiting du bot (2 commandes / 10 s par utilisateur)                                     | ✅     |
| Reconnexion automatique du bot (backoff exponentiel, max 5 min)                               | ✅     |
| Mise à jour automatique + pipeline de release GitHub Actions                                  | ⚠️ endpoint updater configuré, clé de signature à renseigner |

---

## Raccourcis clavier

Les raccourcis clavier sont **entièrement personnalisables** depuis Paramètres → _Raccourcis_ (`ShortcutsTab.svelte`) : chaque action peut se voir attribuer une combinaison capturée en direct (`KeyCapture.svelte`). Les valeurs par défaut ci-dessous sont celles définies dans `shortcuts.store.svelte.ts` et sont persistées en `localStorage` (`rencodex.shortcuts.v1`). Les raccourcis sont ignorés lorsqu'un champ de saisie a le focus. La liste complète (avec les combinaisons réellement configurées) s'affiche avec **`Ctrl+:`** (ou le bouton clavier de la barre du haut).

| Groupe     | Action par défaut                                   | Raccourci par défaut    |
| ---------- | ----------------------------------------------------- | ------------------------ |
| Fichiers   | Ajouter des fichiers                                 | `Ctrl+O`                |
|            | Scanner un dossier                                   | `Ctrl+Maj+O`            |
|            | Supprimer les fichiers sélectionnés (onglet Accueil) | `Suppr` / `Retour`      |
|            | Tout sélectionner / tout désélectionner (Accueil)   | `Ctrl+A` / `Ctrl+Maj+A` |
| Encodage   | Lancer l'encodage                                   | `Ctrl+Entrée`           |
|            | Pause / Reprise (pendant un encodage)               | `Espace`                |
| Navigation | Paramètres                                          | `Ctrl+,`                |
|            | Logs                                                 | `Ctrl+L`                |
| Aide       | Ouvrir/fermer la modale des raccourcis               | `Ctrl+:`                |

> Comme ces combinaisons sont éditables, considérez ce tableau comme les valeurs d'usine et vérifiez l'onglet _Raccourcis_ pour la configuration réellement active.

---

## Personnalisation du nom de sortie

Le panneau **Nommage** (onglets Format, Tags, Tags de langue, Team, Groupes, Aperçu) permet d'adapter entièrement le nom généré pour chaque fichier, sans toucher au code. Le nom est calculé côté Rust (`clean_filename`) pour l'analyse, puis assemblé côté front (`naming.ts`) selon vos réglages. Deux modes de composition coexistent :

- **Mode legacy (ordre de tags)** : une liste ordonnée et activable/désactivable de tags fixes (onglet _Tags_), comme dans les versions précédentes.
- **Mode template (`TemplateEditor.svelte`)** : un gabarit texte librement éditable **par type de média** (film / série / anime), dans lequel les variables (`{title}`, `{year}`, `{se}`…) peuvent être positionnées n'importe où, dupliquées ou omises. Le type de média du fichier est détecté automatiquement (`detectMediaKind`) pour choisir le bon gabarit.

### Tags disponibles

| Id           | Description                                                        | Exemple                     |
| ------------ | ------------------------------------------------------------------ | ---------------------------- |
| `title`      | Titre nettoyé                                                      | `Jujutsu Kaisen`            |
| `year`       | Année (films)                                                      | `(2021)`                    |
| `se`         | Saison/Épisode                                                     | `S03E01`                    |
| `edition`    | Édition spéciale                                                   | `Director's Cut`, `IMAX`…   |
| `audio`      | Tag audio/langue calculé par le moteur de tags de langue           | `VOSTFR`, `VF`, `MULTI`…    |
| `resolution` | Résolution vidéo                                                   | `1080P`                     |
| `provider`   | Plateforme de streaming détectée dans le nom source                | `AMZN`, `NF`…               |
| `source`     | Source vidéo                                                       | `BluRay`, `WEB-DL`…         |
| `hdr`        | Format HDR                                                         | `HDR10`, `DV HDR10`, `HLG`  |
| `codec`      | Codec vidéo (codec de sortie ; codec source en mode copie)         | `H265`                      |
| `bitdepth`   | Profondeur de couleur (valeur fixe, voir Limitations)              | `10bit`                     |
| `audioCodec` | Codec(s) audio de sortie                                           | `AAC`, `AAC-AC3`…           |
| `team`       | Tag libre, ignoré si vide                                          | `MaTeam`                    |
| `japver`     | Ajoute `(Japanese ver.)` si l'option est activée                   | `(Japanese ver.)`           |

Ordre par défaut (mode legacy, et gabarit par défaut du mode template) : `title · year · se · edition · audio · resolution · provider · source · hdr · codec · bitdepth · audioCodec · team · japver`.

### Réordonner / désactiver (mode legacy)

Chaque tag dispose de boutons ↑ / ↓ et peut être désactivé individuellement. Le tag `team` est ignoré tant qu'aucun texte n'est saisi.

**Exemple** avec l'ordre par défaut et la team `MaTeam` :

```
Jujutsu Kaisen S03E01 VOSTFR 1080P BluRay H265 10bit AAC MaTeam
```

### Options de format

| Option               | Valeurs                                                                        | Défaut          |
| --------------------- | ------------------------------------------------------------------------------ | --------------- |
| Format saison/épisode | `S01E01`, `S1E01`, `S1 E01`, `1x01` (multi-épisodes `S01E01-E02` gérés)        | `S01E01`        |
| Casse du titre       | original, MAJUSCULES, minuscules, Title Case                                   | original        |
| Casse de la résolution | majuscules, minuscules                                                       | majuscules      |
| Format du codec      | `H265`, `H.265`, `HEVC`                                                        | `H265`          |
| Casse de la source   | original, majuscules, minuscules                                               | original        |
| Format WEB           | `WEB-DL`, `WEBDL`, `Web-DL`                                                    | `WEB-DL`        |
| Année                | `(2021)` ou `2021`                                                             | parenthèses     |
| Provider             | original, majuscules, minuscules, masqué (⚠️ « original » s'affiche en majuscules) | original    |
| Séparateur de tags   | espace, `.`, `_`                                                               | espace          |
| Conserver `(Japanese ver.)` | oui / non                                                               | non             |

### Tag audio (`audio`)

Voir la section [Tags de langue](#tags-de-langue) : ce n'est plus une table fixe, mais le résultat du moteur de règles.

### Nettoyage du nom source

Le pipeline détecte (avant tout remplacement) année, résolution, source, HDR, édition et provider, puis nettoie le titre : points/tirets bas, crochets, groupes de release connus (fansub anime et P2P généralistes), sigles techniques, saison/épisode (`S01E01`, `1x01`, `Saison 1 Episode 2`, `S3 - 01`, `OVA/OAD/ONA`, numéro final…). Les tags HDR sont normalisés (`DV` toujours en premier : `DV HDR10`, `DV HDR10+`…). Les noms réservés Windows et les caractères interdits sont neutralisés, et les noms sont tronqués à 200 caractères. Les listes de groupes, tags techniques, providers et sources reconnues sont désormais **personnalisables** (voir section suivante) plutôt que figées dans le code.

---

## Tags de langue

Le tag `audio` (VF, VO, VOSTFR, MULTI…) n'est plus calculé par une table de correspondance fixe : il repose sur un **moteur de règles éditable**, partagé entre le backend (`src-tauri/src/naming/lang_tags.rs`) et le frontend (`src/lib/stores/langTags.ts`), tous deux initialisés depuis `shared/lang_tag_default_mapping.json` et validés contre le même jeu de cas de test `shared/lang_tag_cases.json`.

- Chaque **règle** associe un tag de sortie à des conditions (`when`) portant sur le nombre de pistes audio, la langue et la région de la piste audio principale, et le nombre/l'inclusion des sous-titres (ex. « audio japonais + sous-titre français → `VOSTFR` »).
- Des **alias** font correspondre un code de langue (et éventuellement une région) à une entrée du moteur.
- L'onglet _Tags de langue_ (`LangTagsTab.svelte`) permet d'éditer ce mapping depuis l'interface ; il est sauvegardé dans `encoding_prefs.json` (champ `lang_tag_mapping`) et poussé au backend Rust via la commande `set_lang_tag_mapping` à chaque chargement des préférences et à chaque modification.
- Le mapping n'est **pas** persisté séparément côté Rust : il vit en mémoire (verrou `RwLock`) et doit être repoussé par le frontend à chaque démarrage de l'application.

---

## Listes personnalisables (groupes, tags techniques, providers, sources)

Quatre familles d'éléments retirés du titre lors du nettoyage du nom de fichier sont désormais gérables depuis l'interface (onglet _Groupes_ du panneau Nommage, plus les composants `SourceList.svelte`, `RegionSelect.svelte`, `ExclusionList.svelte`) et persistées dans des fichiers JSON à côté de `config.json` :

| Famille           | Commandes Tauri                                                                 | Fichier persistant    | Particularité                                  |
| ------------------ | ---------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------ |
| Groupes de release | `get_known_groups`, `add_custom_group`, `remove_custom_group`                     | `custom_groups.json`   | Liste intégrée en lecture seule + ajouts utilisateur |
| Tags techniques    | `get_tech_tags`, `add_custom_tech_tag`, `remove_custom_tech_tag`, `set_tech_tag_enabled` | `tech_tags.json`       | Tags intégrés désactivables individuellement    |
| Providers de streaming | `get_providers`, `add_custom_provider`, `remove_custom_provider`, `set_provider_enabled` | `providers.json`       | Sigles intégrés désactivables individuellement  |
| Sources vidéo      | `get_sources`, `add_custom_source`, `remove_custom_source`, `set_source_enabled`, `set_source_aliases` | `sources.json`         | Sources personnalisées **et** alias sur les sources intégrées |

Chaque modification est appliquée **immédiatement** au pipeline de nettoyage (`naming::regex`) sans redémarrage, et un verrou interne (`WRITE_LOCK`) sérialise les cycles lecture → écriture disque → application en mémoire pour éviter qu'un ajout et une désactivation concurrents ne s'écrasent. En l'absence de ces fichiers JSON, le comportement reste strictement celui d'origine (listes intégrées uniquement).

---

## Encodage vidéo

### Codec et GPU

RenCodeX encode en **H265/HEVC** via le codec matériel `hevc_nvenc` de NVIDIA, en profil `main10` / `p010le` (10 bits). Un GPU NVIDIA Kepler+ est requis.

Pour encoder en CPU, il ne suffit **pas** de remplacer `hevc_nvenc` par `libx265` dans `src-tauri/src/services/media.rs` : les arguments `-preset pN`, `-cq`, `-spatial-aq`, `-temporal-aq`, `-aq-strength` et `-multipass` sont spécifiques à NVENC et doivent être adaptés en parallèle (`-crf`, `-preset medium`, etc.).

### Options disponibles

| Option            | Description                                                                         |
| ----------------- | ------------------------------------------------------------------------------------ |
| **CRF**           | Qualité cible transmise à NVENC via `-cq` (plus bas = meilleure qualité). Défaut : 28 |
| **Preset NVENC**  | Vitesse d'encodage (p1 = rapide … p7 = lent). Défaut : **p5**                       |
| **AQ spatiale**   | Adaptive Quantization spatiale                                                      |
| **AQ temporelle** | AQ temporelle                                                                       |
| **Force AQ**      | Intensité de l'AQ (défaut 8), appliquée si une AQ est active                        |
| **Multipass**     | `disabled`, `qres` (rapide) ou `fullres`                                            |
| **Mode vidéo**    | `encode` (réencodage NVENC) ou `copy` (passe-through, les réglages NVENC sont ignorés) |
| **HDR**           | Copie des primaires / transfert / espace colorimétrique + `color_range tv` si la source est HDR |
| **Dolby Vision**  | `preserve_dv` ajoute `-strict experimental` pour tenter de conserver le RPU (MKV recommandé) |
| **Conteneur**     | MKV (Matroska, défaut) ou MP4                                                       |

Détails de la commande FFmpeg générée : seul le premier flux vidéo est conservé (`-map 0:v:0`), les métadonnées et **chapitres** sont copiés (`-map_metadata 0 -map_chapters 0`), la progression est lue via `-progress pipe:1`, et le fichier de sortie est écrit avec `-y`. Avant tout lancement de FFmpeg, une collision de nom de sortie est détectée — fichier de sortie déjà existant sur le disque, ou deux fichiers de la même file produisant le même nom de sortie — auquel cas le job concerné est rejeté (statut « erreur », événement `output-collision`) plutôt que d'écraser silencieusement une donnée existante.

### Pause / Reprise

La pause suspend le processus FFmpeg au niveau OS via `NtSuspendProcess` (Windows). La reprise via `NtResumeProcess` repart exactement là où FFmpeg s'était arrêté. En cas d'annulation pendant une pause, FFmpeg est d'abord repris puis tué pour qu'il relâche le fichier de sortie.

### Progression

Le pourcentage est calculé avec la priorité `out_time` > numéro de frame > vitesse × temps écoulé. La vitesse affichée est une moyenne glissante sur 20 mesures. L'ETA du fichier et de la file est estimé à partir de cette vitesse.

---

## Règles audio

Les règles s'appliquent **par codec source** (onglet _Audio_ du panneau d'encodage). Pour chaque codec détecté (AAC, AC3, E-AC3, DTS, TrueHD, FLAC, MP3, Opus, Vorbis, PCM 16/24 ou « Autre »), on choisit `copy` ou `reencode` avec un codec cible (`aac`, `ac3`, `opus` — Opus n'est proposé qu'en MKV) et un débit commun (128 à 320 kb/s, défaut **192**).

Le mode **Intelligent** (règles par défaut) copie les codecs déjà compatibles et réencode les autres :

| Codec source                        | Action           |
| ------------------------------------- | ------------------ |
| AAC, AC3, E-AC3, OPUS               | Copie directe    |
| DTS, TrueHD, FLAC, MP3, Vorbis, PCM | Réencodage → AAC |

Trois **presets audio** intégrés — _Tout copier_, _Intelligent_, _Tout réencoder_ (AAC) — sont disponibles, et vous pouvez enregistrer, renommer et supprimer vos propres presets audio. Ceux-ci sont stockés dans le `localStorage` de l'application (donc **non inclus** dans l'export de configuration).

**Sélection des pistes :** seules les pistes dont la langue (après override éventuel) est sélectionnée sont conservées, globalement ou par fichier. Si aucune piste ne correspond, **toutes** les pistes audio sont incluses en fallback ; un avertissement (`encode-warning`) est remonté dans les logs et via une notification lors de l'encodage lui-même, en plus de l'écriture dans les logs Rust au moment de l'analyse. Les pistes copiées conservent uniquement la métadonnée de langue.

---

## Sous-titres

### Règles par codec

L'onglet _Sous-titres_ définit, par codec source, s'il faut **copier** la piste ou la **convertir** (SRT, ASS, `mov_text` selon le conteneur) :

| Codec source            | Action par défaut     |
| ------------------------ | ------------------------ |
| SRT, ASS, SSA, WebVTT   | Copie                 |
| `mov_text`              | Conversion → SRT      |
| PGS, VobSub (DVD)       | Copie (image, non convertible en texte) |

Sans sous-titre retenu pour un fichier, la sortie est produite avec `-sn`.

### Sous-titres externes

Un fichier `.srt` ou `.ass` peut être ajouté à un fichier via le menu contextuel ou la fenêtre de détail. Sa langue et son titre sont modifiables, et il est intégré comme piste supplémentaire lors de l'encodage. Il n'y a pas de détection automatique des sous-titres voisins.

### Extraction

Le bouton **Extraire** de la barre de contrôle extrait les pistes de sous-titres sélectionnées (langues choisies globalement ou par fichier) vers des fichiers `<nom>.<langue>.<ext>`. Options (onglet _Sous-titres_ du panneau d'encodage) :

- **Format** : SRT ou ASS
- **Nommage** : nom source du fichier ou nom nettoyé
- **Dossier de sortie** : dossier de la source, Téléchargements, ou chemin personnalisé

L'extraction peut être annulée à tout moment (le processus FFmpeg est tué immédiatement). Les sous-titres image (PGS, VobSub) ne peuvent pas être extraits en SRT/ASS.

---

## Miniatures vidéo

Un clic sur la miniature d'un fichier (ou son raccourci clavier configuré) ouvre la **ThumbnailModal** qui permet de :

- prévisualiser une frame extraite par FFmpeg à un timestamp donné (défaut `00:00:30`) ;
- ajuster le timestamp manuellement.

La frame est extraite en JPEG (largeur 480 px, seek rapide sur keyframe) dans un fichier temporaire (`%TEMP%\renc_thumb_<hash>.jpg`) qui est **lu puis supprimé aussitôt** : l'image est transmise au front en base64. Les notifications Discord peuvent joindre une miniature.

---

## Configuration Discord

RenCodeX peut envoyer des notifications Discord via un bot et écouter des commandes à distance.

> **Bibliothèque** : le bot utilise **Twilight** (gateway WebSocket) avec `rustls-native-roots` — aucune dépendance à OpenSSL ni à vcpkg.

### Préparer le bot

1. Créer une application et un bot dans le [portail développeur Discord](https://discord.com/developers/applications).
2. Activer l'intent privilégié **Message Content Intent** (indispensable pour lire les commandes `!…`).
3. Inviter le bot sur votre serveur avec les droits d'envoi de messages et d'embeds.
4. Récupérer le token et les identifiants des salons (logs et commandes).

### Connexion

**Via l'UI Paramètres → Discord (prioritaire) :**

| Champ                | Rôle                                         |
| --------------------- | ---------------------------------------------- |
| `Token du bot`       | Token Discord du bot                         |
| `Salon de logs`      | Channel pour les embeds de notification      |
| `Salon de commandes` | Channel écouté par le bot pour les commandes |

**Variables d'environnement (fallback si champs vides dans l'UI) :**

```powershell
$env:RENCODEX_DISCORD_TOKEN       = "Bot_token_ici"
$env:RENCODEX_DISCORD_LOG_CHANNEL = "ID_salon_logs"
$env:RENCODEX_DISCORD_CMD_CHANNEL = "ID_salon_commandes"
```

Le sous-onglet _Connexion_ permet de démarrer/arrêter le bot et affiche son statut ; l'arrêt manuel est mémorisé (`discord_bot_stopped`) pour le prochain lancement. Le bot se reconnecte automatiquement en cas de déconnexion, avec un **backoff exponentiel** (5 s, doublé à chaque échec, plafonné à 5 min). Il abandonne après 5 échecs d'authentification consécutifs. La configuration est relue à chaque redémarrage du bot.

> **Sécurité :** le token saisi dans l'UI est enregistré **en clair** dans `config.json` (et dans les exports). Le bot ne vérifie **aucune autorisation** : toute personne pouvant écrire dans le salon de commandes peut piloter l'encodage. Restreignez donc l'accès à ce salon. Un **rate limiting** par utilisateur est actif : 2 commandes maximum sur une fenêtre glissante de 10 secondes.

### Notifications disponibles

Chaque type peut être activé/désactivé indépendamment (sous-onglet _Notifications_) et une note personnalisée (avec variables dynamiques) peut être ajoutée en bas de chaque embed. L'intervalle des notifications de progression est configurable (défaut 30 s, minimum 10 s). La sélection de champs faite dans l'interface s'applique aux notifications de **test comme à celles envoyées pendant un encodage réel**.

| Type        | Déclencheur                              | Champs par défaut                                    |
| ------------ | ------------------------------------------ | -------------------------------------------------------- |
| `start`     | Lancement de la file                     | Nb fichiers, taille totale, CRF, preset              |
| `file_done` | Fin de chaque fichier                    | Taille avant/après, gain, durée                      |
| `progress`  | Périodiquement (intervalle configurable) | Fichier, position, %, vitesse, temps restant         |
| `summary`   | Fin de session complète                  | Fichiers traités, gain total, durée, espace libéré, détail par fichier |
| `error`     | Échec d'encodage                         | Nom du fichier, message d'erreur (fin du stderr FFmpeg) |

Champs supplémentaires disponibles dans le catalogue : CRF et preset (`file_done`), temps écoulé (`progress`).

### Commandes bot à distance

Le bot écoute uniquement le salon de commandes, ignore les autres bots, et les commandes ne sont pas sensibles à la casse.

| Commande  | Action                                                                              |
| --------- | ------------------------------------------------------------------------------------- |
| `!status` | Progression en cours (barre ASCII, vitesse, restant, écoulé)                        |
| `!queue`  | Liste des fichiers avec leur état (✅ terminé, ⏳ en cours, ⏸ en attente)          |
| `!panel`  | Panneau de contrôle interactif (boutons Status, Queue, Pause, Reprendre, Skip, Annuler) |
| `!skip`   | Ignore le fichier en cours, passe au suivant, et supprime son fichier partiel        |
| `!pause`  | Suspend FFmpeg via NtSuspendProcess                                                 |
| `!resume` | Reprend FFmpeg via NtResumeProcess                                                  |
| `!cancel` | Annule tout l'encodage et supprime le fichier partiel du fichier en cours           |
| `!help`   | Liste des commandes                                                                 |

Les réponses aux boutons du panneau sont éphémères (visibles uniquement par la personne qui clique) et l'interface se met à jour (pause, annulation) grâce aux événements `encode-paused` / `encode-cancelled`.

---

## Presets d'encodage

Quatre presets intégrés (non supprimables, non modifiables) couvrent les cas d'usage courants. Appliquer un preset règle CRF, preset NVENC, règles audio, débit audio, AQ et multipass — pas le mode vidéo ni le conteneur. Vous pouvez en outre créer, renommer et supprimer vos propres **presets d'encodage personnalisés**, stockés comme les presets audio dans le `localStorage` de l'application.

| Preset            | CRF | Preset NVENC | Audio       | Débit audio | AQ (spatiale + temporelle) | Multipass |
| ------------------- | ---- | -------------- | ------------- | ------------- | ----------------------------- | ----------- |
| **Rapide**        | 30  | p3           | Tout copier | 192         | Désactivée                 | Désactivé |
| **Équilibré** (rec.) | 28 | p5         | Intelligent | 192         | Désactivée                 | Désactivé |
| **Haute qualité** | 24  | p7           | Intelligent | 320         | Activée                    | qres      |
| **Archive**       | 20  | p7           | Tout copier | 192         | Activée                    | fullres   |

Toute modification manuelle (« Paramètres avancés ») fait passer en mode « personnalisé ». Le preset actif est mémorisé dans le `localStorage`.

---

## Stockage des données

### Fichiers de configuration — `%APPDATA%\RenCodeX\`

| Fichier               | Contenu                                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `config.json`         | Chemin FFmpeg, thème sombre/clair, layouts, Discord (token, salons, notifications, champs, notes), presets et historique de dossiers |
| `encoding_prefs.json` | CRF, preset NVENC, mode vidéo, règles audio et sous-titres, débit, AQ, multipass, conteneur, options d'extraction, format S/E, ordre et activation des tags, options de casse/format, team, langues par défaut et ordre, **mapping de tags de langue** (`lang_tag_mapping`) |
| `custom_groups.json`  | Groupes de release personnalisés ajoutés par l'utilisateur                                                          |
| `tech_tags.json`      | Tags techniques personnalisés + tags intégrés désactivés                                                            |
| `providers.json`      | Providers de streaming personnalisés + sigles intégrés désactivés                                                   |
| `sources.json`        | Sources vidéo personnalisées, alias et sources intégrées désactivées                                                |

Ces fichiers sont intentionnellement séparés : sauvegarder les paramètres généraux n'écrase jamais les préférences d'encodage, et éditer une liste (groupes, tags…) n'affecte pas les autres.

### Stockage du navigateur intégré (`localStorage`)

| Clé                        | Contenu                                        |
| ---------------------------- | -------------------------------------------------- |
| `theme`, `accentColor`, `bgColor` | Thème et couleurs personnalisées        |
| `rencodeX:activePresetId`  | Preset d'encodage actif                        |
| `rencodeX:audioPresets`    | Presets audio personnalisés                    |
| Presets d'encodage personnalisés | Clé dédiée dans `prefs.store.svelte.ts`  |
| `rencodex.shortcuts.v1`    | Raccourcis clavier personnalisés               |

### Base de données SQLite — `%APPDATA%\RenCodeX\data.db`

Gérée par **SeaORM**, initialisée au premier lancement via `migrations/m20240101_000001_init.sql`. Un éventuel ancien `stats.json` est migré automatiquement puis renommé en `.bak`.

| Table              | Contenu                                                            | Utilisée |
| -------------------- | ---------------------------------------------------------------------- | ---------- |
| `stats`            | Compteurs globaux (fichiers, sessions, Mo encodés, temps total…)   | ✅       |
| `encode_sessions`  | Sessions d'encodage (date, nb fichiers, ratio, Mo économisés, durée) | ✅     |
| `extract_sessions` | Sessions d'extraction (date, nb fichiers, nb pistes)               | ✅       |
| `file_records`     | Records : fichier le plus lourd, meilleur ratio de compression     | ✅       |
| `encoded_files`    | Détail par fichier encodé (prévu)                                  | ❌ jamais lue ni écrite |

Seules les sessions ayant au moins un fichier réussi sont enregistrées ; le front conserve les 200 plus récentes. La réinitialisation des statistiques (Paramètres/Statistiques → « Réinitialiser ») vide `encode_sessions`, `extract_sessions` et `file_records` en plus des compteurs de `stats`, dans une transaction unique.

---

## Import / Export

- **Configuration** — Paramètres → onglet _Transfert_ (`ConfigTransfer.svelte`) :
  - **Exporter** `config.json` + `encoding_prefs.json` dans un seul fichier JSON (`schema_version` 1). Le **token Discord y figure en clair**. Les presets audio/encodage personnalisés et les raccourcis (`localStorage`) n'en font pas partie, pas plus que les listes de groupes/tags techniques/providers/sources (fichiers JSON séparés).
  - **Importer** : le fichier est validé, un aperçu (token masqué) est affiché, puis après confirmation les deux fichiers de configuration sont **remplacés** (pas de fusion) et l'événement `config-saved` recharge le bot Discord si nécessaire.
- **Sessions d'encodage** — Statistiques → onglet _Encodage_ : export CSV (`date,files,ratio_pct,saved_mb,encode_secs`) ou JSON depuis la base SQLite.

---

## Notes techniques

- **NVENC uniquement par défaut** : voir [Encodage vidéo](#codec-et-gpu) pour l'adaptation à `libx265`.
- **Dolby Vision** : `preserve_dv` ajoute `-strict experimental`. Il faut une build FFmpeg qui transmet les side-data DV et une source DV valide (profil 5, 7 ou 8). Le conteneur MKV est recommandé — MP4 ne supporte pas le RPU DV natif.
- **Concurrence d'état** : deux couches — des atomiques lock-free (`CANCEL`, `PAUSE`, `SKIP`, `ENCODING`, métriques de progression, PID FFmpeg) pour la boucle chaude, et un Mutex léger pour les métadonnées stables (fichier courant, chemin de sortie partiel, noms de la file). Le stderr de FFmpeg est conservé dans un tampon circulaire (500 lignes max). Les listes personnalisables (groupes, tags, providers, sources) utilisent chacune leur propre `Mutex` d'écriture pour sérialiser lecture/écriture disque et application mémoire ; le mapping des tags de langue utilise un `RwLock` dédié.
- **TLS** : toutes les connexions réseau (Discord) utilisent **rustls** avec le provider **ring** — aucune dépendance à OpenSSL ou vcpkg.
- **Fenêtre console** : le flag `CREATE_NO_WINDOW` (0x08000000) est appliqué aux appels FFmpeg/ffprobe sur Windows.
- **Credentials** : si les champs Discord sont laissés vides dans l'UI, aucun token n'est écrit dans `config.json` et les variables d'environnement servent de fallback. Un token saisi dans l'UI est, lui, stocké en clair et exporté avec la configuration.
- **Fermeture protégée** : le backend Rust affiche une confirmation si un encodage est actif, puis tue FFmpeg et supprime le fichier partiel (le handler JS de fermeture ne détruit plus la fenêtre pendant un encodage, pour ne pas contourner cette confirmation).
- **Scan de dossiers** : parcours parallèle (`jwalk`) sur un thread dédié, profondeur limitée à 32 niveaux, événements de progression limités à un toutes les 120 ms.
- **Windows uniquement** : les chemins de sortie sont assemblés avec `\`, la crate `windows` est une dépendance non conditionnelle, et `check_ffmpeg` applique `creation_flags` sans garde de plateforme. Le code contient des branches Unix (`SIGSTOP`/`SIGCONT`) mais `libc` n'est pas déclaré dans `Cargo.toml` : elles ne compilent pas.
- **Fenêtre** : 800 × 850 px (minimum 800 × 700). La CSP Tauri est désactivée (`csp: null`).
- **Double moteur de tags de langue** : Rust (`naming/lang_tags.rs`) et TypeScript (`stores/langTags.ts`) implémentent la même logique à partir du même mapping JSON, mais restent deux implémentations distinctes : toute évolution des règles doit être portée des deux côtés puis validée contre `shared/lang_tag_cases.json`.

---