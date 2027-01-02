[← Documentation](../README.md)

# Interface, apparence et raccourcis

## Interface

La fenêtre principale (1366 × 820 px par défaut, minimum 1100 × 680) est **sans cadre** avec effet **Mica** : la barre de titre est celle de l'application (menus, contrôles de fenêtre). L'**Accueil** (tableau des fichiers, inspecteur, barre d'état) reste toujours affiché. Les outils s'ouvrent dans une **fenêtre déplaçable et redimensionnable** par-dessus l'Accueil, **une seule à la fois** : ouvrir un autre outil **remplace** la fenêtre affichée (comme les Paramètres de Windows) ; une garde de fermeture demande confirmation si des modifications seraient perdues (ex. token Discord non enregistré), et un refus laisse la fenêtre en place. Rouvrir la fenêtre déjà affichée est permis (ancre, sous-onglet Discord). Chaque fenêtre est **une seule section**, sans barre latérale ni onglets internes. Sa hauteur suit son contenu (plafonnée à l'écran) ; une taille choisie à la main est mémorisée par fenêtre (`rencodex.window.sizes`) et jamais agrandie automatiquement. La taille et la position de la fenêtre principale sont restaurées au lancement.

La **barre de menus** mène directement à chaque section. Plusieurs entrées sont des **sous-menus rapides** (réglage courant visible sans ouvrir la fenêtre) ; leur dernière ligne ouvre la fenêtre complète.

| Menu             | Entrées                                                                                                                                                              |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Encodage**     | Préréglages ▸ (liste, création, attribution automatique) · Règles audio ▸ (preset audio, débit) · Vérification des encodages ▸ (contrôles, qualité, garde de taille, source) |
| **Nommage**      | Modèle du nom ▸ · Tags de langue · Format, qualité et team ▸ · Team ▸ · Mots exclus du nom · Aperçu des noms générés ▸                                               |
| **Calendrier**   | [Calendrier des sorties](calendrier.md) en streaming : cinq semaines, filtres par type et par plateforme, titres suivis (dans le rail, hors barre de menus)                                                            |
| **Statistiques** | Encodage (Vue d'ensemble, Qualité, Réglages et fichiers, Machine) · Extraction · Historique des encodages · Historique par fichier. L'en-tête résume la période choisie ; les filtres Période (7 jours, 30 jours, tout) et Codec sont juste dessous |
| **Paramètres**   | Apparence (sous-menu Affichage ▸) · Notifications ▸ (Application, Windows, Alertes codec, Alerte dans le tableau ; la page a trois onglets : Messages de l'app, Windows, Alertes de codec ; le clic droit de l'Explorateur est dans Windows) · FFmpeg · Dossiers et chemins · Détection ▸ · OpenSubtitles ▸ (activation, identifiants, quota, langues) · Raccourcis · Bot Discord ▸ (Connexion, Notifications) · Sauvegardes ▸ (sauvegarde, export, import) |
| **Aide**         | À propos (version, mises à jour, prise en main) · Lexique · Journal des modifications (liste des versions à gauche, notes à droite) · Visite guidée |

**Logs** s'ouvre en fenêtre (`Ctrl+L`, bouton Logs) : console (info / warn / error / success) avec compteurs, filtre par niveau, **recherche** et copie ; au-delà de 500 lignes, seules les 400 dernières sont conservées. La palette de commandes (`Ctrl+K`) propose aussi « Aller à… » vers n'importe quelle fenêtre, section ou réglage. `F1` ouvre « À propos ».

### Inspecteur

Le panneau d'inspection affiche, sous un **en-tête fixe** (nom du fichier et « type · taille · durée · préréglage », avec pour un fichier unique sa **pastille de statut** et les boutons **Copier le chemin** / **Ouvrir le dossier** ; ou « N fichiers sélectionnés » et totaux), **les onglets** alignés à gauche : Résumé, Pistes, Sortie, Détection, Vérification et Avancé (ouvert par défaut sur **Pistes** ; Détection et Vérification, conditionnels, n'apparaissent que lorsqu'ils servent) pour le fichier focalisé, ou pour l'ensemble de la sélection quand il y en a une. **Avancé** revient à la dernière rubrique utilisée.

| Onglet | Touche | Contenu |
| ------ | ------ | ------- |
| Détection | — | Œuvre reconnue et type, modifiables ; une ligne par œuvre pour plusieurs fichiers. Visible seulement pour un fichier analysé ([détails](detection.md)) |
| Sortie | `A` | Nom final modifiable sur place, taille prévue, conflit de nom, titre utilisé, dossier et bibliothèque (voir ci-dessous) |
| Vérification | — | Rapport de vérification du fichier encodé ([détails](verification.md)). Visible seulement pour un fichier terminé. Verdict puis points à vérifier ; plusieurs fichiers : ceux à vérifier en tête (clic = ce fichier seul), « Copier les rapports » |
| Pistes | `P` | Édition des pistes (voir ci-dessous) |
| Avancé › Paramètres d'encodage | — | Ce que fait le préréglage du fichier, « Modifier… » ; langues à garder pour plusieurs fichiers |
| Avancé › Essai d'encodage | — | Taille finale, gain et vitesse estimés sur un extrait (un seul fichier, prêt) |
| Avancé › Chapitres | — | Début et titre modifiables ; couper, fusionner et supprimer dans le « ••• » de chaque ligne |
| Avancé › Fichier source | `I` | Conteneur, vidéo, morceaux lus dans le nom, détails des pistes, étiquettes ; rapport de fin quand le fichier est terminé |
| Avancé › Commande FFmpeg | — | Commande exacte, sans l'exécuter : copie ou script `.bat` |

Sans fichier sélectionné, l'onglet courant s'affiche en **vue fantôme** : même structure, valeurs « — », contrôles désactivés. `Ctrl+Tab` / `Ctrl+Maj+Tab` passent à l'onglet suivant / précédent quand le focus est dans l'inspecteur.

#### Largeur de l'inspecteur

L'inspecteur mesure **540 px par défaut**. Le séparateur permet de le régler **de 420 px jusqu'à 50 % de la largeur de la fenêtre** ; le réglage est mémorisé et borné à la lecture (réduire puis agrandir la fenêtre ne le perd pas). Les onglets s'adaptent à la largeur **de l'inspecteur**, pas à celle de la fenêtre :

| Largeur de l'inspecteur | Pistes | Autres onglets |
| ----------------------- | ------ | -------------- |
| 420 – 520 px | Tableau compact : Copier · Type · Codec · Langue · Nom · ID · Défaut · Forcé | Une colonne |
| au-delà de 520 px | + colonnes **Canaux** (vidéo : résolution) et **Débit**, entre le codec et la langue | Rapport de fin : 2 colonnes |
| au-delà de 680 px | + colonne **Détails** après le nom (fréquence d'échantillonnage / profil audio, profondeur de bits / profil vidéo) | Une colonne |

Les valeurs des colonnes supplémentaires sont celles de la **source** (elles ne changent pas avec vos corrections) ; « — » indique une information absente. Aucun onglet ne défile horizontalement : un texte trop long est coupé par « … » et son contenu complet s'affiche dans l'infobulle (survol).

### Tableau et barre du haut

La liste de fichiers tient en **une colonne** : chaque fichier occupe une ligne à deux niveaux (nom de sortie, puis une sous-ligne grisée avec type de média, saison / épisode, résolution, codec et durée), avec à droite les pastilles **Taille**, **Audio** et **Sous-titres** et la zone d'état (progression, gain, pastille de statut). La hauteur d'une ligne ne change jamais : quand la liste se rétrécit, la **Taille** est masquée sous 760 px de large, puis la pastille **Sous-titres** sous 640 px (ces valeurs restent dans l'inspecteur). Une anomalie (erreur, vérification échouée, préréglage absent, copie conseillée, HDR perdu…) s'affiche en pastille « icône + mot court » ; le détail est dans l'infobulle. Le marqueur de détection du type (✓ confirmé par TMDB, ✎ corrigé, ? non vérifié) est une icône.

- **Tri** : menu **Trier** — Nom, Taille, Durée ou Statut, croissant ou décroissant.
- **Groupement** : **Aucun**, **Saison**, **Série** ou **Statut**. Par défaut **Saison**, avec repli automatique sur « Aucun » quand aucun fichier n'a de métadonnées de série. Chaque groupe a un en-tête (nom et nombre de fichiers) que l'on **replie / déplie** d'un clic ; les en-têtes ne se sélectionnent pas, et les fichiers d'un groupe replié sont exclus de la sélection au clavier et des plages `Maj+clic`. Les films et noms non reconnus sont réunis dans « Sans série ».

La liste offre aussi filtre, surlignage de recherche, sélection (clic, Maj, Ctrl, clavier), menu contextuel, glisser-déposer pour réordonner et renommage inline. Le menu **Fichier** regroupe **Ouvrir des fichiers…**, **Ouvrir un dossier…**, **Dossier de sortie** (sous-menu : dossiers proposés et « Parcourir… »), **Extraire les sous-titres…** et **Réessayer les échecs**. « Vider la liste » et « Vider la session » demandent une **confirmation** (boutons choisis aux flèches `←` `→`) ; `Ctrl+Z` restaure la liste. Les commandes du lot sont à droite de la **barre d'état du bas** : **Lancer** (ou **Réessayer** quand il ne reste que des échecs), remplacé pendant un encodage par **Pause** et **Annuler** (plus **Suivant** s'il reste des fichiers) ; ces boutons pilotent aussi l'extraction de sous-titres. La **barre d'état du bas** (`ProgressStrip`, 40 px) tient en une ligne de texte cliquable ; la progression du lot est un **filet de 2 px** au bord supérieur (accent pendant l'encodage, orange en pause, vert à la fin). À gauche : l'état et le lot (« Prêt · 12 fichiers · 48 Go → ~14 Go · durée estimée » au repos, suivi de la **ligne technique du fichier focalisé** quand un seul fichier est ciblé et analysé (« MKV · H.264 720p · 23m 45s », masquée en fenêtre étroite) ; « 3/12 · 25 % », nom du fichier, temps restant et vitesse pendant l'encodage ; « 11/12 », gain, tailles et durée à la fin). Le détail du fichier en cours (pourcentage, vitesse, temps restant) est dans la ligne du tableau et l'inspecteur. À droite : le **préréglage** (clic : onglet Encodage ; détail vidéo / audio / conteneur en infobulle), **Synthèse** en fin de lot (vérification et qualité moyenne), les pastilles **Contrôles avant encodage** (`PreflightPopover`, jamais bloquante) et **Tâches en cours** (`TasksPopover`, analyse en arrière-plan seulement), **une seule pastille d'erreurs** (clic : liste des fichiers, puis infos dans l'inspecteur) et le bouton **Logs** avec son badge. Le bouton de la barre des tâches Windows reflète la progression, clignote en fin de lot si la fenêtre est en arrière-plan et reste rouge en cas d'échec jusqu'au retour au premier plan. Les erreurs brutes (FFmpeg, système de fichiers, commandes Tauri) sont traduites par `errorExplain.ts` en cause + action suggérée (espace disque, accès refusé, fichier introuvable, FFmpeg introuvable, source corrompue…). Le réglage **Paramètres › Apparence › Lignes de la liste** propose **Deux lignes** (nom et détails, 56 px) ou **Une ligne** (nom seul, 32 px, façon Explorateur) : en mode une ligne, le type de média, la résolution et le nom source passent dans l'infobulle du nom. La liste affiche le nom de **sortie** ; quand il diffère du fichier source, le nom source remplace la ligne de détails au survol de la ligne (et figure dans l'infobulle du nom). Le tableau affiche des pastilles de statut (`StatusPill`) et une indication du préréglage appliqué à chaque fichier ; une ligne dont la source est déjà en AV1/HEVC efficace alors que le profil n'est pas en mode copie est teintée.

### Lecteur de l'inspecteur et comparaison source / sortie

En haut de l'inspecteur, le **mini-lecteur** montre une image fixe du fichier tant qu'on n'a pas lancé la lecture (parcourir la liste ne charge aucune vidéo). **Agrandir** (ou `F`) l'ouvre à la place de la liste ; il reprend la même position. Le clic droit sur l'image propose lecture, position, boucle de 5 s, copie du temps et ouverture dans le Studio.

**Lecteur agrandi.** L'image occupe toute la zone et les commandes sont posées dessus ; pendant la lecture, elles s'effacent (avec le curseur) après 2,5 s sans bouger la souris.

- **Barre de lecture** : un segment par chapitre. Au survol : vignette, chapitre et temps de l'endroit visé.
- **‹ 3 / 12 ›** en haut : fichier précédent ou suivant de la liste ; la lecture continue si elle tournait.
- **Plein écran** : bouton en haut à droite ou `F`, une fois le lecteur agrandi (touche modifiable dans Paramètres › Raccourcis). `Échap` en sort, puis ramène à la file.
- **Audio, sous-titre et volume** : en bas à droite, toujours à la même place.
- **Touches** : `Espace`, `←` `→` (5 s), `Maj` + `←` `→` (une image), `J` `K` `L`, `Début` / `Fin` ; le bouton « ? » les rappelle.

Pour un **fichier terminé**, le lecteur sert à juger le résultat :

- **Comparer** (lecteur agrandi, bouton ou `C`) : un rideau sépare la source, à gauche, de la sortie, à droite ; glisser la limite, ou `←` `→` quand elle est sélectionnée. La lecture se met en pause ; la reprendre retire le rideau, la pause suivante le ramène.
- **Source | Sortie** choisit la version lue ; dans le lecteur agrandi, cliquer sur la pastille en haut à droite. La pastille en haut à droite rappelle la version affichée, sa taille et le gain (« Sortie · 144 Mo · −20 % »).
- **Maintenir pour voir l'autre version** : maintenir le bouton ⇄ (mini-lecteur) ou la touche `C` (lecteur sélectionné) met la lecture en pause et montre l'autre version **à la même image, sur place** ; relâcher revient. Pendant le maintien, un grand libellé **SOURCE** ou **SORTIE** s'affiche en haut à gauche et un cadre clair entoure l'image. Les deux versions sont alors des **images pleine définition sans perte** tirées des vrais fichiers au même instant : la comparaison montre l'encodage lui-même, pas l'aperçu du lecteur (recompressé pour une sortie HEVC que la WebView ne lit pas). Relâché, l'image de la version lue reste affichée jusqu'à la reprise de la lecture ou un déplacement. La première comparaison à une position prend environ une demi-seconde ; les suivantes au même endroit sont immédiates.
- **Loupe** (bouton loupe) : un disque grossit, sous le pointeur, la version affichée — maintenue ou non. **Molette** : zoom ×2, ×3, ×4, ×6 ou ×8 ; **`Maj` + molette** : taille (petite, moyenne, grande) ; **clic droit sur le bouton** : les mêmes réglages en menu. Un rappel (« ×4 · Grande ») s'affiche un instant sous la loupe. Ces réglages sont communs au mini-lecteur et au lecteur agrandi et retenus d'un lancement à l'autre.

- **Mesure de la scène** : au maintien ou en ouvrant le rideau, l'application mesure aussi la qualité de la sortie face à la source sur **10 s autour de l'image comparée** (VMAF, ou SSIM si ce FFmpeg n'inclut pas libvmaf). Le résultat s'affiche sous le grand libellé, avec une lecture simple : « VMAF 92.7 sur la scène · très proche ». Repères : VMAF 95 et plus, différence imperceptible ; 90 à 95, très proche ; 80 à 90, différences visibles de près ; en dessous, différences visibles. Il reste affiché tant qu'on ne relance pas la lecture ni ne change de position ; **clic droit sur l'image › Mesurer la qualité de cette scène** le relance. La mesure prend une à quelques secondes, ne gêne pas un encodage en cours et n'est enregistrée nulle part (ni historique, ni statistiques).
- **Score du fichier entier** : s'il a été calculé à l'encodage (option score de qualité de la [vérification](verification.md), désactivée par défaut), il s'ajoute à la pastille de la sortie (« Sortie · 144 Mo · −20 % · VMAF 95.1 ») ; son infobulle en donne la lecture.

Lisser le grain ou les défauts d'une source déjà très compressée peut donner une sortie qui *paraît* plus propre : un réencodage ne crée pas de détail, et la mesure le confirme (un score sous le maximum).

### Studio

`T`, « Ouvrir le Studio » au clic droit sur un fichier, « Caler… » dans l'onglet Pistes ou « Prévisualiser et caler… » dans la recherche de sous-titres ouvrent le **Studio** à la place de la liste. Tout se règle sur un seul écran.

- **À droite, la liste** suit l'ordre de la vidéo : les chapitres en titres, leurs répliques dessous, les passages retirés en rouge. Les répliques d'un passage retiré sont barrées. Au-dessus : recherche, remplacement, masquage des répliques, nettoyage et style.
- **Sous la liste, la zone de réglage** règle ce que vous choisissez dans la liste ou sur la frise : début, fin, texte ou titre. Les flèches ‹ › déplacent d'une image, ou de 100 ms avec `Maj` ; « Ici » prend l'image affichée.
- **Sous la vidéo**, quatre boutons ajoutent à l'image affichée : réplique (`N`), chapitre (`M`), début (`I`) et fin (`O`) d'un passage à retirer.
- **En bas, la frise** montre l'audio, les sous-titres, les chapitres et les coupes. Tirez un bord pour le déplacer ; `Maj` + glisser retire un passage. À gauche de chaque piste : son choix et son décalage. « Caler » ouvre les repères image et son (audio), les deux points et la cadence (sous-titres). « Régler » agit sur tous les chapitres ou toutes les coupes. **+ Piste** ajoute un sous-titre ou une piste audio.

`Ctrl+Z` et `Ctrl+Y` annulent et rétablissent toutes les modifications, dans l'ordre où elles ont été faites. **Appliquer** les écrit toutes d'un coup. Si des répliques ont changé, il demande d'abord où enregistrer le nouveau sous-titre : le fichier d'origine n'est jamais modifié. **Annuler** abandonne tout. Le bouton clavier, en haut, liste les raccourcis.

### Aperçus et anti-spoil

Les images tirées de la source sont **floutées par défaut** pour ne rien dévoiler de l'épisode : dans la vue Rendu pendant l'encodage, dans le mini-lecteur de l'inspecteur et dans les vignettes de la grille. Dans le lecteur, le flou se lève dès qu'on lance la lecture ; avant, les images de comparaison sont floutées elles aussi et la loupe ne s'affiche pas.

- **Flouter l'aperçu** : bouton œil barré dans la vue Rendu et dans l'en-tête de l'inspecteur. Le réglage est commun aux deux.
- **Masquer l'aperçu** (vue Rendu) : plus d'image de la source ; l'affiche TMDB la remplace quand l'œuvre est reconnue, sinon la zone disparaît. Dans l'inspecteur, le bouton « Masquer l'aperçu » existant joue ce rôle (l'affiche reste dans le résumé).

Ces choix sont retenus d'un lancement à l'autre (voir [Stockage](configuration.md#stockage--configuration)).

### File d'attente

- **En-tête :** nombre de fichiers prêts, place à gagner, durée estimée, puis ce qui demande un regard (à vérifier, échecs). À droite : recherche, **Ajouter** et les autres actions.
- **Onglets :** un par état présent dans la file (Tous, Prêts, À vérifier, Terminés, Échecs…), avec son nombre de fichiers. À droite : filtres, tri, groupement, liste ou vignettes. Pendant une sélection, cette ligne montre les actions sur les fichiers choisis.
- **Œuvres (à gauche) :** un clic affiche une œuvre seule, avec sa fiche (taille prévue, gain, durée, avancement) ; « Toute la file » revient à la liste complète. Les versions d'un même film (définition, codec, langue, source) forment une seule œuvre, avec son nombre de fichiers et sa taille totale ; chacune garde ses réglages. L'identifiant TMDB décide (celui de la détection, sinon `tmdb-123` dans le nom du fichier), à défaut le titre et l'année. Deux films de même titre mais d'identifiants différents restent séparés. Sous 1 320 px de large, seules les affiches restent ; sous 1 100 px, la colonne se replie.
- **Liste :** un panneau par œuvre, avec son gain et son préréglage ; un film seul tient sur une ligne. La densité et les colonnes se règlent dans Apparence › File d'attente. En grille, **Cartes** montre des bandes (image à gauche, infos à droite) et **Vignettes** de grandes images avec l'épisode et l'état posés dessus, puis les tailles et les langues dessous. La flèche à côté de « Liste / Grille » règle la disposition : lignes ou taille des éléments (**Taille fixe** par défaut, **Auto** pour que chaque œuvre remplisse sa ligne, ou un nombre par ligne), image et titre dans les lignes.

### Barre du bas

Toujours visible. Le trait sur son bord supérieur montre l'avancement du lot, un segment par fichier (vert : terminé, rouge : échec) ; pendant et après un lot, un clic sur un segment affiche le fichier, un clic droit ouvre son menu.

- **À gauche :** l'état en clair (« 12 fichiers prêts », « 5 sur 12 · 38 % », « 10 sur 12 réussis »), puis les tailles ou le fichier en cours.
- **Chiffres :** place à gagner et durée estimée avant le lot ; vitesse, reste et heure de fin pendant ; place gagnée et durée après.
- **Voir le lot / Voir le bilan :** ouvre l'écran correspondant ; un second clic revient à la file.
- **N à voir :** contrôles avant encodage et fichiers en échec réunis ; un clic ouvre la liste, « Montrer » affiche le fichier.
- **À droite :** l'action du moment (Vérifier et lancer, Pause, Reprendre, Réessayer, Voir le bilan).

### Fiche détaillée

Double-clic sur un fichier de la file, ou bouton d'agrandissement de l'inspecteur. `Échap` ou **Retour à la file** la ferment ; `‹` `›` passent au fichier voisin. La page ne défile pas, quelle que soit la taille de la fenêtre.

- **En-tête :** état du fichier, dossier source, Studio, et l'action du moment (encoder, mettre en pause, ouvrir la destination, réessayer).
- **À vérifier :** une ligne sous l'en-tête, avec un bouton vers l'onglet concerné. S'il y a plusieurs points, des flèches passent de l'un à l'autre.
- **À gauche, toujours visible :** le lecteur, puis la taille prévue (l'avancement pendant l'encodage, le bilan ensuite), le type et le préréglage.
- **À droite, en onglets :** Pistes, Nom et dossier, Encodage, Studio (calage, coupes, chapitres), Détection, Vérification (fichier terminé) et Source. Une liste trop longue se feuillette avec des flèches ou la molette ; la commande FFmpeg complète et les détails techniques s'ouvrent dans une petite fenêtre.

## Apparence & thèmes

Paramètres → Apparence. Les réglages sont persistés dans le `localStorage` (`rencodex.appearance`, `theme`, `accentColor`, `bgColor`) et inclus dans l'export de configuration (section `appearance`).

| Réglage                                                           | Valeurs                                                                           | Défaut                    |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------- |
| Taille de l'interface (zoom)                                      | 90 · 100 · 110 · 125 · 150 %                                                      | 100                       |
| Taille du texte (échelle `--fs-*`, sans toucher icônes ni marges) | petit (×0,92) · normal · grand (×1,1) · très grand (×1,2)                         | normal                    |
| Densité                                                           | compacte (×0,85) · normale · confortable (×1,15)                                  | normale                   |
| Arrondi des coins                                                 | 0 à 16 px                                                                         | 6                         |
| Police de l'interface / police monospace                          | nom libre (nettoyé), vide = police par défaut (Segoe UI Variable / Cascadia Mono) | par défaut                |
| Couleurs d'état (succès, danger, avertissement)                   | couleur libre                                                                     | `#6fb383` · `#e57368` · `#c4a25f` |

**Mode** : Sombre (par défaut), Clair ou Système (suit Windows), dans Paramètres › Apparence › Thème ou Affichage › Mode ; l'effet Mica de la fenêtre suit le mode. **Thèmes** : 10 thèmes intégrés aux teintes distinctes, Minimal Neutral (par défaut), Portfolio, Vermillion, Light Green, designbyte, Polaris, VTRON, Chalk, Whim et Cute Spring, chacun avec sa version claire (les anciennes palettes Default, Midnight, Forest, Japan Blues, LastChat, damon, etc. ont été retirées : une préférence enregistrée sur l'une d'elles retombe sur Minimal Neutral). En clair, le texte d'accent est assombri pour rester lisible (≥ 4,5:1) tandis que les surfaces d'accent (bouton principal, barres) gardent la couleur du thème ; un thème personnalisé reçoit une version claire calculée. Le texte du bouton principal est choisi (sombre ou blanc) selon le meilleur contraste avec l'accent. **Couleur d'accent de Windows** (option, désactivée par défaut) : case « Utiliser la couleur d'accent de Windows » dans Paramètres › Apparence › Thème ; l'accent du système remplace la couleur primaire du thème (qui reste enregistrée et revient en décochant), relu au retour sur la fenêtre ; sans effet hors Windows. On peut créer des thèmes personnalisés (fond + accent), modifier un thème intégré sans perdre l'original (surcharge), masquer un thème intégré, et importer / exporter un thème ; les thèmes clairs importés ou hérités d'anciennes versions sont ignorés.

## Animations

Paramètres → Animations. Le niveau (Toutes, Réduites, Aucune) se choisit en haut ; dessous, les réglages généraux et effet par effet, avec un cadre pour essayer chacun. Même stockage que l'apparence (`rencodex.appearance`, clé `motion`) et même export de configuration (section `appearance`). Le niveau global plafonne les autres réglages ; `resolveMotion()` (`motionModel.ts`) calcule ce qui est réellement appliqué.

| Réglage                                      | Valeurs                                        | Défaut     |
| -------------------------------------------- | ---------------------------------------------- | ---------- |
| Niveau d'animation                           | complet · réduit · aucun                       | complet    |
| Vitesse globale                              | rapide (×0,6) · normale · lente (×1,6)         | normale    |
| Réglage de Windows « Réduire les animations » | suivre Windows · toujours animer              | suivre     |
| Changement d'onglet                           | aucune · fondu · glissement                    | glissement |
| Lignes du tableau de fichiers (retrait, tri, filtre, réordonnancement) | aucune · fondu · glissement | fondu |
| Barre latérale (repli / dépliage)            | animée · instantanée                           | animée     |
| Défilement fluide                            | activé · désactivé                             | activé     |
| Ouverture des fenêtres (modales)             | aucune · fondu · zoom                          | fondu      |
| Ouverture des menus contextuels              | aucune · fondu · zoom                          | zoom       |
| Effets de survol                             | animés · instantanés                           | animés     |
| Mise en évidence après une recherche         | aucune · fondu · clignotement · fixe (1,2 · 1,8 · 3,2 s) | fondu · 1,8 s |
| Barres de progression                        | fluides · instantanées                         | fluides    |
| Indicateurs pulsants                         | activés · désactivés                           | activés    |

- **Réduit** : plus de glissement, de zoom, de pulsation ni de défilement animé ; fondus et retours d'état (survol, progression) conservés.
- **Aucun** : tout est instantané (`--motion-scale: 0`). Les spinners et le compte à rebours des notifications restent actifs : ce sont des indicateurs, pas des effets.

**Pour les développeurs.** `appearance.svelte.ts` pose sur `<html>` la variable `--motion-scale` et des attributs `data-m-*` ; `app.css` en tire les règles de chaque famille. Toute durée de transition / d'animation s'écrit `calc(0.15s * var(--motion-scale, 1))` (les classes Tailwind `transition-*` sont couvertes via `--default-transition-duration`). Une fenêtre déplaçable porte `data-surface="modal"`, un menu contextuel `data-surface="menu"`. Côté JS : `scrollBehavior()`, `hitStyle()` et `hitDurationMs()` dans `src/lib/motion.ts`.

## Raccourcis clavier

Tous sont **configurables** (Paramètres → Raccourcis, détection de conflits, réinitialisation, inclus dans l'export de config). Ils sont ignorés quand un champ de saisie a le focus (sauf la recherche). La palette de commandes (liste de toutes les actions et de leurs raccourcis) s'ouvre avec **`Ctrl+K`**. Les chiffres fonctionnent en AZERTY (lecture de la touche physique).

| Groupe                      | Défaut                                  | Action                                                           |
| --------------------------- | --------------------------------------- | ---------------------------------------------------------------- |
| Fichiers                    | `Ctrl+O`                                | Ajouter des fichiers                                             |
|                             | `Ctrl+Maj+O`                            | Scanner un dossier                                               |
|                             | `Ctrl+E`                                | Extraire les sous-titres (ouvre la fenêtre d'extraction)         |
|                             | `Ctrl+F`                                | Rechercher / filtrer (fenêtre ouverte, sinon liste de fichiers)  |
|                             | `Suppr` (alias fixe : `Retour arrière`) | Supprimer la sélection                                           |
|                             | `Ctrl+Maj+Suppr`                        | Vider la session (confirmation ; refusé pendant un encodage/une extraction) |
|                             | `Ctrl+Z` / `Ctrl+Maj+Z` (`Ctrl+Y`)      | Annuler / rétablir (suppression, pistes, chapitres, session vidée) |
|                             | `F2`                                    | Renommer inline le fichier focalisé                              |
|                             | `Ctrl+A` / `Ctrl+Maj+A`                 | Tout sélectionner / tout désélectionner                          |
| Encodage                    | `Ctrl+Entrée`                           | Ouvrir la revue avant l'encodage, ou lancer si elle est désactivée |
|                             | `Espace`                                | Pause / reprise (seulement pendant un encodage)                  |
|                             | `Ctrl+P`                                | Préréglage suivant (jamais pendant un encodage)                  |
|                             | `Ctrl+N`                                | Créer un preset (assistant)                                      |
|                             | `Ctrl+Maj+T` / `Ctrl+Maj+U` / `Ctrl+Maj+V` | Attribution automatique / règles audio / vérification des encodages |
| Navigation                  | `Ctrl+,` / `Ctrl+L` / `F1`              | Paramètres / Activité / Aide                                     |
|                             | `Ctrl+1` · `Ctrl+2` · `Ctrl+3` · `Ctrl+4` | File d'attente (ferme la vue ouverte) · Préréglages · Nommage · Calendrier |
|                             | `Ctrl+5`                                | Statistiques                                                     |
| File d'attente              | `Alt+↑` / `Alt+↓`                       | Monter / descendre le fichier dans la file                       |
|                             | `F8` / `Maj+F8`                         | Fichier suivant / précédent à revoir (erreur, ignoré, vérification en avertissement ou en échec) |
|                             | `Ctrl+J`                                | Aller au fichier en cours d'encodage                             |
|                             | `Ctrl+G` / `Ctrl+B`                     | Basculer liste / vignettes · replier / déplier la colonne des œuvres |
|                             | `Ctrl+←` / `Ctrl+→`                     | Replier / déplier tous les groupes                               |
|                             | `Ctrl+Maj+Retour arrière`               | Retirer les fichiers terminés (annulable)                        |
| Inspecteur (fichier focalisé) | `I` · `A` · `P`                       | Avancé, Sortie, Pistes                                           |
|                             | `F`                                     | Agrandir le lecteur ; déjà agrandi : plein écran                 |
|                             | `T`                                     | Ouvrir le Studio du fichier (calage, chapitres, coupes, pistes)  |
| Sélection clavier (liste de fichiers) | `↑` `↓` / `Maj+↑↓`            | Déplacer le curseur / étendre la sélection (non configurable)    |
|                             | `R`                                     | Renommer (fenêtre)                                               |
|                             | `M`                                     | Menu contextuel                                                  |
|                             | `Entrée`                                | Encoder / relancer le fichier focalisé (ou la sélection)         |
|                             | `Maj+R`                                 | Réessayer le fichier en échec (ou la sélection)                  |
|                             | `O`                                     | Ouvrir le dossier de destination (fichier terminé ou sélection)  |
|                             | `Maj+I` / `Maj+E`                       | Importer / exporter les chapitres en fichier texte               |
| Interface                   | `Ctrl+K`                                | Palette de commandes                                             |

Les infobulles de la barre de gauche et des boutons de la file, ainsi que le menu de la file, affichent le raccourci actuel. Les touches de l'inspecteur et de la sélection clavier n'agissent que sur la liste de fichiers. Les raccourcis qui ouvrent une fenêtre sont suspendus quand une autre fenêtre est déjà ouverte.

### Actions d'état et sélection multiple

L'en-tête du menu clic droit propose les actions utiles à l'**état** du fichier (encoder / relancer, réessayer, ouvrir la destination, pause, rapport de vérification, erreur FFmpeg…). `Entrée`, `Maj+R` et `O` déclenchent les trois premières depuis le clavier ; leur raccourci est affiché dans le menu et se change dans Paramètres → Raccourcis. (`R` étant déjà « Renommer », « Réessayer » prend `Maj+R`.) Ces touches n'agissent que si l'action existe pour l'état du fichier focalisé : sinon `Entrée` garde son rôle normal, comme quand un bouton a le focus ou qu'une fenêtre modale est ouverte.

En mode sélection (bouton **Sélection**, `Ctrl+clic` ou `Maj+clic`), les fichiers **non prêts** (en échec, annulés, ignorés, terminés) peuvent aussi être cochés. Ils n'entrent jamais dans « Encoder (N) » : ils servent aux actions groupées du menu, avec le compteur dans le libellé — **Encoder / Relancer (N)**, **Réessayer (N)**, **Ouvrir la destination (N)** (un seul explorateur par dossier, 5 fenêtres au plus). Les coches se vident avec « Aucun », en quittant le mode sélection ou au lancement d'un lot.

**Onglet Avancé** : cinq rubriques, une seule ouverte à la fois ; la ligne sous chaque nom dit ce qu'elle contient. Le type et le préréglage se choisissent dans Résumé, le dossier et la bibliothèque dans Sortie. Avec plusieurs fichiers, « Chapitres » et « Fichiers source » montrent une ligne par fichier (clic = ce fichier seul), et « Langues et encodage » permet de garder les mêmes langues partout : rien n'est modifié avant « Appliquer aux N fichiers », annulable juste après.

**Onglet Sortie.** En haut, le nom du fichier final, modifiable sur place, et sa taille prévue. Si le nom est déjà pris, une ligne le dit et propose d'ajouter un numéro, d'ignorer le fichier ou de remplacer l'ancien (réglage valable pour toute la file). Dessous, ce que désigne chaque partie du nom et le nom d'origine.

- **Titre utilisé** : celui du nom de fichier, celui de TMDB si la correspondance est exacte, ou celui de TMDB même approchant. Sous chaque choix, le titre que vous obtiendriez. Ces choix, comme l'identifiant TMDB, valent pour tous les fichiers de la file.
- **Destination** : le dossier de sortie, et le [rangement en bibliothèque](bibliotheque.md) d'un fichier seul.
- **Plusieurs fichiers** : un nom par ligne, où seul l'épisode ressort ; « Voir les noms d'origine » les ajoute dessous, et un clic ouvre le fichier seul. Le dossier choisi s'applique aussitôt à tous ; `Ctrl+Z` le défait.
- **Menu « ••• »** : copier les noms avant et après, renommer dans une fenêtre, ouvrir les paramètres de nommage.

**Onglet Pistes (un seul fichier).** L'onglet (touche `P`) dit d'abord ce que le fichier final contiendra : « 3 pistes audio, 2 sous-titres », le nombre de pistes retirées, puis les alertes éventuelles (aucune piste par défaut, langue demandée absente…). La liste suit, une ligne par piste : à gauche la langue et ses rôles en toutes lettres (« Par défaut », « Forcés », « Ajouté »), à droite le format de sortie, avec « depuis FLAC » quand la piste est convertie. Le titre n'est écrit que s'il apprend quelque chose : « English Dub » oui, « Japonais AAC 2.0 » non.

- **Garder ou retirer** : la case de la ligne. Une piste retirée reste à sa place dans la liste, décochée et estompée. Une case cochée à la main (`TrackEdit.included`) l'emporte sur la règle de langue ; revenir à ce que la règle donnerait retire la correction. Décocher toutes les pistes audio donne une sortie sans audio.
- **Régler une piste** : un clic sur la ligne (ou `Entrée`) ouvre langue, titre, « Par défaut », « Forcés » et décalage. « Plus de réglages » ajoute la région, la langue originale, le commentaire, et sourds et malentendants (sous-titres) ou audiodescription (audio). La vidéo a sa langue et son titre. Le titre proposé est celui que la **sortie** aura ; `F2` ou un double-clic y mène directement (Entrée valide, Échap annule).
- **Par défaut et forcée** : l'étoile et le drapeau, à droite de chaque piste, se basculent d'un clic (plein = actif ; barré = posé sur une piste retirée, sans effet).
- **Ordre de sortie** : glissez la poignée ⋮⋮ qui apparaît au survol, ou `Alt+↑` / `Alt+↓` sur la ligne, au sein d'un même type. Indisponible sur la source, avec un filtre actif ou une seule piste affichée.
- **Sous-titres** : « Rechercher… » (OpenSubtitles) et « Ajouter… » (fichier .srt ou .ass) sont sur le titre du groupe. Un fichier ajouté a la même ligne que les autres pistes ; un clic ouvre sa langue, son titre, « Caler… » et « Retirer ».
- **Trouvés à côté de la vidéo** : les `.srt`, `.ass` et `.ssa` posés dans le dossier de la vidéo, ou dans un sous-dossier `Subs` ou `Subtitles`, sont listés à la suite, décochés. Cochez pour ajouter, décochez pour retirer. La langue et « Forcés » viennent du nom (`Film.fr.forced.srt`). Le nom peut différer de celui de la vidéo : le même titre et le même épisode suffisent (`[KH] Show - 01 - Titre.mkv` et `Show_E01.fre.ass`), ou le même titre et la même année pour un film. Si seul le numéro d'épisode correspond, ou si la vidéo est seule dans son dossier, le sous-titre est proposé avec la mention « à vérifier ». À l'ajout de vidéos, un message propose de les voir.
- **Menu « ••• »** : caler une piste, appliquer les corrections aux fichiers semblables, voir le fichier source ou les différences, filtrer.

Les modifications sont appliquées **directement**.

**Onglet Pistes (plusieurs fichiers).** Les fichiers qui ont exactement les mêmes pistes (type, format, langue, région, sous-titres forcés dans la source) forment un groupe, présenté comme un seul fichier : une saison se lit et se règle en une liste. L'en-tête le dit : « 10 fichiers sur 12 ont les mêmes pistes ».

- **Régler le groupe** : la case, l'étoile, le drapeau, la langue et le titre s'appliquent à tous ses fichiers. `Ctrl+Z` défait le tout en une fois. Le décalage et l'ordre des pistes se règlent fichier par fichier.
- **Fichier réglé autrement** : la ligne le nomme (« Gardée, sauf dans E05 »), et la case ou l'étoile est à moitié posée ; un clic met tous les fichiers d'accord. « Voir les fichiers » liste ceux du groupe avec leurs écarts ; un clic sur l'un d'eux l'affiche seul.
- **Fichiers à part** : le plus grand groupe est ouvert ; un fichier aux pistes différentes est replié en dessous, avec ses langues et ses alertes. Un fichier en file, encodé ou en échec est listé à la fin, sans réglage.
- **Sous-titres** : « Rechercher… » porte sur les fichiers du groupe ; le menu « ••• » cherche pour toute la sélection. « Ajouter… » demande un seul fichier.
- **Trouvés à côté des vidéos** : une case ajoute à chaque fichier le sien. La ligne nomme les épisodes qui n'en ont pas : « Trouvé pour 11 fichiers, pas pour E07 ».

Les attributs (malentendants, audiodescription, commentaire, langue originale) sont écrits via `-disposition` (`hearing_impaired`, `visual_impaired`, `comment`, `original`, dans la même valeur que défaut / forcé). Sans correction, le drapeau de la source est conservé ; revenir à la valeur de la source retire la correction. Le MP4 ne conserve pas toujours ces drapeaux (le contrôle de fin d'encodage ne fait alors que prévenir) : préférer le MKV.

**Codec cité dans le titre.** Quand une piste est ré-encodée (audio) ou convertie (sous-titres), le codec que son titre cite est mis à jour : « JP FLAC 2.0 » devient « JP AAC 2.0 », « FR ASS » devient « FR SRT ». Cela ne s'applique qu'aux titres reportés de la source (modes « conservés » ou « normalisés » avec langue inconnue) ; un titre corrigé à la main n'est jamais retouché (`refresh_codec_in_title` côté Rust, miroir dans `trackTitles.ts`).
