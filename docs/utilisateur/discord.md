[← Documentation](../README.md)

# Discord

Bibliothèque : **Twilight 0.16** (gateway WebSocket + HTTP) avec `rustls-native-roots`, sans OpenSSL.

## Préparer le bot

1. Créer une application et un bot dans le [portail développeur Discord](https://discord.com/developers/applications).
2. Activer l'intent privilégié **Message Content Intent** (intents utilisés : messages de serveur, messages privés, contenu des messages).
3. Inviter le bot avec les droits : voir le salon, envoyer des messages, intégrer des liens.
4. Renseigner dans Paramètres → Discord : token, salon de logs, salon de commandes. L'onglet _Connexion_ propose des tests (token, salon, panneau, contrôle d'accès). Le bot démarre/s'arrête depuis l'UI ; l'arrêt manuel est mémorisé (`discord_bot_stopped`).

## Contrôle d'accès

- **Liste blanche** : `restrict_access` + `allowed_user_ids` (IDs sérialisés en chaînes, un snowflake dépasse 2⁵³). Une liste vide désactive la restriction.
- La config est relue **à chaque commande** (pas de redémarrage) ; si elle est illisible, l'accès est **refusé**.
- Un utilisateur refusé déclenche l'événement `discord-unauthorized` ; les boutons répondent par un message éphémère.
- **Rate limit** : 2 commandes / 10 s par utilisateur.
- ⚠️ Sans liste blanche activée, toute personne pouvant écrire dans le salon de commandes pilote l'encodage : restreindre le salon.

## Commandes (salon de commandes uniquement, insensibles à la casse)

| Commande             | Action                                                              |
| -------------------- | ------------------------------------------------------------------- |
| `!status`            | Progression (barre, vitesse, restant, écoulé, heure de fin estimée, économie cumulée) |
| `!queue`             | File avec états (✅ fait, ⏳ en cours, ⏸ en attente), fin estimée, économie cumulée ; 15 lignes max autour du fichier courant |
| `!panel`             | Panneau interactif (Status, Queue, Pause, Reprendre, Skip, Annuler) |
| `!pause` / `!resume` | Suspendre / reprendre FFmpeg                                        |
| `!skip`              | Ignorer le fichier courant (partiel supprimé)                       |
| `!cancel`            | Annuler tout et supprimer le partiel — demande une confirmation par bouton (valable 30 s) |
| `!help`              | Aide                                                                |

## Notifications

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
