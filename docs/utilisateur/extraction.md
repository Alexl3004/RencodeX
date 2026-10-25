[← Documentation](../README.md)

# Extraction de sous-titres

Raccourci par défaut : `Ctrl+E` (ou bouton **Extraire**). L'extraction ouvre un **tiroir** en deux temps volontairement séparés.

1. **Plan** (`probe_extraction_plan`) : ne touche à rien sur le disque. Pour chaque fichier, l'arbre du plan liste les pistes retenues avec leur **chemin de sortie final** (collisions déjà résolues) : ce que vous voyez est exactement ce qui sera écrit.
2. **Exécution** (`run_extraction`) : un seul processus FFmpeg par fichier (plusieurs `-map`), écriture dans un fichier `.part` puis **renommage atomique**.

## Options

Format, nommage et dossier sont les mêmes réglages que Encodage → Préréglages → Sous-titres.

| Option | Valeurs |
| ------ | ------- |
| Format | SRT ou ASS |
| Nommage | nom source ou nom nettoyé ; fichier produit `<nom>.<langue>.<ext>` |
| Dossier | à côté de la source, Téléchargements ou dossier personnalisé |
| Si le fichier existe | Ignorer · Numéroter · Écraser |

## Contrôle

- **Une seule extraction à la fois** (le PID et le drapeau d'annulation sont globaux).
- **Pause / reprise**, **skip** du fichier courant et **annulation** à tout moment (FFmpeg est tué immédiatement) : `pause_extraction`, `resume_extraction`, `skip_extraction`, `cancel_subtitle_extraction`.
- Progression par l'événement `subextract-progress` (limité à un événement / 120 ms) ; le bouton de la barre des tâches Windows reflète l'extraction quand aucun encodage n'est en cours.
- Après extraction, un résultat par fichier permet d'**ouvrir le dossier** (`reveal_in_explorer`).
- Les sous-titres image (PGS, VobSub) ne peuvent pas être extraits en texte.
- Les sessions d'extraction alimentent Statistiques → Extraction.
