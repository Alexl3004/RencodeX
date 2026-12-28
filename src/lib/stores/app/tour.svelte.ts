// ─────────────────────────────────────────────────────────────────────────────
// tour.svelte.ts — visite guidée en 4 étapes. Lancée à la demande : dernière page de l'assistant de premier lancement,
// Aide › Visite guidée, Aide › À propos. Elle réactive aussi les conseils (`tips.svelte.ts`), qui prennent la suite.
//
// Le rendu est dans `ui/TourOverlay.svelte` ; les étapes et leurs textes dans `tourModel.ts`.
// ─────────────────────────────────────────────────────────────────────────────

import { encoder } from "#lib/stores/encoder.svelte";
import { isSourceActionEffective } from "#lib/stores/encoding/sourceAction";
import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
import { inspectorPanel } from "./inspectorPanel.svelte";
import { tips } from "./tips.svelte";
import { tourSteps, type TourStepDef } from "./tourModel";

function createTour() {
  let visible = $state(false);
  let index = $state(0);
  /** Étapes figées au départ : elles ne changent pas sous les yeux si un fichier finit d'être analysé. */
  let steps = $state.raw<readonly TourStepDef[]>([]);

  function start() {
    steps = tourSteps({
      files: encoder.files.length,
      inspector: inspectorPanel.shown,
      encoding: encoder.encoding,
      recap: prefs.startRecapAuto,
      source: isSourceActionEffective(prefs.verifyEnabled, prefs.sourceAction) ? prefs.sourceAction : "keep",
    });
    index = 0;
    visible = true;
    tips.arm();
  }

  function close() { visible = false; }
  function next() { if (index >= steps.length - 1) close(); else index += 1; }
  function back() { if (index > 0) index -= 1; }

  return {
    get visible() { return visible; },
    get index()   { return index; },
    get step()    { return steps[index]; },
    get count()   { return steps.length; },
    get isFirst() { return index === 0; },
    get isLast()  { return index >= steps.length - 1; },
    start, next, back, close,
  };
}

export const tour = createTour();
