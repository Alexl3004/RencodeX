# RenCodeX 2.1 — Rendu et Studio unifié

La 2.1 prolonge la 2.0. Le Studio réunit maintenant le calage, les chapitres, les coupes et les pistes ajoutées. Une vue Rendu suit le lot pendant l'encodage jusqu'à son bilan. L'inspecteur passe à un rail d'icônes, et des menus contextuels apparaissent partout dans l'app.

## Encodage

- **Vue Rendu** pendant l'encodage, à la place de la file (bascule « File d'attente / Rendu ») :
  - le fichier en cours : image de la source à la position atteinte, avancement, temps restant, vitesse, taille estimée, heure de fin du lot, « Ignorer ce fichier » ;
  - la frise du lot et le tableau de tous ses fichiers ;
  - le bilan en direct à droite : fichiers terminés, espace gagné, sortie estimée, échecs.
  - Elle s'ouvre au lancement, réglable avec « Ouvrir au lancement ».
- **Bilan de fin de lot** : à la fin, la vue Rendu devient le bilan.
  - Il donne le verdict, le dossier de sortie, l'espace gagné, le gain et la durée.
  - Il montre la frise et le tableau des résultats, avec les fichiers à vérifier signalés.
  - Il propose des actions : ouvrir le dossier de sortie, réessayer les échecs, ouvrir le rapport de vérification, l'exporter en CSV, JSON ou HTML.
  - Il reste disponible jusqu'au lot suivant, avec le bouton « Synthèse ».
- **Frise du lot** dans la barre du bas, à la place de la barre segmentée :
  - un bloc par fichier, large selon son temps d'encodage ;
  - les heures réelles et prévues, et un trait « maintenant » ;
  - un clic ouvre l'inspecteur, un clic droit le menu du fichier.
- Les fichiers en attente affichent leur heure prévue de début (« vers 23:16 »).
- **Revue avant encodage** repensée :
  - le nom du fichier sert de titre, l'épisode est en dessous ;
  - les colonnes communes au lot ne bougent plus quand on décoche un fichier ;
  - la destination d'un fichier s'affiche quand elle diffère des autres ;
  - le bouton « Lancer » est dans la barre du bas.
- Anneau d'avancement de l'encodage sur le rail.

## Studio

Le Studio remplace les fenêtres de calage des sous-titres et d'édition des chapitres. On l'ouvre depuis le menu d'un fichier, le rail ou l'en-tête de l'inspecteur, la touche T ou la palette de commandes. La vignette du fichier s'affiche le temps que la vidéo charge.

- **Chapitres** : on les modifie sur la frise (en déplaçant leur début), dans la liste ou au clavier (M, Maj+M, S, F2, Suppr), avec annuler et rétablir. Rien n'est écrit avant « Appliquer ».
- **Couper** : retirer des passages de la vidéo. Les sous-titres texte et les chapitres sont recalés.
- **Ajouter** : des pistes audio externes, intégrées à la sortie.
- **Répliques** : menu contextuel (aller à, caler tout le sous-titre ici, début ou fin à la tête de lecture, scinder, fusionner, copier, supprimer).
- **Lecteur** : image par image (Maj+← / →), J / K / L, boucle de 5 s, menu contextuel.

## File d'attente et inspecteur

- **Inspecteur à rail d'icônes** (Résumé, Détection, Pistes, Sortie, Vérification, Avancé), avec la même présentation pour tous les onglets. Sans fichier sélectionné, il montre les réglages qui s'appliqueront.
- **Fiche détaillée** d'un fichier, affichée à la place de la file et de l'inspecteur.
- **Onglet Analyse**, et recherche TMDB quand rien n'est reconnu. Un double-clic copie le titre.
- **Grille** :
  - en cartes ou en vignettes, avec la taille des cases au choix ;
  - les noms trop longs sont coupés au milieu, pour que l'épisode reste visible.
- **Sélection** par des cases au survol et une barre de sélection, à la place du bouton « Sélection ».
- **Groupes** : on les replie ou déplie tous d'un clic, et « Vider le tableau » se trouve dans le menu « … ».
- **Résumé de la file** dans la colonne Vues : volume, durée, définitions et codecs.
- **Menus contextuels** :
  - fichiers, sélection multiple, en-têtes de groupe, zone vide de la file, pistes ;
  - chapitres, bibliothèque des préréglages, historique des statistiques ;
  - sous-titres externes, dossiers récents.

## Nommage, préréglages et statistiques

- **Structure du nom** en blocs illustrés : glisser pour réordonner, « + » pour insérer, un clic pour les options du bloc. L'exemple est le fichier sélectionné dans la file.
- **Préréglages** :
  - règles audio plus compactes, avec un aperçu en tableau de pistes ;
  - récapitulatif présenté comme un tableau comparatif.
- **Statistiques** :
  - le détail d'une journée en infobulle et une courbe cumulée cliquable ;
  - les lignes de l'historique se suppriment, et les sessions sans gain (copies, remux) se masquent.
- « Vider la session » est aussi dans l'Aide ; les barres de défilement suivent les couleurs du thème.

## Corrections

- Valider une commande de la palette avec Entrée n'agit plus sur le fichier sélectionné dans la file. Avant, cela pouvait le relancer à l'encodage.
- Les pastilles sur la vidéo et la frise de synchronisation sont lisibles en mode clair.
- Plusieurs espaces manquantes dans les libellés (« · modifié », temps du lecteur).
