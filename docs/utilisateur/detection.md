# Détection du type de contenu par base distante (TMDB)

Paramètres › **Détection**. Facultative : désactivée par défaut, aucun accès réseau tant qu'elle n'est pas activée **et** qu'une clé API n'est pas enregistrée.

## À quoi ça sert

Le type d'un fichier (film, série, animé, film/série d'animation) est d'abord deviné d'après le nom, les pistes audio et la durée. Une base distante corrige les cas que ces indices ne trahissent pas : `Le.Roi.Lion.1994…`, un animé japonais en VF seule, un drama japonais en prise de vue réelle classé à tort comme animé.

L'analyse d'un fichier n'attend jamais le réseau : le type affiché peut changer quelques instants après l'ajout, quand la réponse arrive.

## Activation pas à pas

1. **Obtenir une clé TMDB** (voir la section suivante).
2. Ouvrir Paramètres › **Détection**. `[capture: onglet Détection]`
3. Dans le panneau **Clé TMDB**, coller la clé dans le champ **Clé API TMDB (v3)**, puis **Enregistrer**. `[capture: clé enregistrée]`
4. Cliquer **Tester la connexion**, en haut de la page : un message confirme que la clé est acceptée. `[capture: test réussi]`
5. Activer l'interrupteur du panneau **Reconnaissance des titres**. Le réglage est appliqué immédiatement. `[capture: activation]`

La recherche part ensuite à chaque ajout de fichiers. Activer la détection **ne relance pas** la recherche sur les fichiers déjà dans la liste : elle les rattrape au prochain ajout de fichiers, à la reprise de session, ou fichier par fichier via **Choisir l'œuvre…**.

## Obtenir une clé TMDB gratuite

1. Créer un compte sur [themoviedb.org](https://www.themoviedb.org) et confirmer l'adresse e-mail.
2. Ouvrir Paramètres › **API** de votre compte et demander une clé (usage personnel / non commercial).
3. Remplir le formulaire demandé par TMDB (nom et description de l'application, usage personnel).
4. Copier la **clé API (v3)** — pas le « jeton d'accès en lecture » (v4) — et la coller dans RenCodeX.

La clé est chiffrée avec Windows (DPAPI), jamais exportée, jamais écrite dans le journal.

## Ce qui est envoyé, ce qui ne l'est pas

| Envoyé à TMDB | Jamais envoyé |
|---|---|
| Le **titre nettoyé** (normalisé) et, si connue, l'**année** | Chemins et noms de dossiers |
| Le type supposé (film ou série) quand il est connu | Nom de fichier complet |
| | Contenu, pistes, codecs, durée, taille, résolution |

Aucune donnée technique sur vos fichiers ne quitte la machine. Un même titre n'est demandé qu'une fois par lot (24 épisodes d'une série = une recherche).

### Titres alternatifs

Un titre de fichier en anglais peut différer du titre affiché par TMDB (par exemple `So.Whats.Wrong.with.Getting.Reborn.as.a.Goblin` pour l'œuvre listée « Reborn Goblin »). Quand ni le titre traduit ni le titre original ne correspondent, RenCodeX demande à TMDB les **titres alternatifs** des 3 premiers résultats (requête sur l'identifiant de l'œuvre, aucun titre de fichier envoyé) et les compare aussi. Ces titres sont conservés dans le cache avec le reste de la réponse. L'apostrophe est ignorée dans les contractions anglaises : `What's` et `Whats` sont le même titre.

## Menu Paramètres › Détection ▸

Comme pour Bot Discord, « Détection » est un sous-menu du menu Paramètres. Il donne les actions rapides sans ouvrir la fenêtre :

- l'état (Activée, Sans clé ou Désactivée) et la case **Détecter le type avec TMDB** ;
- la clé API : **Saisir / Modifier la clé…** (ouvre la fenêtre sur la ligne de la clé, car il faut la taper), **Tester la connexion** (avec son résultat) et **Supprimer la clé** ;
- le cache : nombre d'entrées, taille, **Vider le cache** (avec confirmation) ;
- l'historique : résumé de la session et **Effacer l'historique** ;
- **Copier le rapport de détection** ;
- **Ouvrir Détection…** : la page complète, en trois onglets : **Vue d'ensemble**, **Recherches gardées** et **Requêtes**.

## Historique des requêtes

L'onglet **Requêtes** de la page liste les 100 dernières requêtes envoyées à TMDB depuis le lancement de l'application : heure, titre envoyé, demande (recherche ou actualisation), origine de la réponse (TMDB, cache, cache périmé) et ce qui a été trouvé (l'œuvre reconnue, sinon la raison : ambigu, introuvable, injoignable, erreur). Une ligne par titre distinct : 24 épisodes d'une même série n'en font qu'une, avec le nombre de fichiers.

Utile pour diagnostiquer une clé refusée, un réseau coupé ou un titre qui ne se rapproche de rien. L'historique reste en mémoire : il n'est jamais écrit sur le disque, disparaît à la fermeture de l'application, et ne contient aucun chemin. Le bouton **Effacer** le vide. Pour une seule œuvre, l'onglet **Détection** de l'inspecteur, « Détails de la recherche », montre aussi le titre envoyé et la réponse.

## Réglages

L'en-tête dit si la détection est active, ce qui manque sinon, et permet de tester la connexion. L'onglet **Vue d'ensemble** réunit l'interrupteur, la clé, les 5 dernières requêtes et le résumé des recherches gardées. Les deux autres onglets montrent les listes complètes.

- **Reconnaissance des titres** : interrupteur général, appliqué immédiatement.
- **Clé TMDB** : champ **Clé API TMDB (v3)**, boutons Enregistrer et Supprimer. **Tester la connexion** est dans l'en-tête, où s'affiche le résultat.
- **Recherches gardées** (le cache) : nombre d'entrées, taille approximative (somme des textes stockés, pas la taille du fichier de base), et la liste des titres déjà cherchés, de la plus récente à la plus ancienne recherche : œuvre trouvée (la première proposée par TMDB, pas forcément celle retenue pour un fichier), type, date et fin de conservation. La liste se filtre par titre ou par résultat (**Trouvées**, **Rien trouvé**). La croix supprime une recherche ; les cases (Maj+clic pour une plage, Ctrl+A pour toute la liste affichée) puis **Supprimer** ou Suppr en suppriment plusieurs ; **Tout vider** les supprime toutes, même masquées par le filtre. Une confirmation est toujours demandée avant de supprimer. Le bouton à côté de la croix ouvre l'œuvre sur TMDB dans le navigateur, ou y cherche le titre quand rien n'a été trouvé ; le clic droit sur une ligne propose aussi de copier le titre, de cocher et de supprimer. Un titre supprimé est redemandé à TMDB la prochaine fois. Supprimer une recherche ne change pas le type des fichiers déjà détectés.
- **Requêtes** : l'historique de la session et le bouton **Copier le rapport de détection**.

## Cache

Les réponses sont conservées dans la base locale pour éviter de redemander le même titre :

| Réponse | Durée de conservation |
|---|---|
| Titre **trouvé** | **90 jours** |
| Titre **introuvable** | **7 jours** |
| Entrée expirée et réseau coupé | servie quand même, marquée **périmée** (`stale`) en dernier recours |

Une erreur réseau n'est jamais écrite dans le cache. Le cache est limité à 5 000 lignes (les moins récemment utilisées partent en premier) et n'est jamais exporté avec la configuration.

## Marqueur dans le tableau

À droite du badge de type, un petit symbole indique d'où vient le type (l'infobulle le détaille) :

| Symbole | Sens |
|---|---|
| ✓ | confirmé par la base TMDB |
| ✎ | corrigé à la main |
| ? | non vérifié : la base est injoignable, le type vient de l'heuristique |

Aucun symbole = type déduit du nom et des pistes (cas normal).

## Priorité de décision

1. **Correction manuelle**, toujours prioritaire ;
2. **base TMDB, correspondance exacte** : décisive ;
3. **base TMDB, correspondance proche** : pèse ±4 dans le score d'animation et sert de garde-fou, jamais de preuve seule ;
4. **heuristique** (nom, pistes, durée) dans tous les autres cas, et quand la base ne répond pas.

## Corriger à la main

- **Clic droit › Type de contenu** : choisir Film, Série, Animé, ou forcer animation / prise de vue réelle. Le préréglage automatique est recalculé ; un préréglage choisi à la main n'est jamais touché.
- **Inspecteur › Détection › Revenir à la détection** (ou la même entrée du menu) : retire la correction manuelle (type et animation) et rend la main à la base puis à l'heuristique.

## Vidéos personnelles

Une vidéo de téléphone ou d'appareil photo (`20180117_212240.mp4`, `vacances été 2024.mp4`…) reçoit le type **Vidéo personnelle** : elle garde son nom d'origine, n'est pas cherchée sur TMDB et n'est pas rangée dans la bibliothèque. Le type se change par fichier dans l'inspecteur ou au clic droit ; « Auto » rétablit la détection.

## Choisir l'œuvre

Rien n'est associé à vos fichiers sans votre validation. La fenêtre **Choisir l'œuvre** s'ouvre depuis Inspector › **Détection** (**Vérifier ou changer…** ou **Choisir l'œuvre…**) ou par un clic droit sur un fichier.

- **Recherche** : le titre lu dans le nom du fichier est déjà saisi. Le champ accepte aussi un identifiant ou un lien TMDB. Le filtre limite aux séries ou aux films.
- **Résultats** : toutes les fiches proposées par TMDB, le même titre d'abord, avec affiche, année et langue d'origine ; le résumé est à droite. « Fiche actuelle » signale celle déjà associée.
- **Valider** : la fiche est associée aux fichiers indiqués sur le bouton. **Annuler**, `Échap` ou la croix ne changent rien. Au clavier : `↑` `↓` pour parcourir, `Entrée` pour valider.
- **Plusieurs œuvres sélectionnées** : elles sont proposées l'une après l'autre. **Passer** laisse la première telle quelle ; la case **La même œuvre pour les N fichiers restants** les associe toutes à la même fiche.

Quand l'œuvre n'est pas reconnue, ou reste incertaine, l'inspecteur propose directement les trois fiches les plus proches. **Ignorer** les masque pour ce fichier. Cette recherche automatique n'a lieu que si la détection est active.

Même avec la détection **désactivée**, la fenêtre permet d'interroger TMDB pour les fichiers choisis : seul le titre cherché est envoyé, et l'interrupteur reste coupé. Il faut une **clé API enregistrée**. Un fichier en file, en cours d'encodage ou terminé ne peut pas être modifié.

## Détection désactivée : le cache

Paramètres › Détection › **Utiliser les recherches gardées même si la détection est désactivée** (activé par défaut) : détection coupée, les séries et films déjà identifiés (présents dans le cache local) sont quand même reconnus à l'ouverture d'un nouveau fichier, sans aucun accès réseau. Les titres jamais identifiés restent sans verdict. Décochée, la détection coupée ne fait plus rien du tout.

## Fiche d'un fichier

Inspecteur › **Détection** : l'œuvre reconnue (affiche, épisode, « Voir sur TMDB »), puis le type, modifiable, avec sa raison en une phrase. « Détails de la recherche », replié, donne le titre lu, la demande envoyée, la réponse et le calcul du type. Avec plusieurs fichiers : une ligne par œuvre, celles à vérifier d'abord ; un clic ouvre la fenêtre de choix. Une œuvre que vous avez choisie est marquée « Validée par vous » jusqu'à la fermeture de l'application. Le clic droit sur un fichier affiche la même information sur une ligne.

Un fichier déjà en file, en cours ou terminé n'est jamais retypé par l'arrivée tardive d'un verdict, et un nom de sortie modifié à la main n'est jamais écrasé.

## Relancer la détection

Quand TMDB n'a pas répondu (symbole `?`), l'inspecteur affiche **Relancer la détection** : la recherche automatique reprend pour ces fichiers, en ignorant le cache.

## Hors ligne et échecs

Réseau coupé, clé refusée ou limite de requêtes atteinte : le type vient de l'heuristique (comportement sans détection distante), le symbole `?` s'affiche, et une nouvelle tentative a lieu au prochain ajout de fichiers ou via **Relancer la détection**. Il n'y a pas de relance automatique en boucle. Une réponse déjà en cache sert tant qu'elle n'a pas expiré, et en dernier recours même expirée.

## Limites connues

- **Films sans `origin_country` chez TMDB** : l'origine japonaise est alors déduite de la seule langue originale (`original_language`), ce qui est moins fiable.
- **Titres très traduits** (romaji, titres alternatifs) : la base peut ne proposer qu'une correspondance « proche », qui ne suffit pas à elle seule ; l'heuristique tranche alors.
- **Nombreux homonymes** (plus de 8 œuvres de même titre) : la réponse est mise en cache avec une clé qui inclut l'année, pour ne pas mélanger des œuvres différentes.
- **Une seule base** : AniList n'est pas intégrée. Décision fondée sur une mesure : 41 fichiers réels corrects sur 41 (100 %) avec TMDB seule, le 25 octobre 2026. Elle sera réévaluée si une nouvelle mesure (50 fichiers ou plus) montre plus de 5 erreurs.

## Mesurer la qualité de la détection

Pour juger la détection sur un lot réel : Paramètres › Détection › Requêtes › **Copier le rapport de détection** (nom du fichier, type obtenu, source, confiance ; jamais le chemin), puis suivre [`docs/dev/mesure-detection.md`](../dev/mesure-detection.md). Le calcul du score se lance avec `npm run measure:score -- <rapport.md>`.

## Attribution

This product uses the TMDB API but is not endorsed or certified by TMDB.

Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.

Cette mention s'affiche dans Paramètres › Détection et dans Aide › À propos.

### Avant toute diffusion de l'application

Deux points ne sont **pas** réglés par le code et restent à faire à la main :

1. **Logo TMDB** : il n'est pas dans le dépôt. Télécharger le logo officiel depuis les ressources de marque TMDB, l'enregistrer dans `static/brand/tmdb.svg` (**à déposer manuellement avant distribution**), puis l'afficher dans `src/ui/setting/TmdbAttribution.svelte` (emplacement signalé en commentaire). Relire les règles d'usage du logo (taille, position, couleurs). Tant que ce fichier est absent, la mention textuelle ci-dessus s'affiche seule : l'application fonctionne normalement.
2. **Durée de conservation du cache** : les valeurs actuelles (90 jours si trouvé, 7 jours sinon) sont acceptées comme choix de conception, mais les conditions d'utilisation de l'API TMDB n'ont pas été relues pour une éventuelle limite de conservation des données mises en cache ⚠️. À vérifier sur la page officielle, puis ajuster les durées si besoin avant de distribuer.
