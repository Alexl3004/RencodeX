[← Documentation](../README.md)

# Calendrier des sorties

Les animes, séries et films attendus en streaming, dans l'application (vue **Sorties**) et sur Discord.

## Dans l'application

La vue **Sorties** (rail de gauche ou `Ctrl+5`) montre une semaine à la fois, une colonne par jour. Un clic sur une sortie ouvre sa fiche.

- **Fiche** : épisode et résumé, genres, note, distribution ou studio, et les autres épisodes du calendrier. `‹` `›` ou les flèches `←` `→` passent à la sortie voisine ; `Échap`, la croix ou un clic à côté ferment. La bande-annonce et la page AniList ou TMDB s'ouvrent dans le navigateur. Les résumés d'épisodes manquent souvent, surtout avant la diffusion ; ceux des animes sont en anglais et portent sur l'œuvre entière.
- **Semaines** : cinq, des deux passées aux deux à venir. Plus un jour ressort, plus il a de sorties.
- **Filtres** : type d'œuvre et plateforme, cumulables. Un second clic sur la plateforme la retire.
- **Rechercher un titre** : le champ en haut à gauche (`Ctrl+F`) cherche dans les 5 semaines, sans tenir compte des filtres. Accents et majuscules sont ignorés ; chaque mot tapé doit commencer un mot du titre affiché. `Échap` efface la recherche et ramène à la vue précédente.
- **Suivre un titre** : le marque-page d'une sortie (au survol) l'ajoute à **Ma liste**. Un titre suivi garde sa place dans la journée, sur un fond léger, et un point signale ses jours dans le calendrier. Ma liste donne sa prochaine sortie et la suivante ; un titre retiré y reste jusqu'à ce qu'on quitte la vue, pour pouvoir le reprendre. Seuls les titres présents au calendrier peuvent être ajoutés. La liste reste sur ce PC (`rencodex.releases.followed`) et ne figure pas dans les sauvegardes de configuration.
- **Réseau** : la liste est lue à l'ouverture de la vue, au plus une fois par heure, sans clé ni compte. Aucune information sur vos fichiers n'est envoyée. Les affiches viennent d'AniList et de TMDB. Ouvrir une fiche demande ses détails au Worker (séries, films) ou à AniList (animes) : seul l'identifiant public du titre est envoyé. Hors ligne, la dernière liste reste affichée.

La liste vient de `GET /calendar.json`, adresse publique en lecture seule du Worker décrit ci-dessous : titres, dates, plateformes et affiches, rien d'autre. Les fiches de séries et de films viennent de `GET /title/<id>/<jour>`, limitée aux sorties du calendrier et gardée 24 h : la clé TMDB reste dans le Worker. Si le Worker change d'adresse, mettre à jour `RELEASES_URL` (`releasesModel.ts`) **et** la CSP (`tauri.conf.json`).

## Sur Discord

Un bot Discord dédié annonce les sorties **même quand le PC est éteint**. Il est hébergé gratuitement chez Cloudflare (dossier `release-calendar/`), séparément de l'application.

- **Message du jour** : un seul message, modifié chaque nuit à 00:05 (heure de Paris) puis quand une date change. Il montre au plus 10 sorties ; le reste devient « + N autres ». Une modification n'envoie pas de notification.
- **Voir 5 semaines** : ouvre un calendrier visible seulement par la personne qui clique, des deux semaines passées aux deux semaines à venir. Navigation par jour et par semaine, filtres Tout, Animes, Séries et Films.

## Pourquoi un deuxième bot

Discord envoie les clics d'un bot à un seul endroit. Pour le bot de RenCodeX, c'est l'application : ses boutons ne répondent pas quand elle est fermée. ⚠️ Ne pas relier le bot de RenCodeX à ce Worker : ses commandes (`/status`, `/pause`, panneau) cesseraient de fonctionner. `npm run secrets` le refuse.

## Installation

1. **Bot** : dans le [portail développeur Discord](https://discord.com/developers/applications), créer une application, puis onglet _Bot_ → _Réinitialiser le token_ et le copier. Aucun intent n'est nécessaire.
2. **Salon** : copier l'identifiant ou le lien du salon où publier. Le bot doit pouvoir y voir le salon, envoyer des messages et intégrer des liens.
3. **Déployer**, dans le dossier `release-calendar/` :

   ```powershell
   npm ci
   npx wrangler login
   npm run deploy
   npx wrangler secret put TMDB_API_KEY
   ```

   Si l'adresse affichée n'est pas `https://rencodex-release-calendar.rencodex.workers.dev`, la donner à l'étape suivante par la variable `WORKER_URL`.
4. **Relier** : copier `.dev.vars.example` en `.dev.vars` et y mettre la clé TMDB (pour les logos), puis :

   ```powershell
   npm run secrets
   ```

   La commande demande le token et le salon, donne le lien d'invitation du bot, vérifie ses droits (un message de test est envoyé puis supprimé), ajoute les logos des plateformes, enregistre les secrets dans Cloudflare et relie les boutons.

Cloudflare met jusqu'à 15 minutes à activer un nouvel horaire. Le message arrive au premier passage suivant ; les animes et les films sont complets en une heure, les séries en 5 heures environ.

Suivre les passages : `npm run tail`. Voir le calendrier sans rien publier : `npm run apercu`, ou `npm run apercu 2027-01-05` pour un autre jour.

**Arrêter** : `npx wrangler delete` dans le même dossier. Le dernier message reste sur Discord.

## D'où viennent les données

| Passage | Source  | Contenu |
| ------- | ------- | ------- |
| hh:05   | AniList | Animes présents sur Crunchyroll, ADN, Netflix, Disney+ ou Prime Video et suivis par au moins 2 000 personnes |
| hh:20   | TMDB    | Une cinquantaine de séries de Netflix, Prime Video, Disney+, Apple TV+, HBO Max, Canal+ et Paramount+, lues par moitié ; hors programmes quotidiens et jeunesse, et hors séries installées de moins de 10 votes |
| hh:35   | TMDB    | Films dont la sortie numérique française tombe dans les 5 semaines ; sans plateforme connue, seulement à partir de 20 votes |
| hh:50   | TMDB    | Dates des épisodes suivants, 12 saisons par passage |

Si une source est en panne, les données du passage précédent sont conservées. Les disponibilités par plateforme viennent de JustWatch, par TMDB : la mention en pied de message est **obligatoire**, ne pas la retirer. AniList est gratuit pour un usage non commercial.

## Limites

- **Animes** : l'heure est celle de la diffusion d'origine ; la mise en ligne peut suivre de quelques minutes à quelques heures. Le catalogue AniList n'est pas propre à la France.
- **Séries** : la date est celle de la diffusion d'origine ; une série américaine peut arriver le lendemain en France. La plateforme vient du catalogue actuel : une nouvelle saison peut arriver ailleurs que les précédentes.
- **Films** : « sortie numérique (VOD) » signifie qu'aucune plateforme d'abonnement n'est connue. La date d'arrivée sur une plateforme n'est pas toujours annoncée.
- Tous ceux qui voient le salon peuvent ouvrir le calendrier.
