# Documentation RenCodeX

> Documentation relue contre le code de la **1.5.1** (25 octobre 2026). Les points marqués ⚠️ sont des hypothèses ou des éléments non vérifiables dans le code.

Retour au [README](../README.md) · [Historique des évolutions](../CHANGELOG.md) · [Notes de version détaillées](releases/)

## Utilisateur

| Page | Contenu |
| ---- | ------- |
| [Fonctionnalités](fonctionnalites.md) | Tableau complet des fonctionnalités et de leur statut |
| [FFmpeg](utilisateur/ffmpeg.md) | Résolution du chemin, assistant de configuration, test de l'encodeur, mise à jour, variables d'environnement |
| [Interface, apparence et raccourcis](utilisateur/interface.md) | Fenêtres, barre de menus, thèmes, animations, raccourcis clavier |
| [Nommage](utilisateur/nommage.md) | Tags, template libre, options de format, tag de langue, nettoyage du nom source |
| [Encodage, audio, sous-titres et miniatures](utilisateur/encodage.md) | Options vidéo, garde-fous, ETA, espace disque, règles audio / sous-titres, miniatures |
| [Bibliothèque](utilisateur/bibliotheque.md) | Tri automatique des fichiers encodés par type, titre et saison |
| [Vérification](utilisateur/verification.md) | Contrôle post-encodage, score VMAF / SSIM, garde de taille, action sur la source, contrôles avant encodage |
| [Extraction](utilisateur/extraction.md) | Extraction de sous-titres par lot : plan, options, pause / annulation |
| [Presets](utilisateur/presets.md) | Presets intégrés et personnalisés, par fichier, profils par contenu, alertes HEVC / AV1 |
| [Détection du type de contenu](utilisateur/detection.md) | Base TMDB facultative : clé API, cache, marqueur de source, hors ligne, avant diffusion |
| [Discord](utilisateur/discord.md) | Préparation du bot, contrôle d'accès, commandes, notifications |
| [Calendrier des sorties](utilisateur/calendrier.md) | Page Calendrier de l'application et bot Discord dédié, PC éteint compris : message du jour, calendrier sur 5 semaines, installation, sources, limites |
| [Stockage, configuration et sauvegardes](utilisateur/configuration.md) | Fichiers, `localStorage`, base SQLite, import / export |
| [Limitations connues](limitations.md) | Ce qui n'est pas géré ou pas vérifié |

## Développeur

| Page | Contenu |
| ---- | ------- |
| [Développement, tests et build](dev/developpement.md) | Commandes, profils, suite de tests |
| [Architecture](dev/architecture.md) | Stack, flux d'un encodage, commandes et événements Tauri |
| [Mesure de la détection](dev/mesure-detection.md) | Gabarit de rapport sur lot réel et décision sur une 2ᵉ base (AniList) |
| [Mises à jour et releases](dev/releases.md) | Mise à jour intégrée, relais `update-proxy`, pipeline GitHub Actions |
| [Notes techniques](dev/notes-techniques.md) | Sécurité du token, CSP, permissions, concurrence, TLS… |
