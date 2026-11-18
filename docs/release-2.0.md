# RenCodeX 2.0 — Studio

La 2.0 refait toute l'interface. Les fenêtres empilées laissent place à des espaces de travail affichés en place, à côté de la file. L'app gagne un mode clair, une revue avant encodage intégrée à la file et un studio de synchronisation des sous-titres.

## Nouvelle interface

- **Espaces de travail** : Préréglages, Nommage, Statistiques, Paramètres et Aide s'ouvrent dans la fenêtre principale, au lieu de fenêtres séparées. Chaque espace se rouvre sur la dernière section consultée.
- **Mode clair**, en plus du mode sombre et du mode « Système » qui suit Windows. Dix thèmes intégrés, et prise en charge des thèmes tweakcn.
- **Vue grille** de la file d'attente. Les petites œuvres se placent côte à côte.
- **Contrôles modernisés** :
  - nouveaux champs de recherche, menus et boîtes de dialogue ;
  - des listes déroulantes à la place des rangées de boutons pour les réglages ;
  - la console de logs flotte au-dessus de l'espace ouvert.

## Encodage

- **Revue avant encodage dans la file**, sans fenêtre :
  - les réglages du lot et ses options (sort des sources, synthèse, notifications Windows et Discord pour ce lot seulement) ;
  - des alertes qui montrent le fichier concerné quand on clique dessus ;
  - un indicateur pour chaque dossier de destination : il existe déjà, ou il sera créé. Un double-clic l'ouvre, ou le crée s'il est marqué « nouveau ».
  - Échap annule le lot, Ctrl+Entrée le lance. Une case du menu Encodage permet de ne plus afficher la revue.
- **Progression dans le titre de la fenêtre** (« 42 % · 12 min »), visible même quand l'app est réduite.
- **Menu d'un fichier** : « Encoder la sélection » et « Détecter ce fichier ».
- **Préréglages** : une bibliothèque avec un onglet récapitulatif, l'édition sur place et la comparaison entre deux préréglages.
- **Attribution automatique** repensée, en liste et détail.
- **Règles audio** :
  - une liste de règles, avec l'effet de chaque règle sur le fichier choisi ;
  - les profils de contenu et les règles par source sont réunis dans une seule liste.
- **Vérification des encodages** : un tableau qui règle la sévérité de chaque critère (échec, avertissement, ignoré).

## Pistes et sous-titres

- **Studio de synchronisation** dans la fenêtre principale. L'aperçu se lance à la demande depuis n'importe quel moment, et les répliques se modifient directement.
- **Styles de sous-titres** modifiables, et un style par défaut appliqué à l'encodage.
- **Variantes régionales** des pistes audio et de sous-titres (fr-CA…), détectées et modifiables.
- **Lecteur intégré** à l'inspecteur, en petit format ou agrandi, avec le choix de la piste. Les barres de lecture et de volume sont plus fines et restent lisibles en mode clair.

## Nommage

- Pages réorganisées par sections. L'onglet Mise en forme tient sur un seul écran.
- Le modèle libre gagne des modificateurs (`{title:upper}`…), des blocs optionnels et de nouvelles variables.
- Nouvelles options de format.

## Paramètres

- Une **vue d'ensemble** montre l'état des services : FFmpeg, TMDB, OpenSubtitles, bot Discord, sauvegardes.
- Une **barre de catégories** rangées par famille, et **une page par catégorie** qui affiche toutes ses sections, avec un sommaire « Sur cette page ».
- **Bot Discord** : un bandeau d'état et trois sections.

## Statistiques et aide

- Statistiques d'encodage sur toute la hauteur, avec le détail d'une journée dans une fenêtre flottante. Nouvelles pages Extraction et Historique.
- Le journal des modifications montre une version à la fois, avec un sélecteur.

## Corrections et confort

- La suppression de fichiers peut être annulée.
- Les modifications non enregistrées d'un préréglage sont signalées.
- La palette de commandes garde le libellé complet quand il contient des parenthèses.
