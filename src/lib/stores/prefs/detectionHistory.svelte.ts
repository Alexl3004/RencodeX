// detectionHistory.svelte.ts — état réactif de l'historique des requêtes TMDB (mémoire seulement).
// Module autonome : `filesStore` y écrit, la page Paramètres › Détection › Historique le lit (aucun cycle d'import).
import { HISTORY_MAX, pushEntries, type HistoryEntry, type NewHistoryEntry } from "./detectionHistory";

function createDetectionHistory() {
  let entries = $state.raw<readonly HistoryEntry[]>([]);
  let seq = 0;

  function record(items: readonly NewHistoryEntry[]) {
    if (items.length === 0) return;
    const at = Date.now();
    entries = pushEntries(entries, items.map((i) => ({ ...i, id: ++seq, at })), HISTORY_MAX);
  }

  return {
    get entries() { return entries; },
    record,
    clear() { entries = []; },
  };
}

export const detectionHistory = createDetectionHistory();
