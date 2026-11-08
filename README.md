# RenCodeX — Tauri 2 · Svelte 5 · Rust

Encodeur vidéo desktop **H265/HEVC NVENC** pour **Windows 10/11 x64** (Windows uniquement), avec nettoyage et renommage intelligents des fichiers, règles audio/sous-titres par codec, estimations de taille et de durée, notifications Discord, bot de contrôle à distance et mises à jour intégrées.

> **Version documentée : 1.5.1** (relue contre le code source le 25 octobre 2026). La source de vérité de la version est `src-tauri/tauri.conf.json` (synchronisée avec `package.json` par le workflow de bump) ; `src-tauri/Cargo.toml` reste volontairement à `1.0.3`. Les points marqués ⚠️ sont des hypothèses ou des éléments non vérifiables dans le code.

## Aperçu

- **Encodage H.265 / HEVC NVENC** (CQ, presets p1–p7, 10 bits, AQ, multipass) ou mode **copie** (remux), sortie MKV ou MP4.
- **HDR** préservé (HDR10 / HDR10+ / HLG) et option **Dolby Vision**.
- **Règles audio et sous-titres** par codec source, piste par défaut pilotée par règles.
- **Presets** intégrés et personnalisés, préréglage par fichier, import / export.
- **Nommage intelligent** des fichiers de sortie (tags ou template libre) avec tags de langue éditables.
- **Estimations** de taille et de durée, vérification de l'espace disque, ETA.
- **File d'attente** : pause / reprise, skip, annulation, réordonnancement, récupération après crash.
- **Discord** : notifications riches et bot de contrôle à distance.
- **Vérification post-encodage** (22 critères), **score VMAF / SSIM**, garde-fou « sortie plus grosse que la source » et **rangement automatique de la source** (déplacer / corbeille) — [détails](docs/utilisateur/verification.md).
- **Inspecteur** à 6 onglets (Infos, Détection, Nommage, Vérification, Pistes, Avancé — Chapitre, Commande et Configuration sont regroupés sous « Avancé ») et **extraction de sous-titres par lot**.
- **Sauvegardes automatiques** de la configuration et installation / mise à jour de FFmpeg depuis l'application.
- **Mises à jour** intégrées et signées.

La liste complète est dans [docs/fonctionnalites.md](docs/fonctionnalites.md).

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

## Installation

### Utilisateur

Installer le `.msi` ou l'installateur NSIS produit par la release (voir [Mises à jour & releases](docs/dev/releases.md#mises-à-jour--releases)). ⚠️ Le dépôt est déclaré **privé** dans `update-proxy/wrangler.toml` : l'accès aux releases dépend de vos droits sur le dépôt.

### Développeur

```powershell
git clone https://github.com/Alexl3004/RencodeX.git
cd RencodeX
npm install
```

### Sous-titres (OpenSubtitles)

- Recherche et téléchargement via l'API OpenSubtitles (clé API personnelle)
- Modale de calage avec aperçu image ou lecture vidéo (direct ou proxy ffmpeg)
- Calage global, sur réplique, deux points, presets fps
- Enregistrement SRT (à côté de la vidéo, dossier de sortie, dossier choisi)
- Ajout au fichier comme piste externe
- Documentation : [`docs/utilisateur/opensubtitles.md`](docs/utilisateur/opensubtitles.md)

## Détection distante (optionnelle, opt-in)

Le type d'un fichier (film, série, animé, film / série d'animation) est d'abord déduit du nom, des pistes et de la durée. Une base distante, **TMDB**, peut le confirmer ou le corriger.

- **Identification par nom + TMDB** : seuls le titre normalisé et l'année sont envoyés. Aucun chemin, nom de fichier complet ni donnée technique.
- **Activation** dans Paramètres › Détection : clé API TMDB personnelle (gratuite), chiffrée avec Windows (DPAPI), jamais exportée.
- **Cache local** : 90 jours si trouvé, 7 jours sinon ; purge manuelle possible.
- **Priorité** : correction manuelle > base (correspondance exacte) > base proche (±4) + heuristique.
- **Désactivée par défaut** : sans clé, sans réseau ou en cas d'échec, tout repose sur l'heuristique.
- **Résultat mesuré** : 41/41 = 100 % sur un jeu de test réel (25 octobre 2026).
- Documentation : [docs/utilisateur/detection.md](docs/utilisateur/detection.md).

Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB. *This product uses the TMDB API but is not endorsed or certified by TMDB.*

## Documentation

Toute la documentation détaillée est dans [`docs/`](docs/README.md).

| Pour… | Aller à |
| ----- | ------- |
| Configurer FFmpeg et les variables d'environnement | [docs/utilisateur/ffmpeg.md](docs/utilisateur/ffmpeg.md) |
| Découvrir l'interface, les thèmes et les raccourcis | [docs/utilisateur/interface.md](docs/utilisateur/interface.md) |
| Ranger automatiquement les fichiers encodés en bibliothèque | [docs/utilisateur/bibliotheque.md](docs/utilisateur/bibliotheque.md) |
| Vérifier les sorties, mesurer la qualité, ranger les sources | [docs/utilisateur/verification.md](docs/utilisateur/verification.md) |
| Chercher, caler et enregistrer un sous-titre (OpenSubtitles) | [docs/utilisateur/opensubtitles.md](docs/utilisateur/opensubtitles.md) |
| Extraire des sous-titres | [docs/utilisateur/extraction.md](docs/utilisateur/extraction.md) |
| Comprendre le nommage des fichiers de sortie | [docs/utilisateur/nommage.md](docs/utilisateur/nommage.md) |
| Régler l'encodage, l'audio, les sous-titres | [docs/utilisateur/encodage.md](docs/utilisateur/encodage.md) |
| Utiliser les presets | [docs/utilisateur/presets.md](docs/utilisateur/presets.md) |
| Configurer le bot et les notifications Discord | [docs/utilisateur/discord.md](docs/utilisateur/discord.md) |
| Activer la détection TMDB (clé, cache, limites) | [docs/utilisateur/detection.md](docs/utilisateur/detection.md) |
| Sauvegarder / exporter la configuration | [docs/utilisateur/configuration.md](docs/utilisateur/configuration.md) |
| Contribuer (build, tests) | [docs/dev/developpement.md](docs/dev/developpement.md) |
| Comprendre l'architecture | [docs/dev/architecture.md](docs/dev/architecture.md) |
| Publier une version | [docs/dev/releases.md](docs/dev/releases.md) |
| Connaître les limites actuelles | [docs/limitations.md](docs/limitations.md) |

Historique des versions : [CHANGELOG.md](CHANGELOG.md).

## Limitations

La liste complète est dans [docs/limitations.md](docs/limitations.md). Pour la détection distante :

- Films sans `origin_country` chez TMDB : l'origine japonaise est déduite de `original_language` seul.
- Une seule base (TMDB) ; AniList n'est pas intégrée (mesure à 100 % sans elle).
- Le logo TMDB et la relecture des conditions d'utilisation (durée de cache) restent à faire avant toute diffusion.
