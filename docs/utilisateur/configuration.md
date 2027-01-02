[← Documentation](../README.md)

# Stockage, configuration et sauvegardes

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
| `backup_settings.json` · `backups/`                                         | Réglages des sauvegardes automatiques et dossier des sauvegardes (voir ci-dessous) ; hors exports, conservés par une réinitialisation                                   |
| `ffmpeg/`                                                                   | FFmpeg installé par l'application (`bin/ffmpeg.exe`, `ffprobe.exe`), voir [FFmpeg](ffmpeg.md)                                                                            |
| `startup-error.log`                                                         | Erreur fatale au démarrage, le cas échéant                                                                                                                              |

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
| `rencodex.fileTable.v1`                                                                             | Tri de la liste de fichiers (filtres non mémorisés). Les anciennes préférences de colonnes (`rencodex.fileTable.v2`, `colWidths`, `hidden_columns`) sont ignorées et purgées. Inclus dans l'export (`ui.table_view`, section _Extraction & espace de travail_) et remis à zéro avec elle |
| `rencodex.navMemory` · `rencodex.sidebar.collapsed` · `filetable.hiddenCols` | État de navigation (période des statistiques, vue Discord) et du tableau |
| `rencodex.window.sizes`                                                                             | Tailles choisies à la main des fenêtres d'outils, par fenêtre |
| `rencodex.spoiler.blur` · `rencodex.spoiler.renderHidden`                                           | Anti-spoil : aperçus floutés (activé par défaut), aperçu de la vue Rendu masqué |
| `rencodex.stats.hideNoGain`                                                                         | Sessions sans gain masquées (historique et tableau de bord des statistiques) |
| `rencodex:bot:status` · `rencodex:bot:name` · `rencodex:bot:since`                                  | Cache d'affichage du bot (la vérité est `get_bot_status`) |

⚠️ Emplacement exact du dossier de données WebView2 et du fichier d'état de fenêtre (`tauri-plugin-window-state`) non vérifié : ce sont les emplacements par défaut de Tauri. L'état de fenêtre ne mémorise ni la visibilité ni les décorations.

### Base SQLite — `data.db`

DDL appliqué au démarrage depuis quatre scripts, dans l'ordre : `m20240101_000001_init.sql`, `…_000002_quality_metric.sql` (score de qualité), `…_000003_video_codec.sql`, `…_000004_session_video_codec.sql` (codec des sessions). Idempotent : les `ALTER TABLE` ignorent l'erreur « duplicate column ». Pool de 1 à 4 connexions.

| Table              | Contenu                                                                                                                                             |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stats`            | Compteurs globaux (une ligne, `id = 1`)                                                                                                             |
| `encode_sessions`  | Sessions d'encodage (date, fichiers, ratio, Mo économisés, durée, codec `hevc` / `h264` / `mixed`)                                                  |
| `extract_sessions` | Sessions d'extraction (date, fichiers, pistes)                                                                                                      |
| `file_records`     | Records `heaviest` et `best_ratio`                                                                                                                  |
| `encoded_files`    | Historique par fichier : tailles, durées, temps d'encodage, CRF, preset, mode vidéo, codec, métrique et score de qualité — écrit à chaque fichier réussi ; `session_id` est toujours nul |

`reset_stats` vide les quatre tables et remet les compteurs à zéro dans une transaction.

## Sauvegardes automatiques

Paramètres → **Sauvegardes et réinitialisation** (ou sous-menu *Sauvegardes ▸* du menu Paramètres : sauvegarder maintenant, exporter, importer). L'en-tête donne la dernière sauvegarde et le bouton « Sauvegarder maintenant ». Chaque sauvegarde est un JSON au même format que l'export manuel (le token Discord n'y figure jamais), nommé `rencodex-backup-AAAAMMJJ-HHMMSS-<raison>.json` dans `%APPDATA%\RenCodeX\backups\`.

| Raison | Quand |
| ------ | ----- |
| `auto` | Périodique : activée par défaut, au plus une fois toutes les **24 h** (réglable de 1 à 720 h) |
| `manual` | Bouton « Sauvegarder maintenant » |
| `pre-import` · `pre-reset` | Filet de sécurité avant un import ou une réinitialisation |

**Rotation** : 5 fichiers conservés **par groupe** (`auto`, `manual`, `pre-*`) pour qu'une sauvegarde périodique ne chasse jamais une sauvegarde manuelle ni le filet d'un import. Un fichier de plus de 20 Mio est refusé. Une sauvegarde peut être relue, supprimée, ou restaurée par l'import. L'onglet **Réinitialiser** remet à zéro les parties cochées, l'apparence seule ou toute l'application (après une sauvegarde `pre-reset`).

## Import / Export

- **Configuration** (Paramètres → Sauvegardes ▸ du menu, ou page Sauvegardes et réinitialisation › **Autre PC**) : export JSON `schema_version` 2 (`config.json`, `encoding_prefs.json`, listes de nommage, bloc `ui` : presets d'encodage, raccourcis, apparence). **Le token Discord n'est jamais exporté ni importé.** Import : schémas 1 et 2 lus, schéma plus récent refusé ; **confirmation native** qui liste les sections appliquées (sections gérées : `paths`, `discord`, `interface`, `naming_encoding`, `languages`, `groups`, `tech_tags`, `providers`, `sources`, + sections front `audio_presets`, `encode_presets`, `shortcuts`, `appearance`). Les chemins locaux sont exclus par défaut de l'export (« Exporter avec les chemins locaux… » les inclut) et jamais touchés par l'import. Conflits de noms de presets : les deux sont conservés (« Nom (2) »), sauf si le preset importé est identique à l'existant (même nom et même contenu) : il est alors ignoré et compté comme « déjà présent » dans le journal d'import. Une sauvegarde `pre-import` précède toujours l'import. Les listes de nommage sont **fusionnées**, jamais effacées.
- **Sessions d'encodage** (Statistiques → Encodage) : CSV (`date,files,ratio_pct,saved_mb,encode_secs`) ou JSON.
