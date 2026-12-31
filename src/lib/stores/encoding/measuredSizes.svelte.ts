// measuredSizes.svelte.ts — tailles MESURÉES par fichier et par réglages (ALE-148) : un encodage déjà fait, sinon un essai.
// Elles remplacent la moyenne de l'historique dans la file, la fiche, la revue et le total. Gardées d'un lancement à
// l'autre dans le stockage local (sans stockage : en mémoire). Règles de priorité dans #lib/fileTable/measuredSize.

import { addMeasure, findMeasure, parseMeasures, type MeasuredSize, type MeasureSource } from "#lib/fileTable/measuredSize";
import type { EstimateSettings } from "#lib/fileTable/outputEstimate";

const KEY = "rencodex.measuredSizes";

let list = $state.raw<readonly MeasuredSize[]>((() => {
  try { return parseMeasures(localStorage.getItem(KEY)); } catch { return []; }
})());

export const measuredSizes = {
  record(path: string, sourceMb: number, settings: EstimateSettings, outMb: number, from: MeasureSource) {
    list = addMeasure(list, path, sourceMb, settings, outMb, from);
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* stockage indisponible : gardé en mémoire */ }
  },
  find: (path: string, sourceMb: number, settings: EstimateSettings) => findMeasure(list, path, sourceMb, settings),
};
