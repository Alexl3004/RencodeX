[← Documentation](../README.md)

# Sous-titres OpenSubtitles

RenCodeX peut chercher un sous-titre sur OpenSubtitles, le télécharger, le **caler** sur votre vidéo, l'**enregistrer** à côté du fichier ou l'**ajouter** comme piste externe. La fonction est facultative : sans clé API, rien n'est envoyé sur le réseau.

## 1. Obtenir une clé API

1. Créez un compte sur le site d'OpenSubtitles (gratuit).
2. Ouvrez la page « API consumers » de votre profil et créez une application.
3. Copiez la clé générée.

`[capture: page « API consumers » d'OpenSubtitles]`

## 2. Activer la recherche

**Paramètres › OpenSubtitles**, case **Compte** : collez la clé, renseignez votre identifiant et votre mot de passe OpenSubtitles (nécessaires au téléchargement), puis cliquez sur **Tester la connexion**. Dans la case **Recherche**, activez **Chercher des sous-titres sur OpenSubtitles**, puis **Enregistrer** en bas de la page. La clé et le mot de passe sont chiffrés sur votre machine et ne sont jamais exportés.

Les deux autres cases donnent le **Quota** (téléchargements restants) et les **Langues** demandées, avec leur ordre de préférence. La barre du bas indique si tout est enregistré ; **Annuler** revient aux réglages enregistrés.

`[capture: Paramètres › OpenSubtitles]`

## Menu Paramètres › OpenSubtitles ▸

Comme pour Détection et Bot Discord, « OpenSubtitles » est un sous-menu du menu Paramètres : il donne les actions courantes sans ouvrir la fenêtre.

- l'état (Activée, Incomplète ou Désactivée) et la case **Activer la recherche OpenSubtitles**, enregistrée tout de suite ;
- **Identifiants ▸** : présence de la clé API, identifiant, présence du mot de passe (jamais leur valeur), **Saisir / Modifier les identifiants…** (ouvre la page sur la case Compte, car il faut les taper) et **Tester la connexion** avec son résultat ;
- **Quota ▸** : téléchargements restants et **Actualiser le quota** (une requête réseau, seulement quand vous le demandez) ;
- **Langues préférées ▸** : une case par langue, enregistrée tout de suite, l'ordre de préférence rappelé et **Changer l'ordre…** (ouvre la page sur la case Langues) ;
- **Ouvrir OpenSubtitles…** : la fenêtre complète.

Une saisie en cours dans la fenêtre (clé, mot de passe, identifiant) n'est jamais effacée par une action du menu. **Supprimer les identifiants** n'y figure pas volontairement : cette action demande une confirmation et reste dans la case Compte.

## 3. Rechercher des sous-titres

Sélectionnez un ou plusieurs fichiers, puis cliquez sur **Rechercher…** dans l'onglet **Sous-titres** de l'inspecteur, ou passez par le clic droit sur les fichiers. Une fenêtre s'ouvre et la recherche part aussitôt. Chercher ne consomme pas de quota.

`[capture: fenêtre Rechercher des sous-titres]`

**Corriger la recherche**

- **Changer…** cherche une autre œuvre sur TMDB : titre, identifiant ou lien. Ce choix ne sert qu'aux sous-titres, la détection du fichier ne change pas. Il s'applique à tous les fichiers de la même œuvre.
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

Pour un seul fichier, **Prévisualiser et caler…** ouvre le sous-titre sur la vidéo avant de l'ajouter. **Enregistrer sous…**, sous le résultat choisi, en garde une copie sur le disque. Ces deux actions téléchargent aussi le sous-titre.

## 5. Caler

Ouvrez la fenêtre de calage avec **Prévisualiser et caler…**, depuis la recherche d'un seul fichier. Choisissez l'aperçu **Vidéo** (lecture dans la fenêtre) ou **Image** (image fixe à l'instant choisi).

- **Décalage global** : avancer ou reculer tout le sous-titre (±10 minutes).
- **Sur une réplique** : sélectionnez une réplique, placez la vidéo sur l'image où elle doit apparaître, puis « Caler sur cette réplique ».
- **Deux points** : indiquez deux répliques et leurs vrais instants ; RenCodeX calcule décalage **et** échelle (utile quand la dérive augmente au fil du film).
- **Cadence** : presets pour les conversions classiques (23,976 ↔ 25 i/s…).

`[capture: modale de calage]`

## 6. Enregistrer

« **Enregistrer** » écrit le sous-titre calé en `.srt` (UTF-8). Choisissez la destination avec le sélecteur « Dossier d'enregistrement » :

| Destination | Résultat |
| --- | --- |
| À côté de la vidéo (défaut) | `Film.fre.srt` dans le dossier de la vidéo |
| Dossier de sortie | `<nom de sortie>.fre.srt` dans le dossier de sortie configuré (option absente s'il n'y en a pas) |
| Choisir un dossier… | `<nom de sortie>.fre.srt` dans le dossier choisi |

Le nom suit celui de l'extraction : `<nom>.<langue>[.forced][.sdh].srt`. Si le fichier existe, RenCodeX demande « **Remplacer** » ou « **Garder les deux** » (le nouveau fichier devient `Film.fre.2.srt`). La modale reste ouverte ; la confirmation propose « Afficher dans l'Explorateur ».

## 7. Ajouter au fichier

« **Ajouter au fichier** » ajoute le sous-titre comme piste externe de la vidéo, avec le décalage choisi, pour qu'il soit intégré à l'encodage (voir [encodage](encodage.md)). Un calage avec échelle (deux points, cadence) ne s'exprime pas en simple décalage : enregistrez-le d'abord.

## 8. Raccourcis (modale ouverte)

| Touche | Action |
| --- | --- |
| Espace | Lecture / pause de la vidéo |
| ← / → | −5 s / +5 s |
| Maj+← / Maj+→ | Décalage −100 ms / +100 ms |
| Ctrl+← / Ctrl+→ | Décalage −1 s / +1 s |
| Ctrl+S | Enregistrer |
| Ctrl+Entrée | Ajouter au fichier |

Ils sont modifiables dans **Paramètres › Raccourcis** (groupe « Sous-titres (modale) ») et n'agissent que tant que la modale est ouverte. Dans un champ de saisie, les flèches et Espace restent au champ.

## Fermer et rouvrir la fenêtre de calage

La fenêtre de calage est **non modale** : elle se déplace et l'application derrière reste utilisable (liste des fichiers, onglet Pistes…). Les raccourcis de la fenêtre ne s'appliquent que lorsque le focus est dedans.

- **×** ou **Échap** ferment la fenêtre **sans rien perdre** : décalage, échelle, position de lecture, réglages d'affichage et champs du pied (langue, titre, drapeaux, destination) sont conservés.
- Dans la recherche, le bouton devient **Reprendre le calage** : il rouvre la fenêtre là où vous l'aviez laissée (la lecture reprend à la même position).
- **Annuler** abandonne le calage (confirmation s'il y a des modifications) ; la prochaine ouverture repart de zéro. Un sous-titre **ajouté au fichier** consomme aussi la session.
- Les sessions vivent le temps de l'application (8 au maximum, les plus anciennes sont oubliées).

## 9. Limites

- **Quota** : partagé avec votre compte OpenSubtitles, remis à zéro chaque jour.
- **Codecs** : si la vidéo n'est pas lisible directement (HEVC, AC3, DTS…), RenCodeX génère trois extraits de contrôle (début, milieu, fin). La préparation commence dès l'ouverture de la modale et la lecture démarre dès le premier extrait (début) ; les deux autres arrivent en arrière-plan, un compteur « extraits prêts : n / 3 » s'affiche sous le lecteur. Aux ouvertures suivantes, le cache rend la lecture immédiate.
- **Cache** : les extraits convertis peuvent occuper plusieurs centaines de Mo ; videz-les dans Paramètres › OpenSubtitles.

Détails : [limitations](../limitations.md).
