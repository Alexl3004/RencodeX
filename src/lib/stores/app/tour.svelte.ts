// ─────────────────────────────────────────────────────────────────────────────
// tour.svelte.ts — visite guidée de l'application (9 bulles), proposée une seule fois après
// l'assistant de premier lancement (« Terminer »). Rejouable depuis Paramètres › FFmpeg.
//
// Un utilisateur existant, ou qui a passé l'assistant, ne la voit pas d'office.
// Le rendu est dans `ui/TourOverlay.svelte` ; la logique pure dans `tourModel.ts`.
// ─────────────────────────────────────────────────────────────────────────────

import { TOUR_DONE_KEY, TOUR_STEPS, TOUR_STEP_COUNT, clampTourIndex } from "./tourModel";

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* stockage indisponible */ }
}

function createTour() {
  let visible = $state(false);
  let index   = $state(0);

  function start() { index = 0; visible = true; }

  /** Lance la visite si elle n'a jamais été vue. Retourne `true` si elle démarre. */
  function maybeStart(): boolean {
    if (read(TOUR_DONE_KEY)) return false;
    start();
    return true;
  }

  /** Abandonne la visite SANS la marquer comme vue (elle n'a pas pu démarrer : une fenêtre refuse de se fermer). */
  function cancel() { visible = false; }

  function close() {
    write(TOUR_DONE_KEY, "1");
    visible = false;
  }

  function next() { if (index >= TOUR_STEP_COUNT - 1) close(); else index = clampTourIndex(index + 1); }
  function back() { index = clampTourIndex(index - 1); }

  return {
    get visible() { return visible; },
    get index()   { return index; },
    get step()    { return TOUR_STEPS[clampTourIndex(index)]; },
    get count()   { return TOUR_STEP_COUNT; },
    get isFirst() { return index === 0; },
    get isLast()  { return index >= TOUR_STEP_COUNT - 1; },
    start, maybeStart, next, back, cancel,
    /** « Passer la visite » ou fin de parcours : ne se rouvre plus tout seul. */
    close,
  };
}

export const tour = createTour();
