[← Documentation](../README.md)

# Interface, apparence et raccourcis

## Interface

La fenêtre principale (1366 × 820 px par défaut, minimum 1100 × 680) est **sans cadre** avec effet **Mica** : la barre de titre est celle de l'application (menus, contrôles de fenêtre, statut global). L'**Accueil** (barre d'outils, tableau des fichiers, inspecteur, barre de progression, barre de statut) reste toujours affiché. Les outils s'ouvrent dans une **fenêtre déplaçable et redimensionnable** par-dessus l'Accueil, **une seule à la fois** : tant qu'une fenêtre est ouverte, en ouvrir une autre est **refusé** (il faut d'abord fermer la première ; une garde de fermeture demande confirmation si des modifications seraient perdues, ex. token Discord non enregistré). Rouvrir la fenêtre déjà affichée est permis (ancre, sous-onglet Discord). Chaque fenêtre est **une seule section**, sans barre latérale ni onglets internes. Sa hauteur suit son contenu (plafonnée à l'écran) ; une taille choisie à la main est mémorisée par fenêtre (`rencodex.window.sizes`) et jamais agrandie automatiquement. La taille et la position de la fenêtre principale sont restaurées au lancement.

La **barre de menus** mène directement à chaque section. Plusieurs entrées sont des **sous-menus rapides** (réglage courant visible sans ouvrir la fenêtre) ; leur dernière ligne ouvre la fenêtre complète.

| Menu             | Entrées                                                                                                                                                              |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Encodage**     | Presets ▸ (liste, création, attribution automatique) · Règles audio ▸ (preset audio, débit) · Vérification des encodages ▸ (contrôles, qualité, garde de taille, source) |
| **Nommage**      | Modèle du nom ▸ · Tags de langue · Format, qualité et team ▸ · Team ▸ · Mots exclus du nom · Aperçu des noms générés ▸                                               |
| **Statistiques** | Encodage · Extraction · Historique des encodages · Historique par fichier — périodes 7 j / 30 j / tout                                                               |
| **Paramètres**   | Apparence (sous-menu Affichage ▸) · Notifications ▸ (Application, Windows, Alertes codec, Alerte dans le tableau) · FFmpeg · Dossiers et chemins · Raccourcis · Bot Discord ▸ (Connexion, Notifications) · Sauvegardes ▸ (sauvegarde, export, import) |
| **Aide**         | À propos ▸ (version, mises à jour) · Visite guidée · Journal des modifications                                                                                       |

**Logs** s'ouvre en fenêtre (`Ctrl+L`, bouton Logs) : console (info / warn / error / success) avec compteurs, filtre par niveau, **recherche** et copie ; au-delà de 500 lignes, seules les 400 dernières sont conservées. La palette de commandes (`Ctrl+K`) propose aussi « Aller à… » vers n'importe quelle fenêtre, section ou réglage. `F1` ouvre « À propos ».

### Inspecteur

Le panneau d'inspection affiche **7 onglets** (ouvert par défaut sur **Pistes**) pour le fichier focalisé, ou pour l'ensemble de la sélection quand il y en a une :

| Onglet | Touche | Contenu |
| ------ | ------ | ------- |
| Infos | `I` | Détails de la source : pistes, HDR / Dolby Vision, conteneur |
| Vérification | — | Rapport de vérification du fichier encodé ([détails](verification.md)). Sélection multiple : statut du lot, fichiers en anomalie en tête (clic = ce fichier seul), « Copier les rapports ». Sans sélection : aperçu grisé de la même mise en page |
| Pistes | `P` | Édition des pistes (voir ci-dessous) |
| Chapitre | `C` | Éditeur de chapitres, import / export texte (`Maj+I` / `Maj+E`) |
| Commande | `F` | Commande FFmpeg exacte, sans l'exécuter ; export `.bat` |
| Nommage (ex-Aperçu) | `A` | Nom de sortie, titre / ID TMDB, taille estimée |
| Configuration | `S` | Réglages effectifs du fichier et application à la sélection |

### Tableau et barre du haut

Le tableau de fichiers offre tri, filtre, surlignage de recherche, colonnes masquables, sélection (clic, Maj, Ctrl, clavier), menu contextuel, glisser-déposer pour réordonner et renommage inline. La barre du haut affiche un **statut global** (inactif, prêt, en cours avec pourcentage, en pause, terminé, erreurs). Pendant un encodage, « Encoder » est remplacé par **Pause** et **Annuler** (plus **Suivant** s'il reste des fichiers) ; pendant une extraction, « Extraire » devient « Annuler ». La progression tient dans une **bande d'une ligne** (`ProgressStrip`) et les estimations sont dans la barre de statut. Deux pastilles complètent l'Accueil : **Tâches en cours** (`TasksPopover`) et **Contrôles avant encodage** (`PreflightPopover`, jamais bloquante). Le bouton de la barre des tâches Windows reflète la progression, clignote en fin de lot si la fenêtre est en arrière-plan et reste rouge en cas d'échec jusqu'au retour au premier plan. Les erreurs brutes (FFmpeg, système de fichiers, commandes Tauri) sont traduites par `errorExplain.ts` en cause + action suggérée (espace disque, accès refusé, fichier introuvable, FFmpeg introuvable, source corrompue…). Le tableau affiche des pastilles de statut (`StatusPill`) et une colonne **Préréglage** (masquable) qui indique le préréglage appliqué à chaque fichier ; une ligne dont la source est déjà en AV1/HEVC efficace alors que le profil n'est pas en mode copie est teintée.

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

**Thèmes** : l'application est **sombre uniquement** (le thème natif est forcé sombre pour que Mica le reste même si Windows est en mode clair). 7 palettes : Default, Classic, Midnight, Forest, Crimson, Violet, Slate. **Couleur d'accent de Windows** (option, désactivée par défaut) : case « Utiliser la couleur d'accent de Windows » dans Paramètres › Apparence › Thème ; l'accent du système remplace la couleur primaire du thème (qui reste enregistrée et revient en décochant), relu au retour sur la fenêtre ; sans effet hors Windows. On peut créer des thèmes personnalisés (fond + accent), modifier un thème intégré sans perdre l'original (surcharge), masquer un thème intégré, et importer / exporter un thème ; les thèmes clairs importés ou hérités d'anciennes versions sont ignorés.

## Animations

Paramètres → Apparence › Animations (niveau, vitesse et réglage Windows visibles ; détail par famille dans « Réglages par famille », replié par défaut). Même stockage que l'apparence (`rencodex.appearance`, clé `motion`) et même export de configuration (section `appearance`). Le niveau global plafonne les autres réglages ; `resolveMotion()` (`motionModel.ts`) calcule ce qui est réellement appliqué.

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
|                             | `Ctrl+E`                                | Extraire les sous-titres (ouvre le panneau d'extraction)         |
|                             | `Ctrl+F`                                | Rechercher / filtrer (fenêtre ouverte, sinon liste de fichiers)  |
|                             | `Suppr` (alias fixe : `Retour arrière`) | Supprimer la sélection                                           |
|                             | `Ctrl+Maj+Suppr`                        | Vider la session (refusé pendant un encodage/une extraction)     |
|                             | `Ctrl+Z` / `Ctrl+Maj+Z` (`Ctrl+Y`)      | Annuler / rétablir (suppression, pistes, chapitres, session vidée) |
|                             | `F2`                                    | Renommer inline le fichier focalisé                              |
|                             | `Ctrl+A` / `Ctrl+Maj+A`                 | Tout sélectionner / tout désélectionner                          |
| Encodage                    | `Ctrl+Entrée`                           | Lancer l'encodage                                                |
|                             | `Espace`                                | Pause / reprise (seulement pendant un encodage)                  |
|                             | `Ctrl+P` / `Ctrl+Maj+P`                 | Préréglage suivant / dossier de sortie suivant (jamais pendant un encodage) |
|                             | `Ctrl+N`                                | Créer un preset (assistant)                                      |
|                             | `Ctrl+Maj+T` / `Ctrl+Maj+U` / `Ctrl+Maj+V` | Attribution automatique / règles audio / vérification des encodages |
| Navigation                  | `Ctrl+Maj+E` / `Ctrl+Maj+N` / `Ctrl+Maj+S` | Ouvrir Encodage / Nommage / Statistiques                      |
|                             | `Ctrl+,` / `Ctrl+L` / `F1`              | Paramètres / Logs / Aide                                         |
| Inspecteur (fichier focalisé) | `I` · `A` · `F`                       | Onglets Infos · Nommage · Commande                                |
|                             | `P` · `C` · `S`                         | Onglets Pistes · Chapitre · Configuration                        |
| Sélection clavier (liste de fichiers) | `↑` `↓` / `Maj+↑↓`            | Déplacer le curseur / étendre la sélection (non configurable)    |
|                             | `R`                                     | Renommer (fenêtre)                                               |
|                             | `M`                                     | Menu contextuel                                                  |
|                             | `Entrée`                                | Encoder / relancer le fichier focalisé (ou la sélection)         |
|                             | `Maj+R`                                 | Réessayer le fichier en échec (ou la sélection)                  |
|                             | `O`                                     | Ouvrir le dossier de destination (fichier terminé ou sélection)  |
|                             | `Maj+I` / `Maj+E`                       | Importer / exporter les chapitres en fichier texte               |
| Interface                   | `Ctrl+K`                                | Palette de commandes                                             |

Les touches de l'inspecteur et de la sélection clavier n'agissent que sur la liste de fichiers. Les raccourcis qui ouvrent une fenêtre sont suspendus quand une autre fenêtre est déjà ouverte.

### Actions d'état et sélection multiple

L'en-tête du menu clic droit propose les actions utiles à l'**état** du fichier (encoder / relancer, réessayer, ouvrir la destination, pause, rapport de vérification, erreur FFmpeg…). `Entrée`, `Maj+R` et `O` déclenchent les trois premières depuis le clavier ; leur raccourci est affiché dans le menu et se change dans Paramètres → Raccourcis. (`R` étant déjà « Renommer », « Réessayer » prend `Maj+R`.) Ces touches n'agissent que si l'action existe pour l'état du fichier focalisé : sinon `Entrée` garde son rôle normal, comme quand un bouton a le focus ou qu'une fenêtre modale est ouverte.

En mode sélection (bouton **Sélection**, `Ctrl+clic` ou `Maj+clic`), les fichiers **non prêts** (en échec, annulés, ignorés, terminés) peuvent aussi être cochés. Ils n'entrent jamais dans « Encoder (N) » : ils servent aux actions groupées du menu, avec le compteur dans le libellé — **Encoder / Relancer (N)**, **Réessayer (N)**, **Ouvrir la destination (N)** (un seul explorateur par dossier, 5 fenêtres au plus). Les coches se vident avec « Aucun », en quittant le mode sélection ou au lancement d'un lot.

**Onglet Pistes.** L'onglet liste **toutes** les pistes du fichier (touche `P`), façon MKVToolNix : une case « inclure » par piste, puis ordre, titre (double-clic pour le modifier ; Entrée valide, Échap annule), drapeaux Défaut / Forcé, et sous-titres externes avec décalage. Les modifications sont appliquées **directement** (pas de bouton « Appliquer ») et sur toute la sélection quand il y en a une. Une case cochée à la main (`TrackEdit.included`) l'emporte sur la règle de langue ; revenir à ce que la règle donnerait retire la correction, et « Auto » rend toutes les cases d'un type à la règle de langue. Décocher volontairement toutes les pistes audio donne une sortie sans audio (le repli « toutes les pistes » ne s'applique que si rien n'a été décidé à la main). Le titre affiché pour chaque piste est celui que la **sortie** aura (mode des titres du profil appliqué) ; la ligne vidéo résume le profil effectif du fichier (préréglage, CRF, vitesse, AQ, multipass, audio, conteneur…). **Attributs de piste** : le détail d'une piste audio ou de sous-titres propose, en plus de Défaut / Forcé, les drapeaux MKVToolNix **sourds et malentendants** (sous-titres), **audiodescription** (audio), **commentaire** et **langue originale** (audio et sous-titres), aussi réglables sur une sélection multiple. Ils sont écrits via `-disposition` (`hearing_impaired`, `visual_impaired`, `comment`, `original`, dans la même valeur que défaut / forcé) : plus besoin de passer par le titre pour marquer un SDH. Sans correction, le drapeau de la source est conservé ; revenir à la valeur de la source retire la correction. Le MP4 ne conserve pas toujours ces drapeaux (le contrôle de fin d'encodage ne fait alors que prévenir) : préférer le MKV. Le titre affiché pour chaque piste est celui que la **sortie** aura (mode des titres du profil appliqué) ; la ligne vidéo résume le profil effectif du fichier (préréglage, CRF, vitesse, AQ, multipass, audio, conteneur…).

**Codec cité dans le titre.** Quand une piste est ré-encodée (audio) ou convertie (sous-titres), le codec que son titre cite est mis à jour : « JP FLAC 2.0 » devient « JP AAC 2.0 », « FR ASS » devient « FR SRT ». Cela ne s'applique qu'aux titres reportés de la source (modes « conservés » ou « normalisés » avec langue inconnue) ; un titre corrigé à la main n'est jamais retouché (`refresh_codec_in_title` côté Rust, miroir dans `trackTitles.ts`).
