[← Documentation](../README.md)

# Extraction de sous-titres

Raccourci par défaut : `Ctrl+E` (ou bouton **Extraire**). Une fenêtre s'ouvre : à gauche ce qui sera extrait, à droite les **réglages de sortie** (où et comment). Rien n'est écrit avant **Extraire**.

## Choisir les sous-titres

- **Sélection** ou **Toute la file** : élargit la liste à tous les fichiers de la file qui ont des sous-titres, sans fermer la fenêtre.
- Les épisodes d'une même saison forment un seul groupe : cocher « Français » vaut pour tous ses épisodes. Un film reste seul.
- **Voir les fichiers** règle un épisode à part : décocher le fichier entier, ou cliquer sur son nom pour choisir ses sous-titres un par un. La liste l'indique alors à droite (« Sauf E05 », « 10 sur 12 »).
- Avec plusieurs séries ou films, une rangée de cases coche ou décoche **une langue** partout, ou **tout**.
- Chaque ligne donne la langue, le rôle (forcés, pour malentendants, par défaut) et le format écrit. Les cas particuliers sont expliqués : absent d'un épisode, déjà extrait, sous-titre image.
- Clic droit sur un groupe ou un fichier : tout cocher, tout décocher, afficher dans l'Explorateur (fichier).
- Clavier : `Tab` et `↑` / `↓` d'une case à l'autre, `Espace` pour cocher, `Ctrl+Entrée` pour lancer, `Échap` pour fermer la fenêtre (l'extraction continue ; **Détails**, dans la barre du bas, la rouvre).

## Réglages

Dossier, format et nom sont les mêmes réglages que Encodage → Préréglages → Sous-titres. **Exemple** montre le nom exact du premier fichier qui sera écrit.

| Réglage | Choix |
| ------- | ----- |
| Enregistrer | à côté de chaque vidéo, dans Téléchargements ou dans un autre dossier |
| Format | SRT ou ASS |
| Nom | le même que la vidéo, ou titre et épisode seulement ; fichier produit `<nom>.<langue>[.forced][.sdh].<ext>` |
| Si le fichier existe | le laisser tel quel, en créer un second (numéroté) ou le remplacer |
| Ajouter le titre de la piste au nom | utile pour deux pistes de même langue |
| Cocher aussi les langues inconnues | pistes sans langue indiquée |
| Garder les sous-titres image | les PGS sont copiés en `.sup`, sans conversion |
| Tout réunir dans un fichier .zip | à partir de deux sous-titres |

## Contrôle

- **Une seule extraction à la fois** (le PID et le drapeau d'annulation sont globaux).
- **Pause**, **Passer ce fichier** et **Arrêter** à tout moment (FFmpeg est arrêté immédiatement ; les sous-titres déjà extraits sont gardés) : `pause_extraction`, `resume_extraction`, `skip_extraction`, `cancel_subtitle_extraction`.
- Progression par l'événement `subextract-progress` (limité à un événement / 120 ms) ; le bouton de la barre des tâches Windows reflète l'extraction quand aucun encodage n'est en cours.
- Chaque fichier est lu une seule fois, écrit dans un fichier `.part`, puis renommé une fois complet.
- Pendant l'extraction, la colonne de droite montre l'avancement ; à la fin, le bilan, la raison des échecs et **Copier les chemins**. **Ouvrir le dossier** et **Réessayer** sont en bas de la fenêtre.
- Les sous-titres image (PGS, VobSub) ne peuvent pas être extraits en texte.
- Les sessions d'extraction alimentent Statistiques → Extraction.
