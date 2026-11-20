# RenCodeX 2.1.1 — Raccourcis, règles de pistes et anti-spoil

La 2.1.1 complète la 2.1. La file d'attente se pilote davantage au clavier. Les préréglages choisissent les langues gardées et les pistes par défaut selon le type de contenu. Les aperçus d'image peuvent être floutés pour ne rien dévoiler. Plusieurs fenêtres adoptent la présentation de la 2.1.

## Clavier

- **Vues de la barre de gauche** au chiffre, comme les onglets d'un navigateur : `Ctrl+1` File d'attente, `Ctrl+2` Préréglages, `Ctrl+3` Nommage, `Ctrl+4` Statistiques.
- **File d'attente** :
  - `Alt+↑` / `Alt+↓` montent ou descendent le fichier dans la file ;
  - `F8` / `Maj+F8` vont au fichier suivant ou précédent à revoir (erreur, ignoré, vérification en avertissement ou en échec) ;
  - `Ctrl+J` va au fichier en cours d'encodage ;
  - `Ctrl+G` bascule entre liste et vignettes, `Ctrl+B` replie ou déplie la colonne de vues ;
  - `Ctrl+←` / `Ctrl+→` replient ou déplient tous les groupes ;
  - `Ctrl+Maj+Retour arrière` retire les fichiers terminés (annulable).
- Les infobulles de la barre de gauche et des boutons de la file affichent leur raccourci, et le menu de la file aussi. Tous restent modifiables dans Paramètres → Raccourcis.

## Préréglages : pistes selon le type de contenu

- **Langues conservées** : un seul tableau, avec des exceptions par type de contenu (film, série, animé), et en option par résolution ou codecs. Exemple : garder la VO japonaise et les sous-titres français pour les animés. Une sélection faite à la main sur un fichier reste prioritaire.
- **Pistes par défaut** (ex-« Audio par défaut ») : un tableau pour la piste audio par défaut et un autre pour la piste de sous-titres par défaut, chacun avec ses exceptions par type de contenu.
- Ces règles s'enregistrent dans le préréglage quand il embarque ses langues. Elles sont désactivées par défaut : une configuration existante se comporte comme avant.

## Anti-spoil

- Les images de la source sont **floutées par défaut** dans la vue Rendu, le mini-lecteur de l'inspecteur et les vignettes de la grille. Dans le lecteur, le flou se lève dès qu'on lance la lecture.
- La vue Rendu peut aussi **masquer son aperçu** : l'affiche TMDB le remplace quand l'œuvre est reconnue.
- Deux boutons dans la vue Rendu et un dans l'en-tête de l'inspecteur ; le choix est retenu.

## Nommage et statistiques

- **Aperçu du nom** calculé sur le fichier sélectionné, comme dans la file : son préréglage, ses pistes, ses tags de langue et son extension réelle (plus de `.mkv` fixe).
- **Structure du nom** : le modèle en cours d'édition s'applique au vrai fichier sélectionné. Le bandeau d'aperçu n'y propose plus le choix Série / Film, déjà donné par la page.
- **Sessions sans gain** (copies, remux) : le tableau de bord peut les masquer, avec le même réglage que l'historique des encodages. Les libellés suivent l'historique : colonne « Variation », record « meilleure compression ».

## Fenêtres repensées

- **Extraction des sous-titres** : réglages de sortie résumés sur une ligne avec un volet « Modifier », liste de pistes sans cartes, progression et résultat dans le panneau.
- **Export et import de la configuration** : sections rangées en cinq groupes, une ligne chacune avec son résumé. L'import de préréglages suit la même présentation.
- **Bilan de fin de lot** : verdict dans le titre, mesures sur une ligne, groupe « Réussis » repliable, menu d'export, « Fermer » quand il n'y a rien à réessayer.
- **Revue de la bibliothèque** : fichiers groupés par dossier de destination, une ligne par fichier.
- **Appliquer aux fichiers de même structure** : catégories copiées et chapitres sur une ligne chacun, mention de l'écrasement par fichier, groupe des fichiers ignorés repliable.
- **Bot Discord** : notifications en lignes de réglages ; le diagnostic montre une ligne par test avec le message du dernier résultat.

## Corrections

- Restaurer une sauvegarde ne duplique plus les préréglages identiques : un préréglage déjà présent (même nom, même contenu) est ignoré au lieu d'être ajouté en « Nom (2) ». Le journal d'import les compte comme « déjà présents ».
