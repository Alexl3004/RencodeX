[← Documentation](../README.md)

# Sous-titres OpenSubtitles

RenCodeX peut chercher un sous-titre sur OpenSubtitles, le télécharger, le **caler** sur votre vidéo, l'**enregistrer** à côté du fichier ou l'**ajouter** comme piste externe. La fonction est facultative : sans clé API, rien n'est envoyé sur le réseau.

## 1. Obtenir une clé API

1. Créez un compte sur le site d'OpenSubtitles (gratuit).
2. Ouvrez la page « API consumers » de votre profil et créez une application.
3. Copiez la clé générée.

`[capture: page « API consumers » d'OpenSubtitles]`

## 2. Activer la recherche

**Paramètres › OpenSubtitles** : collez la clé, renseignez votre identifiant et votre mot de passe OpenSubtitles (nécessaires au téléchargement), puis cliquez sur **Tester la connexion**. La clé et le mot de passe sont chiffrés sur votre machine et ne sont jamais exportés.

`[capture: Paramètres › OpenSubtitles]`

## Menu Paramètres › OpenSubtitles ▸

Comme pour Détection et Bot Discord, « OpenSubtitles » est un sous-menu du menu Paramètres : il donne les actions courantes sans ouvrir la fenêtre.

- l'état (Activée, Incomplète ou Désactivée) et la case **Activer la recherche OpenSubtitles**, enregistrée tout de suite ;
- **Identifiants ▸** : présence de la clé API, identifiant, présence du mot de passe (jamais leur valeur), **Saisir / Modifier les identifiants…** (ouvre la fenêtre sur le groupe Identifiants, car il faut les taper) et **Tester la connexion** avec son résultat ;
- **Quota ▸** : téléchargements restants et **Actualiser le quota** (une requête réseau, seulement quand vous le demandez) ;
- **Langues préférées ▸** : une case par langue, enregistrée tout de suite, l'ordre de préférence rappelé et **Changer l'ordre…** (ouvre la fenêtre sur ce groupe) ;
- **Ouvrir OpenSubtitles…** : la fenêtre complète.

Une saisie en cours dans la fenêtre (clé, mot de passe, identifiant) n'est jamais effacée par une action du menu. **Supprimer les identifiants** n'y figure pas volontairement : cette action demande une confirmation et reste dans le pied de la fenêtre.

## 3. Rechercher un sous-titre

Sélectionnez un fichier, ouvrez l'onglet **Sous-titres** de l'inspecteur : la recherche utilise l'identifiant TMDB (si connu), l'empreinte du fichier, puis le titre. Les résultats indiquent la langue, le nombre de téléchargements et les mentions « forcé » / « malentendants ».

`[capture: onglet Sous-titres de l'inspecteur]`

## 4. Télécharger

Le téléchargement consomme **un crédit de votre quota quotidien** OpenSubtitles, même si le fichier se révèle inutilisable. Un sous-titre déjà téléchargé est relu depuis le cache disque, sans nouveau crédit.

## 5. Caler

Ouvrez la modale de calage depuis un résultat. Choisissez l'aperçu **Vidéo** (lecture dans la fenêtre) ou **Image** (image fixe à l'instant choisi).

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
- Le bouton du résultat devient **Reprendre le calage** : il rouvre la fenêtre là où vous l'aviez laissée (la lecture reprend à la même position).
- **Annuler** abandonne le calage (confirmation s'il y a des modifications) ; la prochaine ouverture repart de zéro. Un sous-titre **ajouté au fichier** consomme aussi la session.
- Les sessions vivent le temps de l'application (8 au maximum, les plus anciennes sont oubliées).

## 9. Limites

- **Quota** : partagé avec votre compte OpenSubtitles, remis à zéro chaque jour.
- **Codecs** : si la vidéo n'est pas lisible directement (HEVC, AC3, DTS…), RenCodeX génère trois extraits de contrôle (début, milieu, fin). La préparation commence dès l'ouverture de la modale et la lecture démarre dès le premier extrait (début) ; les deux autres arrivent en arrière-plan, un compteur « extraits prêts : n / 3 » s'affiche sous le lecteur. Aux ouvertures suivantes, le cache rend la lecture immédiate.
- **Cache** : les extraits convertis peuvent occuper plusieurs centaines de Mo ; videz-les dans Paramètres › OpenSubtitles.

Détails : [limitations](../limitations.md).
