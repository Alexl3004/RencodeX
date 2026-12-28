// outputTrackViews.ts — pistes de la SORTIE d'un fichier (après sélection des langues, éditions, règles de codec des
// sous-titres) : même contexte que l'onglet Pistes. Partagé par le Résumé de l'inspecteur et l'aperçu rapide.

import type { AppFile } from "#lib/stores/types";
import { fileTracksOf } from "./fileTracks";

export const outputTrackViews = (f: AppFile) => fileTracksOf(f).views.after;
