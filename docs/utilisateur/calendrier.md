[← Documentation](../README.md)

# Calendrier des sorties

Les animes, séries et films attendus en streaming, dans l'application (page **Calendrier**) et sur Discord.

## Dans l'application

La page **Calendrier** (rail de gauche ou `Ctrl+4`) montre une semaine à la fois, une colonne par jour. Un clic sur une sortie ouvre sa fiche. Paramètres › Apparence › **Page Calendrier** la retire du rail ; elle reste accessible par la recherche (`Ctrl+K`).

- **Fiche** : épisode et résumé, genres, note, distribution ou studio, et les autres épisodes du calendrier. `‹` `›` ou les flèches `←` `→` passent à la sortie voisine ; `Échap`, la croix ou un clic à côté ferment. La bande-annonce et la page AniList ou TMDB s'ouvrent dans le navigateur. Les résumés d'épisodes manquent souvent, surtout avant la diffusion ; ceux des animes portent sur l'œuvre entière. Le résumé d'un anime est en français quand TMDB en a un et que l'œuvre est reconnue avec certitude, sinon en anglais (AniList).
- **Semaines** : cinq, des deux passées aux deux à venir. Plus un jour ressort, plus il a de sorties.
- **Filtres** : type d'œuvre, débuts ou fins de saison, plateforme, tous cumulables. Un second clic retire la plateforme, ou les débuts et fins.
- **Débuts et fins de saison** : une étiquette sur l'affiche. La fiche d'une fin précise que la saison sera complète : c'est le moment de l'encoder d'un coup. Une saison mise en ligne le même jour n'a pas d'étiquette et figure dans les deux filtres. Une fin peut manquer quand la source ne connaît pas encore le nombre d'épisodes, ce qui est fréquent pour les animes.
- **Rechercher un titre** : le champ en haut à gauche (`Ctrl+F`) cherche dans les 5 semaines, sans tenir compte des filtres. Accents et majuscules sont ignorés ; chaque mot tapé doit commencer un mot du titre affiché. `Échap` efface la recherche et ramène à la vue précédente.
- **Suivre un titre** : le marque-page d'une sortie (au survol) l'ajoute à **Ma liste**. Un titre suivi garde sa place dans la journée, sur un fond léger, et un point signale ses jours dans le calendrier. Ma liste donne sa prochaine sortie et la suivante ; un titre retiré y reste jusqu'à ce qu'on quitte la vue, pour pouvoir le reprendre. Seuls les titres présents au calendrier peuvent être ajoutés. La liste reste sur ce PC (`rencodex.releases.followed`) et ne figure pas dans les sauvegardes de configuration.
- **Masquer** : clic droit sur une sortie (ou bouton de sa fiche) pour masquer le titre ou une plateforme ; **Annuler** revient en arrière. Les films en VOD sans plateforme peuvent aussi être masqués. La vue **Masqués**, sous Ma liste, permet de tout réafficher. Un titre suivi reste visible même si sa plateforme est masquée ; masquer ce titre le retire de Ma liste. La recherche trouve encore les titres masqués et l'indique. Ces choix restent sur ce PC (`rencodex.releases.hidden`), hors des sauvegardes de configuration, et ne changent rien sur Discord.
- **Réseau** : la liste est lue à l'ouverture de la vue, sans clé ni compte : séries et films auprès du Worker, au plus une fois par heure ; animes directement auprès d'AniList, au plus toutes les six heures. Si l'une des deux lectures échoue, ses dernières sorties restent affichées. Aucune information sur vos fichiers n'est envoyée. Les affiches viennent d'AniList et de TMDB. Ouvrir une fiche demande ses détails au Worker (séries, films) ou à AniList (animes) : seul l'identifiant public du titre est envoyé. Hors ligne, la dernière liste reste affichée.

Les séries et les films viennent de `GET /calendar.json`, adresse publique en lecture seule du Worker décrit ci-dessous : titres, dates, plateformes et affiches, rien d'autre. Les animes n'y sont pas : l'application les lit chez AniList (`animeReleases.ts`). Les fiches de séries et de films viennent de `GET /title/<id>/<jour>`, limitée aux sorties du calendrier et gardée 24 h : la clé TMDB reste dans le Worker. Si le Worker change d'adresse, mettre à jour `RELEASES_URL` (`releasesModel.ts`) **et** la CSP (`tauri.conf.json`).

## Sur Discord

Le bot Discord annonce les sorties **même quand le PC est éteint**. Le calendrier est publié depuis Cloudflare, gratuitement (dossier `release-calendar/`), séparément de l'application.

- **Message du jour** : un seul message, modifié chaque jour à l'heure choisie (00:05 par défaut, heure de Paris) puis quand une date change. Il montre au plus 10 sorties ; le reste devient « + N autres ». Une modification n'envoie pas de notification.
- **Voir 5 semaines** : ouvre un calendrier visible seulement par la personne qui clique, des deux semaines passées aux deux semaines à venir. Navigation par jour et par semaine, filtres Tout, Animes, Séries et Films.

Discord et l'application partagent le même calendrier des animes. AniList refuse les adresses partagées de Cloudflare : c'est donc l'application du PC **relié** (étape 5) qui les lit et les envoie au Worker, au démarrage puis à chaque nouvelle lecture, toutes les six heures environ. Le message du jour suit dans le quart d'heure. Si un envoi échoue, le Worker garde le calendrier précédent et l'application réessaie toutes les 10 minutes. Application fermée, il utilise le dernier reçu.

Les titres de **Ma liste** peuvent aussi être annoncés : sorties, reports et récap de la semaine.

Le salon, l'heure, les sources et ces alertes se règlent dans **Paramètres › Bot Discord › Calendrier** (PC relié) : voir [Discord](discord.md#calendrier-des-sorties).

## Un seul bot ou deux

Discord envoie les clics d'un bot à un seul endroit. Avec `npm run fusionner`, le bot de RenCodeX sert à tout : Discord s'adresse au Worker, qui transmet les commandes d'encodage à l'application (voir [Discord](discord.md#calendrier-des-sorties)). Sinon, un deuxième bot s'installe avec `npm run secrets` : il faut alors un bot séparé, et la commande refuse celui de l'application.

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
5. **Relier l'application** de ce PC, pour les animes :

   ```powershell
   npm run lier
   ```

   La commande crée une clé, l'enregistre dans Cloudflare (`CALENDAR_KEY`) et la dépose dans le dossier de l'application (`calendar_key`), qui la chiffre à sa première lecture. Redémarrer ensuite RenCodeX. Un seul PC suffit ; relancer la commande remplace la clé. Sans cette étape, Discord n'annonce que les séries et les films.

Cloudflare met jusqu'à 15 minutes à activer un nouvel horaire. Le message arrive au premier passage suivant ; les films sont complets en une heure, les séries en 5 heures environ.

Suivre les passages : `npm run tail`. Voir les séries et les films sans rien publier : `npm run apercu`, ou `npm run apercu 2027-01-05` pour un autre jour.

**Arrêter** : `npx wrangler delete` dans le même dossier. Le dernier message reste sur Discord.

## D'où viennent les données du bot

| Passage | Source  | Contenu |
| ------- | ------- | ------- |
| hh:05   | —       | Logos des plateformes, et message du nouveau jour à 00:05 |
| hh:20   | TMDB    | Une cinquantaine de séries de Netflix, Prime Video, Disney+, Apple TV+, HBO Max, Canal+ et Paramount+, lues par moitié ; hors programmes quotidiens et jeunesse, et hors séries installées de moins de 10 votes |
| hh:35   | TMDB    | Films dont la sortie numérique française tombe dans les 5 semaines ; sans plateforme connue, seulement à partir de 20 votes |
| hh:50   | TMDB    | Dates des épisodes suivants, 12 saisons par passage |

Si une source est en panne, les données du passage précédent sont conservées. Les disponibilités par plateforme viennent de JustWatch, par TMDB : la mention en pied de message est **obligatoire**, ne pas la retirer. AniList, lu par l'application, est gratuit pour un usage non commercial, dans la limite de 30 requêtes par minute.

## Limites

- **Animes** : l'heure est celle de la diffusion d'origine ; la mise en ligne en France peut suivre de quelques minutes à quelques heures. Le catalogue AniList (application) n'est pas propre à la France.
- **Animes sur Discord** : ils viennent du PC relié. S'il reste éteint, les dates déjà reçues restent affichées, puis les animes s'épuisent au bout de deux à trois semaines.
- **Séries** : la date est celle de la diffusion d'origine ; une série américaine peut arriver le lendemain en France. La plateforme vient du catalogue actuel : une nouvelle saison peut arriver ailleurs que les précédentes.
- **Films** : « sortie numérique (VOD) » signifie qu'aucune plateforme d'abonnement n'est connue. La date d'arrivée sur une plateforme n'est pas toujours annoncée.
- Tous ceux qui voient le salon peuvent ouvrir le calendrier.
