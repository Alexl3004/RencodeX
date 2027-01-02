[← Documentation](../README.md)

# Discord

Bibliothèque : **Twilight 0.16** (gateway WebSocket + HTTP) avec `rustls-native-roots`, sans OpenSSL.

## Préparer le bot

1. Créer une application et un bot dans le [portail développeur Discord](https://discord.com/developers/applications). Aucun intent privilégié n'est nécessaire.
2. Inviter le bot avec les scopes `bot` et `applications.commands`, et les droits : voir le salon, envoyer des messages, intégrer des liens.
3. Dans **Paramètres › Bot Discord**, coller le token (onglet Connexion et accès), choisir les salons (onglet Encodage), puis cliquer sur **Démarrer**.

## La page Bot Discord

En haut, toujours visible : l'état du bot, sa dernière activité et les boutons Démarrer, Arrêter, Redémarrer. En cas d'erreur, la cause est écrite en clair, avec un bouton pour changer le token s'il est refusé. Pendant un encodage, la progression et ses boutons s'affichent dessous.

| Onglet | Contenu |
| ------ | ------- |
| **Vue d'ensemble** | Encodage et Calendrier, chacun avec son interrupteur et ses chiffres clés ; derniers messages envoyés (ou refusés, avec la raison) ; état des services |
| **Encodage** | Les cinq messages : un clic affiche le contenu, la note et l'aperçu exact du message choisi. Salon des messages (coller le lien du salon, d'un de ses messages, ou l'identifiant), mentions, liste des commandes |
| **Calendrier** | Seulement sur le PC relié (voir _Calendrier des sorties_) |
| **Connexion et accès** | Token, serveur et invitation, aide pour obtenir un token, salon des commandes ; personnes autorisées ; vérification complète |
| **Journal** | Le journal du bot, entier ou **Erreurs seulement** |

**Désactiver l'encodage** (`discord_encoding_off`) : le bot reste connecté, mais n'envoie plus de message, son panneau n'est plus mis à jour et ses commandes répondent « Encodage désactivé ». Le calendrier continue. **Arrêter le bot** n'arrête pas non plus le calendrier : il est publié en ligne, seul son interrupteur le coupe.

Les 20 derniers messages d'encodage sont gardés dans `discord_history.json` (dossier de config).

**Enregistrer** : une seule barre, toujours en bas de la page ; ses boutons s'activent dès qu'il y a une modification. « Enregistrer et redémarrer » n'est actif que si le token ou un salon a changé et que le bot tourne : l'accès et les messages s'appliquent sans redémarrage. « Annuler » revient à la configuration enregistrée. Les réglages du calendrier partent avec la même barre. Les tests utilisent les valeurs affichées, même non enregistrées, sauf le test d'accès.

Le bot se démarre et s'arrête depuis le haut de la page ; l'arrêt manuel est mémorisé (`discord_bot_stopped`).

## Contrôle d'accès

- **Liste blanche** : `restrict_access` + `allowed_user_ids` (IDs sérialisés en chaînes, un snowflake dépasse 2⁵³). Une liste vide désactive la restriction.
- La config est relue **à chaque commande** (pas de redémarrage) ; si elle est illisible, l'accès est **refusé**.
- Un utilisateur refusé déclenche l'événement `discord-unauthorized` ; les boutons répondent par un message éphémère.
- **Rate limit** : 2 commandes / 10 s par utilisateur (commandes et boutons confondus).
- ⚠️ Sans liste blanche activée, toute personne pouvant écrire dans le salon de commandes pilote l'encodage : restreindre le salon.

## Commandes slash (salon de commandes uniquement)

Au démarrage, le bot enregistre ses commandes sur le serveur du salon de commandes : elles apparaissent dès qu'on tape `/`. L'enregistrement écrase la liste précédente (pas de doublon). S'il échoue (scope `applications.commands` manquant, salon inaccessible), le bot reste connecté et le signale dans le journal (`discord-bot-warning`) ; les boutons d'un panneau déjà envoyé continuent de fonctionner.

Hors du salon de commandes, le bot répond en privé qu'il faut l'utiliser dans ce salon. `/status`, `/queue`, `/history`, `/stats` et `/help` répondent en privé (éphémère) ; `/pause`, `/resume`, `/skip`, `/cancel` et `/panel` répondent dans le salon, pour que chacun voie qui a agi. Les boutons du panneau répondent en privé.


| Commande             | Action                                                              |
| -------------------- | ------------------------------------------------------------------- |
| `/status`            | Même rendu que le panneau (barre, vitesse, restant, heure de fin estimée, économie cumulée), plus le temps écoulé |
| `/queue`             | File avec états (✅ fait, ⏳ en cours, ⏸ en attente), fin estimée, économie cumulée ; 25 lignes max autour du fichier courant |
| `/panel`             | Publie le panneau de contrôle en direct (voir ci-dessous)          |
| `/pause` / `/resume` | Suspendre / reprendre FFmpeg ; entre deux fichiers, la pause s'applique dès que le suivant démarre |
| `/skip`              | Ignorer le fichier courant (partiel supprimé)                       |
| `/cancel`            | Annuler tout et supprimer le partiel — demande une confirmation par bouton (valable 30 s) |
| `/history [nombre]`  | Derniers encodages terminés (10 par défaut, 25 max) : nom, taille avant → après, gain, durée, date |
| `/stats`             | Bilan global : fichiers, volume traité, économie, temps d'encodage, gain moyen, records |
| `/fin action`        | Action à la fin du lot : rien, mise en veille, veille prolongée, arrêt du PC. **Liste blanche requise** (voir ci-dessous) |
| `/help`              | Aide                                                                |

## Présentation des réponses

Toutes les réponses du bot sont des **embeds**, colorés avec la palette des notifications :

| Couleur | Sens | Exemples |
| ------- | ---- | -------- |
| Bleu    | Information, encodage en cours | `/status`, `/queue`, `/help`, fichier ignoré |
| Vert    | Réussite | Encodage repris, annulation abandonnée, panneau publié |
| Orange  | Attention | Pause, confirmation d'annulation, trop de commandes, mauvais salon |
| Rouge   | Erreur ou action destructrice | Accès refusé, encodage annulé, panneau impossible à publier |
| Gris    | Inactif ou sans effet | Aucun encodage en cours, confirmation expirée, commande inconnue |

L'heure de fin estimée utilise le format d'horodatage Discord (`<t:…:t>` et `<t:…:R>`) : chacun la voit dans son fuseau, et « dans 12 minutes » se met à jour tout seul à l'écran. La date s'ajoute si la fin tombe un autre jour. Les pieds de message suivent le format des notifications : « RenCodeX · … ».

## Panneau en direct

`/panel` publie dans le salon de commandes **un message unique qui se met à jour tout seul** :

- **En cours** (bleu) / **En pause** (orange) : fichier `i/n`, barre et pourcentage, vitesse, restant, heure de fin estimée (masquée en pause, affichée dans le fuseau de chacun), économie des fichiers déjà terminés.
- **Inactif** (gris) : « Aucun encodage en cours », avec le bilan du dernier lot s'il y en a un.
- Pied : « RenCodeX · Mis à jour à HH:MM:SS », pour voir d'un coup d'œil si le panneau est figé (bot arrêté).

- **Espace libre** (pendant un encodage) : espace restant sur le disque où s'écrit le fichier en cours, relu toutes les 30 s et arrondi. Précédé de ⚠️ sous le seuil (moins de 10 Go ou moins de 5 % du disque). Aussi affiché par `/status`.

**Alerte disque** : quand l'espace libre passe sous ce seuil pendant un encodage, le bot publie **une seule fois par lot** un embed orange dans le salon de commandes (« ⚠️ Espace disque faible : 8.2 Go libres sur D: »). L'encodage n'est pas interrompu.

Boutons selon l'état : **Pause** ou **Reprendre**, **Skip**, **Annuler** (confirmation 30 s), **Queue**. Skip, Annuler et Pause sont grisés sans encodage. Les réponses aux boutons sont privées.

Rythme : l'état est lu toutes les 2 s ; le message n'est modifié que si l'affichage change, **immédiatement** pour un changement d'état (début, fin, pause, fichier suivant, clic sur un bouton) et au plus toutes les **15 s** pour un simple avancement.

Un seul panneau à la fois : un nouveau `/panel` supprime l'ancien. Le panneau suivi est mémorisé dans `discord_panel.json` (dossier de config) et reprend après un redémarrage de l'app ; s'il est supprimé dans Discord, il est simplement oublié. Le test du panneau dans les réglages envoie le même rendu, sans le suivre.

Le panneau remplace avantageusement la notification `progress`, qui publie un nouveau message à chaque intervalle.

## Notifications

Envoyées par le backend Rust (`reqwest`, jusqu'à 3 tentatives, gestion du 429). Chaque type est activable séparément, avec champs sélectionnables et note personnalisée ; l'intervalle de progression est configurable (défaut 30 s).

**Mentions** : dans Paramètres › Bot Discord › Encodage, un ID utilisateur et/ou un ID rôle peuvent être mentionnés uniquement sur les notifications d'erreur et/ou sur le résumé de fin de file. Seuls les IDs numériques sont acceptés, et `allowed_mentions` limite le ping à ces cibles (jamais `@everyone`).

Dans l'application, ces messages s'appellent, dans l'ordre : Début du lot, Fichier terminé, Avancement, Fin du lot, Erreur.

| Type        | Déclencheur                       | Champs disponibles (défauts en gras)                     |
| ----------- | --------------------------------- | -------------------------------------------------------- |
| `start`     | Lancement du lot                  | **files, size, crf, preset**                             |
| `file_done` | Fin d'un fichier                  | **size_before, size_after, gain, duration**, crf, preset |
| `progress`  | Périodique (désactivé par défaut) | **file, index, percent, speed, remaining**, elapsed      |
| `summary`   | Fin du lot                        | **files, gain, duration, saved, detail**                 |
| `error`     | Échec                             | **file, message** (fin du stderr FFmpeg)                 |

## Action de fin de file

`/fin` programme ce que fait le PC une fois le lot terminé : **Rien**, **Mise en veille**, **Veille prolongée** (si Windows l'a activée) ou **Arrêt du PC**.

- **Sécurité** : `/fin` ne fonctionne que si la **liste blanche est active** (cochée et non vide). Sans elle, n'importe qui pouvant écrire dans le salon pourrait éteindre le PC : le bot répond alors « 🔒 Liste blanche requise ». La réponse est publique quand le choix est enregistré (on voit qui l'a programmé).
- **Pour le lot en cours** : le choix revient à « Rien » dès la fin du lot. Il est affiché dans le panneau en direct et dans `/status` (« À la fin du lot »).
- **Jamais après une annulation** : si le lot est annulé, rien ne se passe.
- **Compte à rebours de 60 s** : le bot publie « ⏻ Fin de lot : … » avec un bouton **Annuler**, ouvert à tout utilisateur autorisé (annuler est l'action sûre). L'application affiche la même chose (Annuler / Maintenant) et une notification Windows. Le message est ensuite remplacé par l'issue : annulé (et par qui), en cours, ou impossible.

## Calendrier des sorties

Un Worker Cloudflare (`release-calendar/`) publie chaque jour les sorties, même PC éteint. Sur le PC relié (`npm run lier`), **Paramètres › Bot Discord › Calendrier** permet de régler :

- **l'interrupteur** : désactivé, le dernier message reste tel quel et les lectures continuent ;
- **le salon** : l'ancien message est supprimé et republié dans le nouveau. Si le bot ne peut pas y écrire, l'ancien salon est gardé ;
- **l'heure d'envoi** (heure de Paris) : le message passe au nouveau jour à cette heure, puis reste à jour toute la journée ;
- **les sources** du message : animes, séries, films. « Voir 5 semaines » montre toujours tout.

**Ma liste** : le bot connaît les titres suivis dans le calendrier de l'application, et prévient dans le même salon. Un ajout ou un retrait lui est envoyé aussitôt (seuls les identifiants publics des titres partent), ou dès que la connexion revient.

- **À chaque sortie** : une seule fois par épisode ou film. Un anime est annoncé dans le quart d'heure qui suit l'heure du calendrier ; une série ou un film, dont l'heure n'est pas connue, à l'heure d'envoi. Un titre déjà sorti quand on commence à le suivre n'est pas annoncé.
- **Report** : ancienne et nouvelle date, dès qu'une date ou une heure change (5 minutes au moins).
- **Récap de la semaine** : le lundi, à l'heure d'envoi.
- **Me mentionner** : la personne choisie dans l'onglet Encodage.

Ces alertes ne dépendent pas des sources choisies pour le message du jour. L'interrupteur du calendrier les coupe aussi. Rallumer une option n'annonce pas ce qui s'est passé entre-temps.

À droite, l'aperçu du message, avec **Actualiser** (relire les séries et les films), **Republier** (nouveau message, l'ancien est supprimé) et **Envoyer un test**.

**Un seul bot** : Discord n'envoie les commandes d'un bot qu'à une adresse. Avec `npm run fusionner` (dossier `release-calendar`), le bot de l'application sert aussi au calendrier : Discord envoie tout au Worker, qui répond aux boutons du calendrier et transmet le reste à l'application par une connexion qu'elle garde ouverte (le **relais**). Application fermée ou bot arrêté : les commandes répondent « RenCodeX n'est pas joignable ». Le panneau et les notifications ne changent pas.

- À faire une fois l'application installée capable de se connecter au relais (version après 2.4.0) et « Relais : Connecté » affiché.
- Le token est alors enregistré à deux endroits : s'il change, relancer `npm run fusionner`.
- Retour en arrière : vider « Interactions Endpoint URL » du bot dans le portail Discord, puis `npm run secrets` avec l'ancien bot.

## Connexion et reconnexion

- **Fermetures de routine** (Discord demande une reconnexion, courte coupure) : Twilight reprend la session tout seul ; le journal du bot affiche brièvement « Déconnecté » puis « Reconnecté ».
- **Session perdue** : nouvelle tentative avec un délai de 5 s doublé jusqu'à 300 s, remis à 5 s dès qu'une session a réussi à se connecter.
- **Discord injoignable** (PC démarré avant le réseau, panne) : réessayé sans limite, sans compter comme un échec.
- **Refus définitif** (token refusé — 401 ou 4004 —, intent non autorisé, fermeture sans reconnexion possible selon Twilight) : signalé en haut de la page Bot Discord ; la supervision s'arrête après 5 refus consécutifs, en le disant. Corriger la configuration puis relancer le bot depuis les réglages.
