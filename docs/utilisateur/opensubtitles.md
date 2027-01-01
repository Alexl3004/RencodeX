[← Documentation](../README.md)

# Sous-titres OpenSubtitles

RenCodeX peut chercher un sous-titre sur OpenSubtitles, le télécharger, le **caler** sur votre vidéo, l'**enregistrer** à côté du fichier ou l'**ajouter** comme piste externe. La fonction est facultative : sans clé API, rien n'est envoyé sur le réseau.

## 1. Obtenir une clé API

1. Créez un compte sur le site d'OpenSubtitles (gratuit).
2. Ouvrez la page « API consumers » de votre profil et créez une application.
3. Copiez la clé générée.

`[capture: page « API consumers » d'OpenSubtitles]`

## 2. Activer la recherche

**Paramètres › OpenSubtitles**, panneau **Compte** : collez la clé, renseignez votre identifiant et votre mot de passe OpenSubtitles (nécessaires au téléchargement), puis cliquez sur **Tester la connexion**, en haut de la page. Activez l'interrupteur du panneau **Recherche en ligne**, puis **Enregistrer** en bas de la page. La clé et le mot de passe sont chiffrés sur votre machine et ne sont jamais exportés.

Le panneau **Recherche en ligne** donne aussi les téléchargements restants, et le panneau **Langues** les langues demandées, avec leur ordre de préférence. L'en-tête dit si la recherche est active et ce qui manque sinon. La barre du bas indique si tout est enregistré ; **Annuler** revient aux réglages enregistrés.

`[capture: Paramètres › OpenSubtitles]`

## Menu Paramètres › OpenSubtitles ▸

Comme pour Détection et Bot Discord, « OpenSubtitles » est un sous-menu du menu Paramètres : il donne les actions courantes sans ouvrir la fenêtre.

- l'état (Activée, Incomplète ou Désactivée) et la case **Activer la recherche OpenSubtitles**, enregistrée tout de suite ;
- **Identifiants ▸** : présence de la clé API, identifiant, présence du mot de passe (jamais leur valeur), **Saisir / Modifier les identifiants…** (ouvre la page sur le panneau Compte, car il faut les taper) et **Tester la connexion** avec son résultat ;
- **Quota ▸** : téléchargements restants et **Actualiser le quota** (une requête réseau, seulement quand vous le demandez) ;
- **Langues préférées ▸** : une case par langue, enregistrée tout de suite, l'ordre de préférence rappelé et **Changer l'ordre…** (ouvre la page sur le panneau Langues) ;
- **Ouvrir OpenSubtitles…** : la fenêtre complète.

Une saisie en cours dans la fenêtre (clé, mot de passe, identifiant) n'est jamais effacée par une action du menu. **Supprimer les identifiants** n'y figure pas volontairement : cette action demande une confirmation et reste dans le panneau Compte.

## 3. Rechercher des sous-titres

Sélectionnez un ou plusieurs fichiers, puis cliquez sur **Rechercher…** dans l'onglet **Sous-titres** de l'inspecteur, ou passez par le clic droit sur les fichiers. Une fenêtre s'ouvre et la recherche part aussitôt. Chercher ne consomme pas de quota.

`[capture: fenêtre Rechercher des sous-titres]`

**Corriger la recherche**

- **Changer l'œuvre…** cherche une autre œuvre sur TMDB : titre, identifiant ou lien. Ce choix ne sert qu'aux sous-titres, la détection du fichier ne change pas. Il s'applique à tous les fichiers de la même œuvre.
- **Saison** et **Épisode** se modifient directement. Avec plusieurs fichiers, un bouton propose ensuite la même correction aux autres.
- Tant que l'œuvre ou la saison manque, la recherche se fait avec le nom du fichier : elle est moins fiable, et aucun résultat n'est choisi d'avance.

**Lire les résultats**

| Mention | Ce qu'elle veut dire |
| --- | --- |
| Même fichier | L'empreinte est identique : le sous-titre a été fait pour cette vidéo |
| Bon épisode, Bon film | L'œuvre et l'épisode correspondent, mais la version peut différer |
| À vérifier | Rien ne le prouve ; l'œuvre trouvée est indiquée quand elle est connue |

Le résultat choisi affiche aussi sa cadence. Si elle diffère de celle de la vidéo, un décalage est probable. Les traductions automatiques sont masquées au départ.

**Plusieurs fichiers** : la liste de gauche montre le sous-titre proposé pour chacun. Un fichier qui contient déjà la langue voulue est laissé de côté, sauf si vous choisissez un résultat. « Rien pour É05 » retire une proposition.

## 4. Ajouter

**Ajouter** télécharge les sous-titres choisis et les joint à leurs fichiers, un par fichier, sans calage. Rien n'est téléchargé avant. Le bas de la fenêtre annonce le coût : chaque téléchargement prend **un crédit de votre quota quotidien** OpenSubtitles, même si le fichier se révèle inutilisable. Un sous-titre déjà téléchargé est relu depuis le cache disque, sans nouveau crédit.

Si le quota ne suffit pas, les premiers fichiers sont servis et les autres restent à faire. **Arrêter** s'arrête après le téléchargement en cours.

Le détail du sous-titre choisi s'affiche à droite : épisode, cadence, origine et note. **Prévisualiser et caler…** ouvre ce sous-titre sur la vidéo avant de l'ajouter ; pour une saison, la fenêtre se ferme, mais les sous-titres choisis pour les autres épisodes sont retrouvés en la rouvrant avec les mêmes fichiers. **Enregistrer sous…** en garde une copie sur le disque. Ces deux actions téléchargent aussi le sous-titre.

## 5. Caler

**Prévisualiser et caler…**, depuis la recherche, ouvre le sous-titre dans le [Studio](interface.md#studio), par-dessus la vidéo.

- **Décalage** : la bande à gauche de la frise avance ou recule tout le sous-titre (±10 minutes).
- **Sur une réplique** : choisissez une réplique, placez la vidéo sur l'image où elle doit apparaître, puis « Caler tout ici ».
- **Deux points** : ouvrez « Caler », indiquez deux répliques éloignées et leurs vrais instants ; RenCodeX calcule décalage **et** échelle (utile quand la dérive augmente au fil du film).
- **Cadence** : dans « Caler », pour les conversions classiques (23,976 ↔ 25 i/s…).

## 6. Enregistrer

« **Appliquer** » demande la langue, le titre et le dossier, puis écrit le sous-titre calé (UTF-8) et l'ajoute au fichier. `Ctrl+S` l'enregistre sans l'ajouter.

| Destination | Résultat |
| --- | --- |
| À côté de la vidéo (défaut) | `Film.fre.srt` dans le dossier de la vidéo |
| Dossier de sortie | `<nom de sortie>.fre.srt` dans le dossier de sortie configuré (option absente s'il n'y en a pas) |
| Choisir un dossier… | `<nom de sortie>.fre.srt` dans le dossier choisi |

Le nom suit celui de l'extraction : `<nom>.<langue>[.forced][.sdh].srt`. Si le fichier existe, RenCodeX demande « **Remplacer** » ou « **Garder les deux** » (le nouveau fichier devient `Film.fre.2.srt`).

Le sous-titre ajouté devient une piste externe de la vidéo, intégrée à l'encodage (voir [encodage](encodage.md)).

## 7. Raccourcis

| Touche | Action |
| --- | --- |
| Espace | Lecture / pause de la vidéo |
| ← / → | −5 s / +5 s |
| Maj+← / Maj+→ | Décalage −100 ms / +100 ms |
| Ctrl+← / Ctrl+→ | Décalage −1 s / +1 s |
| Ctrl+S | Enregistrer sans ajouter |
| Ctrl+Entrée | Appliquer |
| Ctrl+Z / Ctrl+Y | Annuler / rétablir |

Ils sont modifiables dans **Paramètres › Raccourcis** (groupe « Sous-titres (modale) ») et n'agissent que dans le Studio. Dans un champ de saisie, les flèches et Espace restent au champ.

## Fermer et reprendre le calage

- **Échap** ou **File d'attente** ferment le Studio **sans rien perdre** : décalage, échelle, répliques modifiées et position de lecture sont conservés tant que l'application reste ouverte.
- Dans la recherche, le bouton devient **Reprendre le calage**.
- **Annuler** abandonne les modifications, après confirmation.

## 8. Limites

- **Quota** : partagé avec votre compte OpenSubtitles, remis à zéro chaque jour.
- **Codecs** : si la vidéo n'est pas lisible directement (HEVC, AC3, DTS…), RenCodeX génère trois extraits de contrôle (début, milieu, fin). La préparation commence dès l'ouverture du Studio et la lecture démarre dès le premier extrait (début) ; les deux autres arrivent en arrière-plan, un compteur « extraits prêts : n / 3 » s'affiche sous le lecteur. Aux ouvertures suivantes, le cache rend la lecture immédiate.
- **Cache** : les extraits convertis peuvent occuper plusieurs centaines de Mo ; videz-les dans Paramètres › OpenSubtitles.

Détails : [limitations](../limitations.md).
