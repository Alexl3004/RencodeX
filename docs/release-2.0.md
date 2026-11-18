# RenCodeX 2.0 — Studio

La 2.0 refait toute l'interface. Les fenêtres empilées laissent place à des espaces de travail affichés en place, à côté de la file. L'app gagne un mode clair, une revue avant encodage intégrée à la file, une vue Rendu qui suit le lot jusqu'à son bilan, et un Studio pour caler, découper et compléter chaque fichier en regardant la vidéo.

## Nouvelle interface

- **Espaces de travail** : Préréglages, Nommage, Statistiques, Paramètres et Aide s'ouvrent dans la fenêtre principale, au lieu de fenêtres séparées. Chaque espace se rouvre sur la dernière section consultée.
- **Mode clair**, en plus du mode sombre et du mode « Système » qui suit Windows. Dix thèmes intégrés, et prise en charge des thèmes tweakcn.
- **Vue grille** de la file d'attente, en cartes ou en vignettes, avec la taille des cases au choix. Les petites œuvres se placent côte à côte. Les noms trop longs sont coupés au milieu : l'épisode reste visible.
- **Menus contextuels partout** : fichiers, sélection multiple, en-têtes de groupe, zone vide de la file, pistes, chapitres, répliques, préréglages, historique des statistiques, dossiers récents, lecteur.
- **Sélection** par cases au survol et barre de sélection, au lieu du bouton « Sélection ». Tous les groupes se replient ou se déplient d'un clic.
- **Contrôles modernisés** :
  - nouveaux champs de recherche, menus et boîtes de dialogue ;
  - des listes déroulantes à la place des rangées de boutons pour les réglages ;
  - la console de logs flotte au-dessus de l'espace ouvert ;
  - barres de défilement aux couleurs du thème.

## File d'attente et inspecteur

- **Inspecteur à rail d'icônes** (Résumé, Détection, Pistes, Sortie, Vérification, Avancé), avec une même présentation pour tous les onglets. Sans fichier sélectionné, il montre les réglages qui s'appliqueront.
- **Fiche détaillée** d'un fichier, affichée à la place de la file et de l'inspecteur.
- **Onglet Analyse**, et recherche TMDB quand rien n'est reconnu. Double-clic pour copier le titre.
- **Résumé de la file** dans la colonne Vues : volume, durée, définitions et codecs.
- Sur les fichiers en attente, l'heure prévue de début d'encodage (« vers 23:16 »).

## Encodage

- **Revue avant encodage dans la file**, sans fenêtre :
  - le nom du fichier en titre, l'épisode en dessous ; les colonnes communes au lot restent fixes quand on décoche un fichier ;
  - les réglages du lot et ses options (sort des sources, synthèse, notifications Windows et Discord pour ce lot seulement) ;
  - des alertes qui montrent le fichier concerné quand on clique dessus ;
  - un indicateur pour chaque dossier de destination : il existe déjà, ou il sera créé. Un double-clic l'ouvre, ou le crée s'il est marqué « nouveau ».
  - le bouton « Lancer » est dans la barre du bas. Échap annule le lot, Ctrl+Entrée le lance. Une case du menu Encodage permet de ne plus afficher la revue.
- **Vue Rendu** pendant l'encodage, à la place de la file (bascule « File d'attente / Rendu ») :
  - le fichier en cours : image de la source à la position atteinte, avancement, temps restant, vitesse, taille estimée, heure de fin du lot, « Ignorer ce fichier » ;
  - la frise du lot et le tableau de tous ses fichiers ;
  - le bilan en direct à droite : terminés, espace gagné, sortie estimée, échecs.
  - Elle s'ouvre au lancement (réglable avec « Ouvrir au lancement »).
- **Bilan de fin de lot** : à la fin, la vue Rendu devient le bilan. Verdict, dossier de sortie, espace gagné, gain et durée ; frise et tableau des résultats, avec les fichiers à vérifier signalés ; actions « Ouvrir le dossier de sortie », « Réessayer les échecs », rapport de vérification, export CSV / JSON / HTML. Le bilan reste disponible jusqu'au lot suivant (bouton « Synthèse »).
- **Frise du lot** dans la barre du bas : un bloc par fichier, large selon son temps d'encodage, heures réelles et prévues, trait « maintenant ». Clic pour l'inspecteur, clic droit pour le menu du fichier.
- **Progression dans le titre de la fenêtre** (« 42 % · 12 min ») et anneau d'avancement sur le rail, visibles même quand l'app est réduite.
- **Menu d'un fichier** : « Encoder la sélection » et « Détecter ce fichier ».
- **Préréglages** : une bibliothèque avec un récapitulatif en tableau comparatif, l'édition sur place et la comparaison entre deux préréglages.
- **Attribution automatique** repensée, en liste et détail.
- **Règles audio** :
  - une liste de règles compacte, avec l'effet de chaque règle sur le fichier choisi, en tableau de pistes ;
  - les profils de contenu et les règles par source sont réunis dans une seule liste.
- **Vérification des encodages** : un tableau qui règle la sévérité de chaque critère (échec, avertissement, ignoré).

## Studio

Le Studio s'ouvre dans la fenêtre principale (menu d'un fichier, rail ou en-tête de l'inspecteur, touche T ou palette de commandes). La vignette du fichier s'affiche le temps que la vidéo charge. Il remplace les fenêtres de calage des sous-titres et d'édition des chapitres.

- **Audio et Sous-titres** : calage en regardant la vidéo, mesure par repères, sous-titre de référence ; répliques modifiables directement.
- **Chapitres** : modifiés sur la frise (débuts déplaçables), en liste ou au clavier (M, Maj+M, S, F2, Suppr), avec annuler / rétablir. Rien n'est écrit avant « Appliquer ».
- **Couper** : retirer des passages de la vidéo ; les sous-titres texte et les chapitres sont recalés.
- **Ajouter** : des pistes audio externes, intégrées à la sortie.
- **Lecteur** : image par image (Maj+← / →), J / K / L, boucle de 5 s, vitesses de lecture, menu contextuel.

## Pistes et sous-titres

- **Sous-titres externes** : calage, affichage dans l'Explorateur, copie du chemin, retrait.
- **Styles de sous-titres** modifiables, et un style par défaut appliqué à l'encodage.
- **Variantes régionales** des pistes audio et de sous-titres (fr-CA…), détectées et modifiables.
- **Lecteur intégré** à l'inspecteur, en petit format ou agrandi, avec le choix de la piste. Les barres de lecture et de volume sont plus fines et restent lisibles en mode clair.

## Nommage

- **Structure du nom** en blocs illustrés : glisser pour réordonner, « + » pour insérer, un clic pour les options du bloc. L'exemple est le fichier sélectionné dans la file.
- Pages réorganisées par sections. L'onglet Mise en forme tient sur un seul écran.
- Le modèle libre gagne des modificateurs (`{title:upper}`…), des blocs optionnels et de nouvelles variables.
- Nouvelles options de format.

## Paramètres

- Une **vue d'ensemble** montre l'état des services : FFmpeg, TMDB, OpenSubtitles, bot Discord, sauvegardes.
- Une **barre de catégories** rangées par famille, et **une page par catégorie** qui affiche toutes ses sections, avec un sommaire « Sur cette page ».
- **Bot Discord** : un bandeau d'état et trois sections.

## Statistiques et aide

- Statistiques d'encodage sur toute la hauteur, avec le détail d'une journée en infobulle et une courbe cumulée cliquable. Nouvelles pages Extraction et Historique ; les lignes de l'historique se suppriment, et les sessions sans gain (copies, remux) se masquent.
- Le journal des modifications montre une version à la fois, avec un sélecteur.
- « Vider la session » est aussi dans l'Aide.

## Corrections et confort

- La suppression de fichiers peut être annulée.
- Les modifications non enregistrées d'un préréglage sont signalées.
- La palette de commandes garde le libellé complet quand il contient des parenthèses.
