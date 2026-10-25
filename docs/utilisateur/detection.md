# DÃ©tection du type de contenu par base distante (TMDB)

ParamÃ¨tres â€º **DÃ©tection**. Facultative : dÃ©sactivÃ©e par dÃ©faut, aucun accÃ¨s rÃ©seau tant qu'elle n'est pas activÃ©e **et** qu'une clÃ© API n'est pas enregistrÃ©e.

## Ã€ quoi Ã§a sert

Le type d'un fichier (film, sÃ©rie, animÃ©, film/sÃ©rie d'animation) est d'abord devinÃ© d'aprÃ¨s le nom, les pistes audio et la durÃ©e. Une base distante corrige les cas que ces indices ne trahissent pas : `Le.Roi.Lion.1994â€¦`, un animÃ© japonais en VF seule, un drama japonais en prise de vue rÃ©elle classÃ© Ã  tort comme animÃ©.

L'analyse d'un fichier n'attend jamais le rÃ©seau : le type affichÃ© peut changer quelques instants aprÃ¨s l'ajout, quand la rÃ©ponse arrive.

## RÃ©glages

- **Activation** : interrupteur gÃ©nÃ©ral, appliquÃ© immÃ©diatement.
- **ClÃ© API TMDB (v3)** : gratuite (compte sur themoviedb.org, ParamÃ¨tres â€º API). ChiffrÃ©e avec Windows (DPAPI), jamais exportÃ©e, jamais Ã©crite dans le journal. Boutons Enregistrer, Tester, Supprimer.
- **Cache** : nombre d'entrÃ©es, taille approximative (somme des textes stockÃ©s, pas la taille du fichier de base), durÃ©e de conservation (90 jours si trouvÃ©, 7 jours sinon), bouton **Vider le cache**. Vider le cache ne change pas le type des fichiers dÃ©jÃ  dÃ©tectÃ©s.
- **DonnÃ©es envoyÃ©es** : le titre nettoyÃ© et, si connue, l'annÃ©e. Rien d'autre.

## Marqueur dans le tableau

Ã€ droite du badge de type, un petit symbole indique d'oÃ¹ vient le type (l'infobulle le dÃ©taille) :

| Symbole | Sens |
|---|---|
| âœ“ | confirmÃ© par la base TMDB |
| âœŽ | corrigÃ© Ã  la main (clic droit â€º Type de contenu) |
| ? | non vÃ©rifiÃ© : la base est injoignable, le type vient de l'heuristique |

Aucun symbole = type dÃ©duit du nom et des pistes (cas normal).

## Fiche d'un fichier

Inspector â€º Infos â€º bloc **DÃ©tection** : type retenu, source, confiance, Å“uvre reconnue (lien vers sa fiche TMDB) et raisons de la dÃ©cision. Le clic droit sur un fichier affiche la mÃªme information sur une ligne.

- **Actualiser les mÃ©tadonnÃ©es** (Inspector ou menu) : relance la recherche sans lire le cache. Si le rÃ©seau est coupÃ©, l'ancienne entrÃ©e est conservÃ©e et servie comme Â« pÃ©rimÃ©e Â».
- **Revenir Ã  la dÃ©tection** : retire la correction manuelle (type et animation).
- Un fichier dÃ©jÃ  en file, en cours ou terminÃ© n'est jamais retypÃ© par l'arrivÃ©e tardive d'un verdict, et un nom de sortie modifiÃ© Ã  la main n'est jamais Ã©crasÃ©.

## Hors ligne et Ã©checs

RÃ©seau coupÃ©, clÃ© refusÃ©e ou limite de requÃªtes atteinte : le type vient de l'heuristique (comportement sans dÃ©tection distante), le symbole `?` s'affiche, et une nouvelle tentative a lieu Ã  la prochaine analyse ou via Â« Actualiser Â». Il n'y a pas de relance automatique en boucle. Une rÃ©ponse dÃ©jÃ  en cache sert tant qu'elle n'a pas expirÃ©, et en dernier recours mÃªme expirÃ©e.

## Mesurer la qualitÃ© de la dÃ©tection

Pour juger la dÃ©tection sur un lot rÃ©el : ParamÃ¨tres â€º DÃ©tection â€º **Mesure** â€º Copier le rapport (nom du fichier, type obtenu, source, confiance ; jamais le chemin), puis suivre `docs/dev/mesure-detection.md`. Le calcul du score se lance avec `npm run measure:score -- <rapport.md>`.

## Attribution

This product uses the TMDB API but is not endorsed or certified by TMDB.
Ce produit utilise l'API TMDB mais n'est ni approuvÃ© ni certifiÃ© par TMDB.

### Avant toute diffusion de l'application

Deux points ne sont **pas** rÃ©glÃ©s par le code et restent Ã  faire Ã  la main :

1. **Logo TMDB** : il n'est pas dans le dÃ©pÃ´t. TÃ©lÃ©charger le logo officiel depuis les ressources de marque TMDB, l'enregistrer dans `static/brand/tmdb.svg`, puis l'afficher dans `src/ui/setting/TmdbAttribution.svelte` (emplacement signalÃ© en commentaire). Relire les rÃ¨gles d'usage du logo (taille, position, couleurs). Sans ce fichier, seule la mention textuelle ci-dessus est affichÃ©e.
2. **DurÃ©e de conservation du cache** : les valeurs actuelles (90 jours si trouvÃ©, 7 jours sinon) sont des choix de conception. Les conditions d'utilisation de l'API TMDB n'ont pas Ã©tÃ© relues pour une Ã©ventuelle limite de conservation des donnÃ©es mises en cache ; Ã  vÃ©rifier sur la page officielle, puis ajuster les durÃ©es si besoin avant de distribuer.
