# RenCodeX — Tauri 2 · Svelte 5 · Rust

Encodeur vidéo desktop **H265/HEVC NVENC** pour Windows, avec nettoyage intelligent de noms de fichiers entièrement personnalisable, notifications Discord riches, bot de contrôle à distance et scan de dossiers récursif.

---

## Table des matières

- [Prérequis](#prérequis)
- [Installation](#installation)
- [Développement & build](#développement--build)
- [Architecture](#architecture)
- [Fonctionnalités](#fonctionnalités)
- [Personnalisation du nom de sortie](#personnalisation-du-nom-de-sortie)
- [Encodage vidéo](#encodage-vidéo)
- [Règles audio](#règles-audio)
- [Extraction de sous-titres](#extraction-de-sous-titres)
- [Miniatures vidéo](#miniatures-vidéo)
- [Configuration Discord](#configuration-discord)
- [Presets d'encodage](#presets-dencodage)
- [Stockage des données](#stockage-des-données)
- [Import / Export de configuration](#import--export-de-configuration)
- [Notes techniques](#notes-techniques)

---

## Prérequis

| Outil                                   | Version minimale   |
| --------------------------------------- | ------------------ |
| [Rust + Cargo](https://rustup.rs/)      | 1.77+ (stable)     |
| [Node.js](https://nodejs.org/)          | 18+                |
| [FFmpeg + ffprobe](https://ffmpeg.org/) | 6.x (avec NVENC)   |
| GPU NVIDIA                              | Kepler+ (GTX 600+) |
| Windows                                 | 10/11 (x64)        |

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

Par défaut, RenCodeX cherche FFmpeg à :

```
C:\Outil\ffmpeg\bin\ffmpeg.exe
```

Pour utiliser un chemin différent, deux options :

**Option A — Variable d'environnement (prioritaire) :**

```powershell
$env:RENCODEX_FFMPEG_PATH = "C:\chemin\vers\ffmpeg.exe"
```

**Option B — Via l'interface :** modifier le chemin dans Paramètres → onglet _FFmpeg_. La valeur est sauvegardée dans `%APPDATA%\RenCodeX\config.json`.

> **Priorités :** pour le chemin FFmpeg, la variable d'environnement est prioritaire sur la config UI. Pour les identifiants Discord, c'est l'inverse : la config UI est prioritaire, et les variables d'environnement ne servent que de fallback si les champs sont vides.

---

## Développement & build

```powershell
# Lancer en mode développement (hot-reload)
npm run tauri dev

# Build production (génère .msi et .exe NSIS)
npm run tauri build
# Installateur généré dans :
# src-tauri/target/release/bundle/
```

---

## Architecture

```
RenCodeX/
├── src-tauri/                              # Backend Rust
│   ├── src/
│   │   ├── main.rs                         # Point d'entrée Tauri + supervision bot Discord (backoff exponentiel)
│   │   ├── lib.rs                          # Exports publics pour les tests d'intégration
│   │   ├── models.rs                       # Structs partagées (AppConfig, EncodingPrefs, EncodeJob…)
│   │   ├── state.rs                        # État global atomique : flags cancel/pause/skip, métriques de progression
│   │   ├── db.rs                           # Couche SQLite via SeaORM (init, migrations, CRUD)
│   │   ├── utils.rs                        # Utilitaires : chemins FFmpeg, langues, title case, resolve_config
│   │   ├── commands/                       # Commandes Tauri exposées au frontend
│   │   │   ├── encoding.rs                 # check_ffmpeg, analyze_file, clean_filename, start/cancel/pause/resume/skip
│   │   │   ├── files.rs                    # get_default_output_dir, list_subtitle_tracks, extract_subtitles, scan_folder, generate_thumbnail
│   │   │   ├── settings.rs                 # load/save config & prefs, stats, export/import config, champs Discord, statut bot
│   │   │   └── discord.rs                  # send_discord_* (start, file_done, error, progress, stats)
│   │   ├── services/
│   │   │   ├── media.rs                    # Analyse ffprobe + encodage FFmpeg async + progression temps réel
│   │   │   ├── notify.rs                   # Notifications Discord (embeds colorés avec miniature)
│   │   │   ├── discord_bot.rs              # Bot Twilight (gateway WebSocket) — commandes et panneau interactif
│   │   │   └── discord_fields.rs           # Catalogue et valeurs par défaut des champs d'embed Discord
│   │   ├── naming/
│   │   │   ├── filename.rs                 # Pipeline de nettoyage et parsing des noms de fichiers vidéo
│   │   │   └── regex.rs                    # Regex pré-compilées (once_cell) + normalize_hdr_tags
│   │   ├── entities/                       # Entités SeaORM (stats, encode_sessions, extract_sessions, file_records, encoded_files)
│   │   └── migrations/
│   │       └── m20240101_000001_init.sql   # DDL SQLite initial
│   ├── tests/
│   │   ├── tests.rs                        # Tests unitaires (noms de fichiers, langues, title case)
│   │   └── tests_extended.rs               # Tests étendus (regex, cas limites)
│   ├── capabilities/
│   │   └── default.json                    # Permissions Tauri (fs, dialog, shell, notification)
│   ├── Cargo.toml
│   └── tauri.conf.json
│
├── src/                                    # Frontend Svelte 5 (runes)
│   ├── routes/
│   │   ├── +layout.svelte
│   │   ├── +layout.ts                      # SSR désactivé (adapter-static)
│   │   └── +page.svelte                    # Shell principal + navigation (vertical/horizontal)
│   ├── ui/                                 # Composants UI
│   │   ├── TopBar.svelte                   # Barre du haut : logo, statut encodeur, navigation
│   │   ├── ControlBar.svelte               # Boutons Encoder / Pause / Reprendre / Annuler / Skip
│   │   ├── FileTable.svelte                # Table des fichiers en file + drag & drop natif Tauri
│   │   ├── ProgressPanel.svelte            # Barre de progression + vitesse moyennée + ETA fichier & total
│   │   ├── OutputDirPicker.svelte          # Sélecteur de dossier de sortie
│   │   ├── ToastNotif.svelte               # Notifications toast
│   │   ├── modals/
│   │   │   ├── FileLangModal.svelte        # Sélection des pistes audio/sous-titres par fichier
│   │   │   ├── FileModal.svelte            # Détail d'un fichier (streams, métadonnées HDR)
│   │   │   ├── FileRenameModal.svelte      # Renommage assisté avec aperçu du nom généré
│   │   │   └── ThumbnailModal.svelte       # Visionneuse de miniature vidéo avec sélecteur de timestamp
│   │   ├── popovers/
│   │   │   ├── LangPopover.svelte          # Popover de langue inline dans la table
│   │   │   └── LangSelector.svelte         # Sélecteur de langues global
│   │   ├── encoding/
│   │   │   ├── EncodingSettings.svelte     # Panneau principal (onglets vidéo / audio / sous-titres / conteneur / presets)
│   │   │   ├── VideoTab.svelte             # CRF, preset NVENC, AQ, multipass, mode vidéo, HDR/DV
│   │   │   ├── AudioTab.svelte             # Règles audio par codec source (copie / réencodage)
│   │   │   ├── SubtitlesTab.svelte         # Sélection, comportement et intégration des sous-titres externes
│   │   │   ├── ContainerTab.svelte         # Choix du conteneur (MKV / MP4)
│   │   │   ├── LanguagesTab.svelte         # Ordre des langues détectées
│   │   │   └── PresetsTab.svelte           # Presets d'encodage intégrés & personnalisés
│   │   ├── renaming/
│   │   │   ├── RenamingSettings.svelte     # Panneau de renommage (onglets format / tags / team / aperçu)
│   │   │   ├── FormatTab.svelte            # Format S/E, casse, séparateur, format provider
│   │   │   ├── TagsTab.svelte              # Ordre et activation des tags du nom de sortie
│   │   │   ├── TeamTab.svelte              # Tag team libre
│   │   │   └── PreviewTab.svelte           # Aperçu en temps réel du nom généré
│   │   ├── dashboard/
│   │   │   ├── Dashboard.svelte            # Shell du tableau de bord (onglets)
│   │   │   ├── EncodageTab.svelte          # Statistiques cumulées d'encodage
│   │   │   ├── ExtractionTab.svelte        # Statistiques d'extraction de sous-titres
│   │   │   └── HistoryTab.svelte           # Historique des sessions avec détail par fichier
│   │   └── setting/
│   │       ├── Settings.svelte             # Shell des paramètres (onglets)
│   │       ├── FfmpegTab.svelte            # Chemin FFmpeg + vérification
│   │       ├── DiscordTab.svelte           # Token bot, salons, activation des notifications
│   │       ├── BotTab.svelte               # Configuration avancée du bot et des embeds Discord
│   │       ├── NotifRow.svelte             # Ligne de configuration d'un type de notification
│   │       ├── InterfaceTab.svelte         # Thème, layout, palette de couleurs
│   │       ├── EnvTab.svelte               # Variables d'environnement détectées
│   │       ├── PresetsTab.svelte           # Gestion des presets de dossiers de sortie
│   │       └── ConfigTransfer.svelte       # Export / Import de configuration (JSON)
│   └── lib/
│       ├── stores/
│       │   ├── encoder.svelte.ts           # Store principal : fichiers en file, état encodage, navigation
│       │   ├── encoding.store.svelte.ts    # Logique d'encodage (résolution des règles audio, envoi des jobs)
│       │   ├── files.store.svelte.ts       # Gestion des fichiers (ajout, suppression, analyse ffprobe)
│       │   ├── prefs.store.svelte.ts       # Préférences d'encodage + presets intégrés & personnalisés
│       │   ├── naming.ts                   # Constantes de renommage (formats, séparateurs, ordre des tags)
│       │   ├── stats.svelte.ts             # Statistiques cumulées et sessions (lecture/écriture SQLite)
│       │   ├── theme.svelte.ts             # Thème dark/light + palettes de couleurs
│       │   ├── toasts.svelte.ts            # File de notifications toast
│       │   └── types.ts                    # Types partagés (StreamInfo, EncodeJob, AudioCodecRules…)
│       └── utils.ts                        # Formatage durée / taille
└── app.css                                 # Variables CSS globales (thème, radius, fonts)
```

---

## Fonctionnalités

| Fonctionnalité                                                              | Statut |
| --------------------------------------------------------------------------- | ------ |
| Drag & drop fichiers (natif Tauri)                                          | ✅     |
| Ajout de fichiers par sélection multiple                                    | ✅     |
| Scan de dossier récursif (profondeur max 32)                                | ✅     |
| Presets de dossiers de sortie                                               | ✅     |
| Analyse ffprobe async (streams, langues, durée, FPS, HDR)                   | ✅     |
| Détection et sélection des pistes audio & sous-titres                       | ✅     |
| Override de langue par piste (par fichier)                                  | ✅     |
| Encodage H265 NVENC (CRF configurable, main10, p010le)                      | ✅     |
| Mode vidéo copie (passe-through sans réencodage)                            | ✅     |
| Préservation des métadonnées HDR (color_primaries, color_transfer)          | ✅     |
| Support Dolby Vision (preserve_dv — MKV recommandé)                         | ✅     |
| AQ spatiale / temporelle + force de l'AQ configurable                       | ✅     |
| Multipass NVENC (disabled / qres / fullres)                                 | ✅     |
| Conteneur MKV ou MP4                                                        | ✅     |
| Intégration de sous-titres externes (.srt / .ass) dans le fichier de sortie | ✅     |
| Règles audio par codec source (copie / réencodage par codec)                | ✅     |
| Modes audio prédéfinis : Tout copier / Intelligent / Tout réencoder         | ✅     |
| Presets d'encodage intégrés (Rapide / Équilibré / Qualité / Archive)        | ✅     |
| Presets d'encodage personnalisés (sauvegarde / chargement)                  | ✅     |
| Progression temps réel (vitesse moyennée, ETA fichier + total)              | ✅     |
| Annulation propre (suppression du fichier partiel)                          | ✅     |
| Pause / Reprise (suspension OS native via NtSuspendProcess/NtResumeProcess) | ✅     |
| Skip du fichier en cours                                                    | ✅     |
| Protection à la fermeture si encodage actif                                 | ✅     |
| Génération de miniature vidéo avec sélecteur de timestamp                   | ✅     |
| Nettoyage intelligent de noms de fichiers (regex pré-compilées)             | ✅     |
| Ordre des tags du nom de sortie 100 % personnalisable                       | ✅     |
| Tags désactivables individuellement                                         | ✅     |
| Casse configurable (titre, résolution, codec, source, provider)             | ✅     |
| Tag `team` insérable à n'importe quelle position                            | ✅     |
| Séparateur de tags configurable                                             | ✅     |
| Renommage assisté par fichier avec aperçu en temps réel                     | ✅     |
| Extraction de sous-titres (SRT / ASS)                                       | ✅     |
| Thème dark / light + palettes de couleurs                                   | ✅     |
| Layout de navigation configurable (vertical / horizontal)                   | ✅     |
| Préférences d'encodage persistantes (JSON)                                  | ✅     |
| Config générale persistante (JSON)                                          | ✅     |
| Export / Import de configuration (JSON)                                     | ✅     |
| Export des sessions d'encodage (JSON / CSV)                                 | ✅     |
| Base de données SQLite (SeaORM) pour l'historique                           | ✅     |
| Dashboard de statistiques cumulées (encodage + extraction)                  | ✅     |
| Historique détaillé des sessions et des fichiers encodés                    | ✅     |
| Notifications Discord riches (embeds colorés + miniature)                   | ✅     |
| Champs Discord activables/désactivables par type de notification            | ✅     |
| Notes personnalisées avec variables dynamiques dans les embeds Discord      | ✅     |
| Bot Discord avec commandes à distance (Twilight gateway)                    | ✅     |
| Panneau de contrôle interactif Discord (boutons inline)                     | ✅     |
| Rate limiting du bot (2 commandes / 10 s par utilisateur)                   | ✅     |
| Reconnexion automatique du bot (backoff exponentiel, max 5 min)             | ✅     |

---

## Personnalisation du nom de sortie

Le panneau **Paramètres d'encodage → Tags** permet d'adapter entièrement le nom généré pour chaque fichier, sans toucher au code.

### Tags disponibles

| Id           | Description                                                   | Exemple                  |
| ------------ | ------------------------------------------------------------- | ------------------------ |
| `title`      | Titre nettoyé                                                 | `Jujutsu Kaisen`         |
| `se`         | Saison/Épisode (format choisi dans les réglages de renommage) | `S03E01`                 |
| `audio`      | Tag audio/langue détecté                                      | `VOSTFR`, `VF`, `MULTI`… |
| `resolution` | Résolution vidéo                                              | `1080P`                  |
| `provider`   | Provider détecté dans le nom source                           | `AMZN`, `NF`…            |
| `source`     | Source vidéo                                                  | `BluRay`, `WEB-DL`…      |
| `codec`      | Codec vidéo de sortie                                         | `H265`                   |
| `bitdepth`   | Profondeur de couleur                                         | `10bit`                  |
| `audioCodec` | Codec audio de sortie                                         | `AAC`, `EAC3`…           |
| `team`       | Tag libre, ignoré si vide                                     | `MaTeam`                 |

### Réordonner / désactiver

Chaque tag dispose de boutons ↑ / ↓ pour le déplacer et peut être désactivé individuellement. Le tag `team` est ignoré tant qu'aucun texte n'est saisi dans le champ correspondant.

**Exemple** avec l'ordre par défaut et la team `MaTeam` :

```
Jujutsu Kaisen S03E01 VOSTFR 1080P BluRay H265 10bit AAC MaTeam
```

---

## Encodage vidéo

### Codec et GPU

RenCodeX encode en **H265/HEVC** via le codec matériel `hevc_nvenc` de NVIDIA. Un GPU NVIDIA Kepler+ est requis. Pour encoder en CPU (sans GPU NVIDIA), remplacer `hevc_nvenc` par `libx265` dans `src-tauri/src/services/media.rs`.

### Options disponibles

| Option            | Description                                                                |
| ----------------- | -------------------------------------------------------------------------- |
| **CRF**           | Qualité cible (0–51, plus bas = meilleure qualité). Défaut : 28            |
| **Preset NVENC**  | Vitesse d'encodage (p1 = rapide, p7 = lent). Défaut : p4                   |
| **AQ spatiale**   | Adaptive Quantization spatiale pour améliorer les zones complexes          |
| **AQ temporelle** | AQ temporelle pour réduire le scintillement entre frames                   |
| **Force AQ**      | Intensité de l'AQ (1–15)                                                   |
| **Multipass**     | Passe multi-résolution : `disabled`, `qres` (rapide) ou `fullres`          |
| **Mode vidéo**    | `encode` (réencodage NVENC) ou `copy` (passe-through sans réencodage)      |
| **HDR**           | Préservation automatique des métadonnées HDR10 / HLG détectées par ffprobe |
| **Dolby Vision**  | `preserve_dv` : tente de conserver le RPU DV (MKV recommandé)              |

### Pause / Reprise

La pause suspend le processus FFmpeg au niveau OS via `NtSuspendProcess` (Windows) — l'encodage s'arrête immédiatement, y compris en milieu de fichier. La reprise via `NtResumeProcess` redémarre exactement là où FFmpeg s'était arrêté.

---

## Règles audio

Le mode audio **Intelligent** (par défaut) copie les codecs natifs déjà compatibles et réencode les formats lourds ou incompatibles :

| Codec source                        | Action           |
| ----------------------------------- | ---------------- |
| AAC, AC3, E-AC3, OPUS               | Copie directe    |
| DTS, TrueHD, FLAC, MP3, Vorbis, PCM | Réencodage → AAC |

Le mode **Tout copier** passe-through tous les streams sans réencodage. Le mode **Tout réencoder** normalise tous les streams en AAC.

Les règles peuvent également être configurées **par codec source** depuis l'onglet Audio : pour chaque codec détecté (ex: DTS), vous pouvez choisir `copy` ou `reencode` avec un codec cible (`aac`, `ac3`, `opus`).

---

## Extraction de sous-titres

L'onglet **Extraction** permet d'extraire les pistes de sous-titres d'un ou plusieurs fichiers vers des fichiers `.srt` ou `.ass`. Options disponibles :

- **Format** : SRT ou ASS
- **Nommage** : nom source du fichier ou nom nettoyé
- **Dossier de sortie** : même dossier que la source, Téléchargements, ou chemin personnalisé

Il est également possible d'**intégrer des sous-titres externes** (.srt / .ass) directement dans le fichier de sortie lors de l'encodage, via l'onglet Sous-titres du panneau d'encodage.

---

## Miniatures vidéo

Depuis la table des fichiers, un clic sur la miniature d'un fichier ouvre la **ThumbnailModal** qui permet de :

- Prévisualiser une frame extraite par FFmpeg à un timestamp donné
- Ajuster le timestamp de la miniature manuellement

La miniature est générée en JPEG (largeur 480px, seek rapide sur keyframe) dans un fichier temporaire unique basé sur le chemin + timestamp (`%TEMP%\renc_thumb_<hash>.jpg`).

---

## Configuration Discord

RenCodeX peut envoyer des notifications Discord via un bot et écouter des commandes à distance.

> **Bibliothèque** : le bot utilise **Twilight** (gateway WebSocket) avec `rustls-native-roots` — aucune dépendance à OpenSSL ni à vcpkg, fonctionnel out-of-the-box sur Windows MSVC.

### Connexion

**Via l'UI Settings → onglet Discord (prioritaire) :**

| Champ                | Rôle                                         |
| -------------------- | -------------------------------------------- |
| `Token du bot`       | Token Discord du bot                         |
| `Salon de logs`      | Channel pour les embeds de notification      |
| `Salon de commandes` | Channel écouté par le bot pour les commandes |

**Variables d'environnement (fallback si champs vides dans l'UI) :**

```powershell
$env:RENCODEX_DISCORD_TOKEN       = "Bot_token_ici"
$env:RENCODEX_DISCORD_LOG_CHANNEL = "ID_salon_logs"
$env:RENCODEX_DISCORD_CMD_CHANNEL = "ID_salon_commandes"
```

Le bot se reconnecte automatiquement en cas de déconnexion, avec un **backoff exponentiel** plafonné à 5 minutes. Il s'arrête après 5 échecs d'authentification consécutifs. La configuration est relue à chaque redémarrage du bot. Un **rate limiting** par utilisateur est actif : 2 commandes maximum sur une fenêtre glissante de 10 secondes.

### Notifications disponibles

Chaque type de notification peut être activé/désactivé indépendamment. Les champs inclus dans chaque embed sont configurables individuellement, et une note personnalisée (avec variables dynamiques) peut être ajoutée en bas de chaque embed.

| Type        | Déclencheur                              | Champs disponibles                                   |
| ----------- | ---------------------------------------- | ---------------------------------------------------- |
| `start`     | Lancement de la file                     | Nb fichiers, taille totale, CRF, preset              |
| `file_done` | Fin de chaque fichier                    | Taille avant/après, gain, durée, CRF, preset         |
| `progress`  | Périodiquement (intervalle configurable) | Fichier, position, %, vitesse, temps restant, écoulé |
| `summary`   | Fin de session complète                  | Fichiers traités, gain total, durée, espace libéré   |
| `error`     | Échec d'encodage                         | Nom du fichier, message d'erreur                     |

### Commandes bot à distance

Le bot écoute le salon de commandes configuré et répond aux commandes suivantes :

| Commande  | Action                                                       |
| --------- | ------------------------------------------------------------ |
| `!status` | Affiche la progression en cours (barre ASCII, vitesse, ETA)  |
| `!queue`  | Liste les fichiers en attente avec leur statut               |
| `!panel`  | Ouvre un panneau de contrôle interactif avec boutons Discord |
| `!skip`   | Passe au fichier suivant (annule le fichier en cours)        |
| `!pause`  | Suspend immédiatement FFmpeg via NtSuspendProcess            |
| `!resume` | Reprend FFmpeg après une pause via NtResumeProcess           |
| `!cancel` | Annule l'encodage et supprime le fichier partiel             |
| `!help`   | Affiche la liste des commandes                               |

---

## Presets d'encodage

Quatre presets intégrés (non supprimables) couvrent les cas d'usage courants :

| Preset        | CRF | Preset NVENC | Audio       | AQ         | Multipass |
| ------------- | --- | ------------ | ----------- | ---------- | --------- |
| **Rapide**    | 30  | p3           | Tout copier | Désactivée | Désactivé |
| **Équilibré** | 28  | p4           | Intelligent | —          | —         |
| **Qualité**   | 24  | p6           | Intelligent | Activée    | qres      |
| **Archive**   | 20  | p7           | Intelligent | Activée    | fullres   |

Des presets personnalisés peuvent être créés, nommés et sauvegardés depuis l'onglet _Presets_ du panneau d'encodage.

---

## Stockage des données

### Fichiers de configuration — `%APPDATA%\RenCodeX\`

| Fichier               | Contenu                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------- |
| `config.json`         | Chemin FFmpeg, thème, layout, Discord, champs Discord, notes Discord, presets de dossier                |
| `encoding_prefs.json` | CRF, preset NVENC, format S/E, ordre des tags, team, règles audio, AQ, multipass, conteneur, extraction |

Les deux fichiers sont intentionnellement séparés : sauvegarder les paramètres généraux n'écrase jamais les préférences d'encodage.

### Base de données SQLite — `%APPDATA%\RenCodeX\data.db`

Gérée par **SeaORM**, initialisée automatiquement au premier lancement via migration SQL.

| Table              | Contenu                                                            |
| ------------------ | ------------------------------------------------------------------ |
| `stats`            | Compteurs globaux (fichiers, sessions, Mo encodés, temps total…)   |
| `encode_sessions`  | Sessions d'encodage (date, nb fichiers, ratio, Mo économisés)      |
| `extract_sessions` | Sessions d'extraction (date, nb fichiers, nb pistes)               |
| `encoded_files`    | Détail de chaque fichier encodé (taille avant/après, ratio, durée) |
| `file_records`     | Records : fichier le plus lourd, meilleur ratio de compression     |

---

## Import / Export de configuration

Depuis **Paramètres → onglet Config** (`ConfigTransfer.svelte`) :

- **Exporter** la configuration complète (`config.json` + `encoding_prefs.json`) en un fichier JSON téléchargeable
- **Importer** une configuration depuis un fichier JSON — les préférences sont mergées et l'événement `config-saved` est émis pour recharger le bot Discord si nécessaire
- **Exporter les sessions** d'encodage depuis la base SQLite (format JSON ou CSV)

---

## Notes techniques

- **NVENC uniquement par défaut** : le codec utilisé est `hevc_nvenc`. Pour encoder en CPU, remplacer `hevc_nvenc` par `libx265` dans `src-tauri/src/services/media.rs`.
- **Dolby Vision** : l'option `preserve_dv` tente de préserver le RPU DV. Le conteneur MKV est recommandé — MP4 ne supporte pas le DV RPU natif. Si la source ne contient pas de flux DV valide, le flag est inoffensif.
- **Pause / Reprise** : la suspension est immédiate et opère au niveau du processus OS via `NtSuspendProcess` / `NtResumeProcess` (Windows). En cas d'annulation d'un processus en pause, FFmpeg est d'abord repris avant d'être tué, ce qui lui permet de relâcher son handle sur le fichier de sortie avant `TerminateProcess`.
- **Concurrence d'état** : l'état de l'encodeur est découpé en deux couches — des atomiques lock-free (`CANCEL`, `PAUSE`, `SKIP`, `ENCODING`, métriques de progression) pour la boucle chaude, et un Mutex léger pour les métadonnées stables (nom de fichier courant, chemin de sortie partiel).
- **TLS** : toutes les connexions réseau (Discord gateway, API Discord) utilisent **rustls** avec le provider **ring** — aucune dépendance à OpenSSL ou vcpkg. Les certificats sont issus du magasin natif Windows (SChannel) via `rustls-native-roots`.
- **Fenêtre console** : le flag `CREATE_NO_WINDOW` (0x08000000) est appliqué à tous les appels FFmpeg/ffprobe sur Windows pour éviter les fenêtres console parasites. Il est conditionnel à la compilation Windows uniquement.
- **Credentials** : aucun token Discord n'est stocké dans les fichiers de config si le champ est laissé vide. Les variables d'environnement peuvent être utilisées comme alternative.
- **Fermeture protégée** : si un encodage est en cours, RenCodeX affiche une boîte de dialogue de confirmation avant de se fermer et supprime proprement le fichier partiel.
- **Scan de dossiers** : la récursion est limitée à une profondeur maximale de 32 niveaux pour éviter les boucles infinies sur les liens symboliques.
