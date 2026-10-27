// libraryReviewUi.svelte.ts — état d'ouverture du tableau « fichier → destination » (store séparé, comme batchSummaryUi :
// le store d'encodage l'ouvre, la modale le rend, sans se connaître). `ask` attend la décision de l'utilisateur.

import type { ReviewPhase, ReviewRow } from "./libraryReview";

export interface LibraryReviewState {
  phase: ReviewPhase;
  rows: ReviewRow[];
  /** Appelé une fois, à la fermeture : les clés cochées, ou `null` si l'utilisateur annule. */
  settle: (keys: string[] | null) => void;
}

let current = $state<LibraryReviewState | null>(null);

export const libraryReviewUi = {
  get current() { return current; },

  /**
   * Ouvre le tableau et attend. Résout avec les clés cochées, ou `null` (annulé / fermé). Une demande déjà ouverte est
   * annulée (`null`) plutôt qu'empilée.
   */
  ask(phase: Exclude<ReviewPhase, "recap">, rows: ReviewRow[]): Promise<string[] | null> {
    current?.settle(null);
    return new Promise((resolve) => {
      current = { phase, rows, settle: (keys) => { current = null; resolve(keys); } };
    });
  },

  /** Ouvre le récapitulatif (lecture seule) sans attendre. */
  showRecap(rows: ReviewRow[]) {
    current?.settle(null);
    current = { phase: "recap", rows, settle: () => { current = null; } };
  },

  /** Ferme sans décision (équivaut à annuler). */
  close() { current?.settle(null); },
};
