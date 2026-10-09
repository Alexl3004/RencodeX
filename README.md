# RenCodeX — Tauri 2 · Svelte 5 · Rust

Encodeur vidéo desktop **H265/HEVC NVENC** pour Windows, avec nettoyage intelligent de noms de fichiers entièrement personnalisable, notifications Discord riches, bot de contrôle à distance, scan de dossiers récursif, extraction de sous-titres et mises à jour automatiques.

> Version documentée : **1.0.7** (`tauri.conf.json` est la source de vérité de la version).
> Les points marqués ⚠️ renvoient à la section [Limitations connues](#limitations-connues).
> **Depuis cette version :** le token Discord est chiffré au repos (DPAPI) dans `config.json`, et la CSP Tauri est activée — voir [Notes techniques](#notes-techniques).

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

# Tests Rust (nommage, langues, casse, regex : ~150 tests)
cd src-tauri
cargo test

# Build production (génère .msi et .exe NSIS)
npm run tauri build
# Installateur généré dans :
# src-tauri/target/release/bundle/
```

Les tests d'intégration (`src-tauri/tests/`) n'exercent que les modules exposés par `lib.rs` : `models`, `naming` et `utils`. L'encodage, le bot Discord et la base de données ne sont pas couverts.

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

---

## Architecture

```
RenCodeX/
├── .github/workflows/
│   ├── bump-version.yml                    # Bump de version + tag
│   └── release.yml                         # Build & publication (tauri-action)
│
├── src-tauri/                              # Backend Rust
│   ├── src/
│   │   ├── main.rs                         # Point d'entrée Tauri, plugins, supervision du bot Discord (backoff), fermeture protégée
│   │   ├── lib.rs                          # Exporte models, naming, utils pour les tests d'intégration
│   │   ├── models.rs                       # Structs partagées (AppConfig, EncodingPrefs, EncodeJob, Stats…)
│   │   ├── state.rs                        # État global : atomiques cancel/pause/skip, métriques, PID FFmpeg, état du bot
│   │   ├── db.rs                           # SQLite via SeaORM (init, migration DDL, migration stats.json, CRUD, reset complet)
│   │   ├── utils.rs                        # Chemins FFmpeg/config, langues, Title Case, sanitize, resolve_config
│   │   ├── commands/                       # Commandes Tauri exposées au frontend
│   │   │   ├── encoding.rs                 # check_ffmpeg, analyze_file, clean_filename, start/cancel/pause/resume/skip, get_paused, cancel_encoding_and_cleanup (partagée avec le bot Discord)
│   │   │   ├── files.rs                    # get_default_output_dir, scan_folder, list_subtitle_tracks, extract_subtitles (+cancel/reset), generate_thumbnail
│   │   │   ├── settings.rs                 # load/save config & prefs, stats, reset_stats, export/import config, export sessions, catalogue Discord, start/stop/statut du bot
│   │   │   └── discord.rs                  # send_discord_* (notifications de test / envoi manuel), fields_for (résolution des champs configurés, partagée avec media.rs)
│   │   ├── services/
│   │   │   ├── media.rs                    # Analyse ffprobe + construction de la commande FFmpeg + boucle de progression + détection de collision de sortie
│   │   │   ├── notify.rs                   # Embeds Discord (avec miniature)
│   │   │   ├── discord_bot.rs              # Bot Twilight (gateway WebSocket) : commandes, panneau interactif
│   │   │   └── discord_fields.rs           # Catalogue et valeurs par défaut des champs d'embed
│   │   ├── naming/
│   │   │   ├── filename.rs                 # Pipeline de nettoyage / parsing des noms de fichiers
│   │   │   └── regex.rs                    # Regex pré-compilées (once_cell) + normalize_hdr_tags
│   │   ├── entities/                       # Entités SeaORM (stats, encode_sessions, extract_sessions, file_records, encoded_files)
│   │   └── migrations/m20240101_000001_init.sql
│   ├── tests/                              # tests.rs + tests_extended.rs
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
│   │   ├── OutputDirPicker.svelte · ToastNotif.svelte
│   │   ├── ShortcutManager.svelte          # Raccourcis clavier globaux
│   │   ├── Log/LogConsole.svelte           # Console de logs (info / warn / error / success)
│   │   ├── menus/FileContextMenu.svelte    # Menu clic droit par fichier
│   │   ├── modals/                         # FileModal (détail), FileLangModal (pistes), FileRenameModal, ThumbnailModal, ShortcutsModal
│   │   ├── popovers/                       # LangPopover, LangSelector
│   │   ├── encoding/                       # EncodingSettings + PresetsTab, VideoTab, AudioTab, ContainerTab, SubtitlesTab, LanguagesTab
│   │   ├── renaming/                       # RenamingSettings + FormatTab, TagsTab, TeamTab, PreviewTab
│   │   ├── dashboard/                      # Dashboard + EncodageTab, ExtractionTab, HistoryTab, CompressionChart
│   │   └── setting/                        # Settings + InterfaceTab, FfmpegTab, PresetsTab (chemins), DiscordTab, BotTab, NotifRow, EnvTab, ConfigTransfer
│   └── lib/
│       ├── actions/draggable.ts            # Action Svelte pour déplacer les fenêtres/modales
│       ├── stores/
│       │   ├── encoder.svelte.ts           # Façade : réunit les stores, dossier de sortie, navigation, reset
│       │   ├── encoding.store.svelte.ts    # Construction des jobs, événements Tauri (progression, avertissements, fichiers partiels, collisions de sortie), pause/annulation, extraction de sous-titres
│       │   ├── files.store.svelte.ts       # Fichiers, analyse ffprobe (concurrente), sélections, overrides de langue, sous-titres externes
│       │   ├── prefs.store.svelte.ts       # Préférences d'encodage/nommage, presets intégrés, presets audio personnalisés
│       │   ├── naming.ts                   # Constantes et construction du nom de sortie côté front
│       │   ├── stats.svelte.ts             # Statistiques et sessions (lecture/écriture/réinitialisation SQLite via Tauri)
│       │   ├── theme.svelte.ts             # Thème sombre/clair, palettes, couleurs personnalisées
│       │   ├── toasts.svelte.ts · updater.svelte.ts · types.ts
│       └── utils.ts                        # Formatage durée / taille
│
├── static/favicon.ico
└── svelte.config.js · vite.config.ts · tsconfig.json · package.json
```

**Stack :** Tauri 2 (plugins shell, dialog, fs, notification, opener, updater, process), SvelteKit + Svelte 5, Tailwind CSS 4, Skeleton UI, layerchart, lucide, ldrs ; côté Rust : tokio, SeaORM/SQLite, jwalk, reqwest (rustls), Twilight (Discord), crate `windows`.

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
| 4 presets d'encodage intégrés (Rapide / Équilibré / Haute qualité / Archive)                  | ✅     |
| Presets d'encodage **personnalisés** (vidéo)                                                  | ❌ non implémenté (seuls les presets audio sont personnalisables) |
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
| Ordre des 14 tags du nom de sortie personnalisable, tags désactivables                        | ✅     |
| Casse, séparateur, format S/E, année, source WEB, provider configurables                      | ✅     |
| Tag `team` insérable à n'importe quelle position                                              | ✅     |
| Renommage assisté par fichier avec aperçu en temps réel                                       | ✅     |
| Extraction de sous-titres (SRT / ASS), annulable                                              | ✅     |
| Menu contextuel par fichier (infos, aperçu, renommer, langues, sous-titres externes)          | ✅     |
| Raccourcis clavier globaux + modale d'aide (`Ctrl+:`)                                         | ✅     |
| Console de logs avec compteur d'erreurs/avertissements (500 lignes max)                       | ✅     |
| Thème sombre / clair, 12 palettes, couleurs d'accent et de fond personnalisées                | ✅     |
| Layout de navigation configurable (vertical / horizontal, global et interne)                  | ✅     |
| Préférences d'encodage et config générale persistantes (JSON)                                 | ✅     |
| Export / Import de configuration (JSON)                                                       | ✅     |
| Export des sessions d'encodage (JSON / CSV)                                                   | ✅     |
| Base SQLite (SeaORM) : statistiques cumulées, sessions, records, réinitialisation complète    | ✅     |
| Dashboard de statistiques (encodage + extraction) et historique des **sessions**              | ✅     |
| Historique détaillé **par fichier** (taille, durée, temps d'encodage, CRF, preset, mode vidéo) | ✅ table `encoded_files`, alimentée à chaque fichier terminé |
| Estimation de taille avant lot à **réglages identiques** (repli sur les sessions)              | ✅ ≥ 3 fichiers encodés avec le même CRF + preset + mode vidéo |
| Estimation de la **durée totale** du lot avant lancement (« environ 3 h 20 », scénario prudent) | ✅ vitesse observée sur ≥ 3 fichiers (mêmes réglages, sinon réglages variés) ; mode copie non compté |
| Aperçu **durée + taille de sortie** dans le panneau « Prêt » (mis à jour quand les fichiers ou réglages changent, infobulle avec le pire cas) | ✅ commande `estimate_batch` |
| Notifications Discord riches (embeds colorés + miniature), notes personnalisées               | ✅     |
| Champs Discord activables/désactivables par type de notification                              | ✅ pris en compte pour toutes les notifications (test **et** encodage réel) |
| Bot Discord avec commandes à distance (Twilight gateway)                                      | ✅     |
| Panneau de contrôle interactif Discord (boutons inline, réponses éphémères)                   | ✅     |
| Rate limiting du bot (2 commandes / 10 s par utilisateur)                                     | ✅     |
| Reconnexion automatique du bot (backoff exponentiel, max 5 min)                               | ✅     |
| Mise à jour automatique + pipeline de release GitHub Actions                                  | ⚠️ endpoint updater configuré, clé de signature à renseigner |

---

## Raccourcis clavier

Les raccourcis sont ignorés lorsqu'un champ de saisie a le focus. La liste complète s'affiche avec **`Ctrl+:`** (ou le bouton clavier de la barre du haut).

| Groupe     | Raccourci               | Action                                              |
| ---------- | ----------------------- | --------------------------------------------------- |
| Fichiers   | `Ctrl+O`                | Ajouter des fichiers                                |
|            | `Ctrl+Maj+O`            | Scanner un dossier                                  |
|            | `Suppr` / `Retour`      | Supprimer les fichiers sélectionnés (onglet Accueil) |
|            | `F2`                    | Renommer le fichier focalisé (configurable)         |
|            | `Ctrl+A` / `Ctrl+Maj+A` | Tout sélectionner / tout désélectionner (Accueil)   |
| Encodage   | `Ctrl+Entrée`           | Lancer l'encodage                                   |
|            | `Espace`                | Pause / Reprise (pendant un encodage)               |
| Navigation | `Ctrl+1` … `Ctrl+6`     | Changer d'onglet (configurable, compatible AZERTY)  |
|            | `Ctrl+,`                | Paramètres                                          |
|            | `Ctrl+L`                | Logs                                                |
| Liste      | `↑` / `↓`, `Maj+↑/↓`    | Déplacer le curseur / étendre la sélection          |
|            | `I` / `A` / `R` / `M`   | Infos / Aperçu / Renommer / Menu contextuel         |

---

## Personnalisation du nom de sortie

Les panneaux **Nommage** (onglets Format, Tags, Team, Aperçu) permettent d'adapter entièrement le nom généré pour chaque fichier, sans toucher au code. Le nom est calculé côté Rust (`clean_filename`) pour l'analyse, puis assemblé côté front (`naming.ts`) selon vos réglages.

### Tags disponibles

| Id           | Description                                                        | Exemple                     |
| ------------ | ------------------------------------------------------------------ | ---------------------------- |
| `title`      | Titre nettoyé                                                      | `Jujutsu Kaisen`            |
| `year`       | Année (films)                                                      | `(2021)`                    |
| `se`         | Saison/Épisode                                                     | `S03E01`                    |
| `edition`    | Édition spéciale                                                   | `Director's Cut`, `IMAX`…   |
| `audio`      | Tag audio/langue calculé depuis les pistes sélectionnées           | `VOSTFR`, `VF`, `MULTI`…    |
| `resolution` | Résolution vidéo                                                   | `1080P`                     |
| `provider`   | Plateforme de streaming détectée dans le nom source                | `AMZN`, `NF`…               |
| `source`     | Source vidéo                                                       | `BluRay`, `WEB-DL`…         |
| `hdr`        | Format HDR                                                         | `HDR10`, `DV HDR10`, `HLG`  |
| `codec`      | Codec vidéo (codec de sortie ; codec source en mode copie)         | `H265`                      |
| `bitdepth`   | Profondeur de couleur (valeur fixe, voir Limitations)              | `10bit`                     |
| `audioCodec` | Codec(s) audio de sortie                                           | `AAC`, `AAC-AC3`…           |
| `team`       | Tag libre, ignoré si vide                                          | `MaTeam`                    |
| `japver`     | Ajoute `(Japanese ver.)` si l'option est activée                   | `(Japanese ver.)`           |

Ordre par défaut : `title · year · se · edition · audio · resolution · provider · source · hdr · codec · bitdepth · audioCodec · team · japver`.

### Réordonner / désactiver

Chaque tag dispose de boutons ↑ / ↓ et peut être désactivé individuellement. Le tag `team` est ignoré tant qu'aucun texte n'est saisi.

**Exemple** avec l'ordre par défaut et la team `MaTeam` :

```
Jujutsu Kaisen S03E01 VOSTFR 1080P BluRay H265 10bit AAC MaTeam
```

### Options de format

| Option               | Valeurs                                                                        | Défaut          |
| -------------------- | ------------------------------------------------------------------------------ | --------------- |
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

Calculé à partir des pistes audio et sous-titres **sélectionnées** :

| Situation                                       | Tag                                            |
| ------------------------------------------------ | ----------------------------------------------- |
| Plusieurs pistes audio                          | `MULTI`                                        |
| Une piste audio + plusieurs sous-titres         | `MULTI-Sub`                                    |
| Audio français                                  | `VF`                                           |
| Audio anglais                                   | `VO`                                           |
| Audio japonais + sous-titres FR / EN / autre    | `VOSTFR` / `VOSTA` / `VOSTFR`                  |
| Audio coréen / chinois                          | `VOSTKR` / `VOSTCH` (avec sous-titres FR), sinon `VO-KR` / `VO-ZH` |
| Allemand, espagnol, italien, portugais, russe   | `GER`, `SPA`, `ITA`, `POR`, `RUS`              |
| Uniquement des pistes `und`                     | aucun tag                                      |

### Nettoyage du nom source

Le pipeline détecte (avant tout remplacement) année, résolution, source, HDR, édition et provider, puis nettoie le titre : points/tirets bas, crochets, groupes de release connus (fansub anime et P2P généralistes), sigles techniques, saison/épisode (`S01E01`, `1x01`, `Saison 1 Episode 2`, `S3 - 01`, `OVA/OAD/ONA`, numéro final…). Les sources reconnues sont WEB-DL, WEBRip, BluRay, BDRip, BRRip, HDTV, DVDRip, HDRip et WEB. Les tags HDR sont normalisés (`DV` toujours en premier : `DV HDR10`, `DV HDR10+`…). Les noms réservés Windows et les caractères interdits sont neutralisés, et les noms sont tronqués à 200 caractères.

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

Détails de la commande FFmpeg générée : seul le premier flux vidéo est conservé (`-map 0:v:0`), les métadonnées et **chapitres** sont copiés (`-map_metadata 0 -map_chapters 0`), la progression est lue via `-progress pipe:1`, et le fichier de sortie est écrit avec `-y`. Avant tout lancement de FFmpeg, une collision de nom de sortie est désormais détectée — fichier de sortie déjà existant sur le disque, ou deux fichiers de la même file produisant le même nom de sortie — auquel cas le job concerné est rejeté (statut « erreur », événement `output-collision`) plutôt que d'écraser silencieusement une donnée existante.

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

Trois **presets audio** intégrés — _Tout copier_, _Intelligent_, _Tout réencoder_ (AAC) — sont disponibles, et vous pouvez enregistrer, renommer et supprimer vos propres presets audio. Ceux-ci sont stockés dans `encoding_prefs.json` (migrés automatiquement depuis l'ancien `localStorage` au premier lancement) et **inclus** dans l'export de configuration.

**Sélection des pistes :** seules les pistes dont la langue (après override éventuel) est sélectionnée sont conservées, globalement ou par fichier. Si aucune piste ne correspond, **toutes** les pistes audio sont incluses en fallback ; un avertissement (`encode-warning`) est désormais remonté dans les logs et via une notification lors de l'encodage lui-même, en plus de l'écriture dans les logs Rust au moment de l'analyse. Les pistes copiées conservent uniquement la métadonnée de langue.

---

### Piste audio par défaut

Réglage : **Encodage → Par défaut → Audio** (désactivé par défaut).
Quand il est activé, une seule piste audio de sortie est marquée « par défaut » (`-disposition:a:N +default`,
`-default` sur les autres) — les lecteurs la jouent sans sélection manuelle.

Le choix est piloté par une **liste de règles ordonnées**, sur le même principe que _Nommage → Langues_ :
pour chaque règle activée, dans l'ordre, (1) ses **conditions** doivent correspondre au fichier, (2) la **piste
qu'elle vise** doit exister en sortie. La première règle qui remplit les deux gagne ; si la piste visée est
absente, on passe simplement à la suivante.

| Condition (toutes facultatives, cumulées)  | Exemple                                  |
| ------------------------------------------ | ---------------------------------------- |
| Type de contenu                            | Animé · Série · Film                     |
| Nombre d'audios                            | Un seul · Plusieurs                      |
| Audio contenant                            | `jpn, kor` (au moins une présente)       |
| Sous-titres contenant                      | `fre` (au moins un présent)              |
| Nombre de sous-titres                      | Aucun · Un seul · Plusieurs              |

La **piste visée** est une langue, avec une **région** facultative (`FR`, `CA`…) pour départager VFF et VFQ.
Les règles se réordonnent par glisser-déposer (ou Monter / Descendre), s'activent/désactivent individuellement,
et un **aperçu en direct** (type, pistes audio, sous-titres) indique la piste retenue et la règle responsable.

Règles d'usine (équivalentes à l'ancien comportement) : Animé → Japonais · Série → Anglais · Film → Anglais,
puis Français › Anglais › Japonais pour tout le reste.

**Si aucune règle ne désigne de piste** : _Première piste_ (hors commentaire / audiodescription — défaut) ou
_Inchangé_ (les marques « par défaut » de la source sont conservées). Un commentaire ou une audiodescription
n'est choisi que s'il n'existe pas de piste normale dans la même langue.

Exemples de règles :

- _Sous-titres FR présents → piste japonaise_ puis _tout le reste → français_ (VO si ST FR, sinon VF) ;
- _Plusieurs audios + audio contenant `eng` → anglais_ ;
- _Film → français (région CA)_ avant une règle _français_ générale pour préférer le VFQ.

Les anciennes configurations (langue préférée par type + ordre de repli) sont **migrées automatiquement** en
règles équivalentes.

Le type est détecté côté front (`detectAudioContentKind`) : piste japonaise en 1ʳᵉ position, ou sans
piste anglaise → animé ; saison/épisode dans le nom → série ; sinon film. La logique est dans
`src-tauri/src/services/default_audio.rs` (miroir TS : `src/lib/stores/defaultAudio.ts`).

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

Un clic sur la miniature d'un fichier (ou la touche `A`) ouvre la **ThumbnailModal** qui permet de :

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

> **Sécurité :** le token est chiffré au repos avec **DPAPI Windows** (`CryptProtectData`, lié à l'utilisateur + à la machine — voir [Notes techniques](#notes-techniques)) avant d'être écrit dans `config.json`, et n'est **jamais** inclus dans un export de configuration (voir [Import / Export](#import--export)). Le bot ne vérifie **aucune autorisation** : toute personne pouvant écrire dans le salon de commandes peut piloter l'encodage. Restreignez donc l'accès à ce salon. Un **rate limiting** par utilisateur est actif : 2 commandes maximum sur une fenêtre glissante de 10 secondes.

### Notifications disponibles

Chaque type peut être activé/désactivé indépendamment (sous-onglet _Notifications_) et une note personnalisée (avec variables dynamiques) peut être ajoutée en bas de chaque embed. L'intervalle des notifications de progression est configurable (défaut 30 s, minimum 10 s). La sélection de champs faite dans l'interface s'applique désormais aux notifications de **test comme à celles envoyées pendant un encodage réel**.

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

Quatre presets intégrés (non supprimables, non modifiables) couvrent les cas d'usage courants. Appliquer un preset règle CRF, preset NVENC, règles audio, débit audio, AQ et multipass — pas le mode vidéo ni le conteneur.

| Preset            | CRF | Preset NVENC | Audio       | Débit audio | AQ (spatiale + temporelle) | Multipass |
| ------------------- | ---- | -------------- | ------------- | ------------- | ----------------------------- | ----------- |
| **Rapide**        | 30  | p3           | Tout copier | 192         | Désactivée                 | Désactivé |
| **Équilibré** (rec.) | 28 | p5         | Intelligent | 192         | Désactivée                 | Désactivé |
| **Haute qualité** | 24  | p7           | Intelligent | 320         | Activée                    | qres      |
| **Archive**       | 20  | p7           | Tout copier | 192         | Activée                    | fullres   |

Toute modification manuelle (« Paramètres avancés ») fait passer en mode « personnalisé ». Le preset actif est mémorisé dans le `localStorage`. Il n'existe pas de presets vidéo personnalisés ; seuls les presets **audio** peuvent être créés.

---

## Stockage des données

### Fichiers de configuration — `%APPDATA%\RenCodeX\`

| Fichier               | Contenu                                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `config.json`         | Chemin FFmpeg, thème sombre/clair, layouts, Discord (token **chiffré DPAPI**, salons, notifications, champs, notes), presets et historique de dossiers |
| `encoding_prefs.json` | CRF, preset NVENC, mode vidéo, règles audio et sous-titres, débit, AQ, multipass, conteneur, options d'extraction, format S/E, ordre et activation des tags, options de casse/format, team, langues par défaut et ordre |

Les deux fichiers sont intentionnellement séparés : sauvegarder les paramètres généraux n'écrase jamais les préférences d'encodage.

### Stockage du navigateur intégré (`localStorage`)

| Clé                        | Contenu                                        |
| ---------------------------- | -------------------------------------------------- |
| `theme`, `accentColor`, `bgColor` | Thème et couleurs personnalisées        |
| `rencodeX:activePresetId`  | Preset d'encodage actif                        |
| `rencodeX:audioPresets`    | Presets audio personnalisés                    |

### Base de données SQLite — `%APPDATA%\RenCodeX\data.db`

Gérée par **SeaORM**, initialisée au premier lancement via `migrations/m20240101_000001_init.sql`. Un éventuel ancien `stats.json` est migré automatiquement puis renommé en `.bak`.

| Table              | Contenu                                                            | Utilisée |
| -------------------- | ---------------------------------------------------------------------- | ---------- |
| `stats`            | Compteurs globaux (fichiers, sessions, Mo encodés, temps total…)   | ✅       |
| `encode_sessions`  | Sessions d'encodage (date, nb fichiers, ratio, Mo économisés, durée) | ✅     |
| `extract_sessions` | Sessions d'extraction (date, nb fichiers, nb pistes)               | ✅       |
| `file_records`     | Records : fichier le plus lourd, meilleur ratio de compression     | ✅       |
| `encoded_files`    | Détail par fichier encodé + CRF, preset, mode vidéo                | ✅ écrite à chaque fichier réussi, lue par la pré-vérification d'espace disque |

Seules les sessions ayant au moins un fichier réussi sont enregistrées ; le front conserve les 200 plus récentes. La réinitialisation des statistiques (Paramètres/Statistiques → « Réinitialiser ») vide désormais réellement `encoded_files`, `encode_sessions`, `extract_sessions` et `file_records` en plus des compteurs de `stats`, dans une transaction unique.

---

## Import / Export

- **Configuration** — Paramètres → onglet _Transfert_ (`ConfigTransfer.svelte`) :
  - **Exporter** : un seul fichier JSON (`schema_version` 2) contenant `config.json`, `encoding_prefs.json` (dont les **presets audio**), les listes de nommage (sources, providers, tags techniques, groupes) et un bloc `ui` avec les données de la webview : presets d'encodage (personnalisés, intégrés modifiés/masqués, preset par défaut), raccourcis personnalisés, thème et apparence. **Le token Discord n'est jamais exporté.**
  - **Importer** : le fichier est validé (les schémas 1 et 2 sont lus ; un schéma plus récent est refusé), puis un aperçu liste chaque section avec un résumé (« 12 presets (2 conflits de nom) », « 3 raccourcis modifiés »…) et une **case à cocher par section**. Les sections absentes d'un ancien export sont grisées et laissent les réglages actuels intacts. Les **chemins locaux** (FFmpeg, dossiers de sortie) sont décochés par défaut. Le token Discord de la machine est toujours conservé, même si un ancien export en contient un en clair.
  - **Conflits de noms de presets** (audio et encodage) : _Conserver les deux_ (le doublon importé est renommé « Nom (2) »), _Écraser_, ou _Tout remplacer_. Les listes de nommage (sources, providers, tags, groupes) sont **fusionnées**, jamais effacées.
- **Sessions d'encodage** — Statistiques → onglet _Encodage_ : export CSV (`date,files,ratio_pct,saved_mb,encode_secs`) ou JSON depuis la base SQLite.

---

## Notes techniques

- **NVENC uniquement par défaut** : voir [Encodage vidéo](#codec-et-gpu) pour l'adaptation à `libx265`.
- **Dolby Vision** : `preserve_dv` ajoute `-strict experimental`. Il faut une build FFmpeg qui transmet les side-data DV et une source DV valide (profil 5, 7 ou 8). Le conteneur MKV est recommandé — MP4 ne supporte pas le RPU DV natif.
- **Concurrence d'état** : deux couches — des atomiques lock-free (`CANCEL`, `PAUSE`, `SKIP`, `ENCODING`, métriques de progression, PID FFmpeg) pour la boucle chaude, et un Mutex léger pour les métadonnées stables (fichier courant, chemin de sortie partiel, noms de la file). Le stderr de FFmpeg est conservé dans un tampon circulaire (500 lignes max).
- **TLS** : toutes les connexions réseau (Discord) utilisent **rustls** avec le provider **ring** — aucune dépendance à OpenSSL ou vcpkg.
- **Fenêtre console** : le flag `CREATE_NO_WINDOW` (0x08000000) est appliqué aux appels FFmpeg/ffprobe sur Windows.
- **Credentials** : si les champs Discord sont laissés vides dans l'UI, aucun token n'est écrit dans `config.json` et les variables d'environnement servent de fallback. Un token saisi dans l'UI est chiffré avec **DPAPI** (`CryptProtectData`/`CryptUnprotectData`, module `crypto.rs`) avant d'être écrit sur disque — la clé est dérivée du compte Windows courant, donc le fichier n'est déchiffrable que sur la même machine, par le même utilisateur. Un ancien `config.json` avec un token en clair (versions antérieures à ce correctif) est lu normalement puis migré automatiquement (chiffré) à la prochaine sauvegarde. Le token n'est en revanche **pas** chiffré dans un export de configuration (voir [Import / Export](#import--export)), ni dans le process (il n'est plus recopié dans une variable d'environnement au démarrage, contrairement aux versions antérieures).
- **Fermeture protégée** : le backend Rust affiche une confirmation si un encodage est actif, puis tue FFmpeg et supprime le fichier partiel (le handler JS de fermeture ne détruit plus la fenêtre pendant un encodage, pour ne pas contourner cette confirmation).
- **Scan de dossiers** : parcours parallèle (`jwalk`) sur un thread dédié, profondeur limitée à 32 niveaux, événements de progression limités à un toutes les 120 ms.
- **Windows uniquement** : les chemins de sortie sont assemblés avec `\`, la crate `windows` est une dépendance non conditionnelle (elle fournit aussi désormais le chiffrement DPAPI du token Discord), et `check_ffmpeg` applique `creation_flags` sans garde de plateforme. Le code contient des branches Unix (`SIGSTOP`/`SIGCONT`) mais `libc` n'est pas déclaré dans `Cargo.toml` : elles ne compilent pas.
- **Fenêtre** : 800 × 850 px (minimum 800 × 700). La CSP Tauri est activée avec une politique stricte (`default-src 'self'; script-src 'self'; connect-src` limité à l'API Discord et à `github.com`/`api.github.com` pour l'updater ; `style-src` autorise `'unsafe-inline'`, requis par Svelte).

---