<div align="center">

<img src="src-tauri/icons/128x128.png" width="96" height="96" alt="">

# RenCodeX

**Encodeur vidéo H.265 / HEVC pour cartes NVIDIA, avec renommage intelligent des fichiers.**
Windows 10 et 11.

[![Dernière version](https://img.shields.io/github/v/release/Alexl3004/RencodeX?label=version)](https://github.com/Alexl3004/RencodeX/releases/latest)
![Windows 10 / 11](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4)
![NVIDIA NVENC](https://img.shields.io/badge/GPU-NVIDIA%20NVENC-76B900)

[**Télécharger la dernière version**](https://github.com/Alexl3004/RencodeX/releases/latest) · [Nouveautés](CHANGELOG.md) · [Documentation](docs/README.md)

</div>

<!-- Capture d'écran : ajouter docs/images/apercu.png puis décommenter la ligne suivante.
![RenCodeX : la file d'attente en mode sombre](docs/images/apercu.png)
-->

> [!NOTE]
> **Projet personnel.** RenCodeX est développé sur mon temps libre, d'abord pour mon propre usage. Il est partagé tel quel, sans garantie ni support assuré : les retours sont les bienvenus, mais les évolutions suivent mes besoins et mes disponibilités.
>
> **Développé avec l'aide de l'intelligence artificielle.** Une grande partie du code et de la documentation a été écrite avec un assistant IA, puis relue, testée et validée par moi.

## Pourquoi RenCodeX

Vous avez des dizaines d'épisodes ou de films à réencoder ? Déposez-les dans la file : RenCodeX les analyse, propose un nom propre pour chacun, estime la taille et la durée, puis les encode sur la carte graphique, sans ligne de commande.

- **Encodage rapide sur GPU** : H.265 / HEVC NVENC en 10 bits, ou simple copie (remux) en MKV ou MP4. Le HDR (HDR10, HDR10+, HLG) est conservé, Dolby Vision en option.
- **Noms de fichiers propres** : titre, saison, épisode, résolution et langues sont détectés et assemblés selon vos règles, par tags ou par modèle libre.
- **Pistes audio et sous-titres** : règles par codec et par langue, piste par défaut choisie automatiquement, sous-titres externes et recherche OpenSubtitles.
- **Avant le lot** : revue des fichiers, taille finale estimée, essai d'encodage de quelques secondes, contrôle de l'espace disque et des dossiers de sortie.
- **Pendant le lot** : vue « Lot en cours » avec image de la source, gain en direct et heure de fin ; pause, reprise et annulation sans abîmer un fichier existant.
- **Après le lot** : vérification automatique des sorties, score de qualité VMAF / SSIM, comparaison source / sortie image par image et synthèse du lot.
- **Studio** : répliques, chapitres, coupes et décalages de l'audio et des sous-titres sur un seul écran.
- **Calendrier** : films, séries et animes à venir en streaming, sur cinq semaines, avec vos titres suivis.
- **Confort** : modes sombre, clair et « Système », dix thèmes, raccourcis clavier, notifications Discord et mises à jour intégrées.

La liste complète est dans [docs/fonctionnalites.md](docs/fonctionnalites.md).

## Installation

1. Téléchargez l'installateur (`.msi` ou `-setup.exe`) depuis la [page des versions](https://github.com/Alexl3004/RencodeX/releases/latest).
2. Lancez-le, puis ouvrez RenCodeX. Au premier lancement, un assistant en six étapes prépare FFmpeg (il peut le télécharger pour vous), teste la carte graphique, puis règle le dossier de sortie, la qualité, les langues et l'apparence.

Les mises à jour suivantes s'installent depuis l'application (Aide › À propos). Elles sont signées et jamais installées pendant un encodage.

### Configuration requise

| | |
| --- | --- |
| Système | Windows 10 ou 11, 64 bits |
| Carte graphique | NVIDIA GTX 600 (Kepler) ou plus récente, avec encodage HEVC NVENC et un pilote à jour |
| FFmpeg | Installé par l'assistant, ou votre propre FFmpeg 6+ compilé avec `hevc_nvenc` (avec `ffprobe` dans le même dossier) |
| WebView2 | Déjà présent sur Windows 11 ; installé automatiquement sinon |

## Confidentialité

RenCodeX fonctionne hors ligne. Les services qui utilisent vos clés sont facultatifs et désactivés par défaut :

- **TMDB** (détection du type de contenu) : seuls le titre normalisé et l'année sont envoyés, jamais un chemin ni un nom de fichier complet.
- **OpenSubtitles** et **Discord** : uniquement si vous les configurez avec vos propres clés.
- **Calendrier** : ouvrir cette vue lit un calendrier public, les animes d'AniList et les affiches (AniList, TMDB) ; ouvrir une fiche demande les détails de ce titre. Rien n'est lu tant que la vue n'est pas ouverte, et rien sur vos fichiers n'est envoyé.

Les clés sont chiffrées avec Windows (DPAPI) et ne sont jamais exportées. Détails : [docs/utilisateur/detection.md](docs/utilisateur/detection.md).

## Documentation

- [Prise en main de l'interface](docs/utilisateur/interface.md)
- [Encodage, audio et sous-titres](docs/utilisateur/encodage.md) · [Préréglages](docs/utilisateur/presets.md) · [Nommage](docs/utilisateur/nommage.md)
- [Vérification des sorties](docs/utilisateur/verification.md) · [Bibliothèque](docs/utilisateur/bibliotheque.md)
- [FFmpeg](docs/utilisateur/ffmpeg.md) · [Discord](docs/utilisateur/discord.md) · [Sauvegardes et configuration](docs/utilisateur/configuration.md)
- [Limitations connues](docs/limitations.md)

Toutes les pages sont listées dans [docs/README.md](docs/README.md).

## Développement

Construit avec [Tauri 2](https://tauri.app) (Rust) et [SvelteKit](https://svelte.dev) (Svelte 5, Tailwind 4).

Prérequis : Node.js 22, Rust stable et les Visual Studio Build Tools 2022 (charge « Développement Desktop en C++ »).

```powershell
git clone https://github.com/Alexl3004/RencodeX.git
cd RencodeX
npm ci
npm run tauri dev
```

| Commande | Rôle |
| --- | --- |
| `npm run tauri dev` | Lancer l'application en développement |
| `npm run test:all` | Garde de style, svelte-check, Vitest et cargo test |
| `npm run tauri build` | Produire les installateurs `.msi` et NSIS |

Pour aller plus loin : [développement et tests](docs/dev/developpement.md), [architecture](docs/dev/architecture.md), [publication d'une version](docs/dev/releases.md).

## Mentions

Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB. *This product uses the TMDB API but is not endorsed or certified by TMDB.*

RenCodeX s'appuie sur [FFmpeg](https://ffmpeg.org), qui n'est pas fourni dans ce dépôt.
