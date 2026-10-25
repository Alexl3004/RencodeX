# Détection du type de contenu par base distante (TMDB)

Paramètres › **Détection**. Facultative : désactivée par défaut, aucun accès réseau tant qu'elle n'est pas activée **et** qu'une clé API n'est pas enregistrée.

## À quoi ça sert

Le type d'un fichier (film, série, animé, film/série d'animation) est d'abord deviné d'après le nom, les pistes audio et la durée. Une base distante corrige les cas que ces indices ne trahissent pas : `Le.Roi.Lion.1994…`, un animé japonais en VF seule, un drama japonais en prise de vue réelle classé à tort comme animé.

L'analyse d'un fichier n'attend jamais le réseau : le type affiché peut changer quelques instants après l'ajout, quand la réponse arrive.

## Réglages

- **Activation** : interrupteur général, appliqué immédiatement.
- **Clé API TMDB (v3)** : gratuite (compte sur themoviedb.org, Paramètres › API). Chiffrée avec Windows (DPAPI), jamais exportée, jamais écrite dans le journal. Boutons Enregistrer, Tester, Supprimer.
- **Cache** : nombre d'entrées, taille approximative (somme des textes stockés, pas la taille du fichier de base), durée de conservation (90 jours si trouvé, 7 jours sinon), bouton **Vider le cache**. Vider le cache ne change pas le type des fichiers déjà détectés.
- **Données envoyées** : le titre nettoyé et, si connue, l'année. Rien d'autre.

## Marqueur dans le tableau

À droite du badge de type, un petit symbole indique d'où vient le type (l'infobulle le détaille) :

| Symbole | Sens |
|---|---|
| ✓ | confirmé par la base TMDB |
| ✎ | corrigé à la main (clic droit › Type de contenu) |
| ? | non vérifié : la base est injoignable, le type vient de l'heuristique |

Aucun symbole = type déduit du nom et des pistes (cas normal).

## Attribution

This product uses the TMDB API but is not endorsed or certified by TMDB.
Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.
