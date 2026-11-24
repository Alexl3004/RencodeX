// renderView.svelte.ts — panneau « Lot » (LotPanel, ex-vue « Rendu ») pendant un encodage, puis « Bilan » du lot
// terminé (état d'affichage seul). `shown` = panneau ouvert ; il se pose au-dessus de la barre du bas.
//   · s'ouvre au lancement du lot si « Ouvrir au lancement » (préférence retenue) ;
//   · à la fin du lot, si elle est affichée, elle devient le bilan (la fenêtre « Synthèse du lot » ne s'ouvre pas en
//     plus) ; le bilan reste disponible jusqu'au lot suivant ou au retrait des fichiers du lot (`batchRun`).
// `sync()` est appelé par l'effet de la file (FileTable) qui suit `encoder.encoding`.

import { encoder } from "#lib/stores/encoder.svelte";
import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
import { batchSummaryUi } from "#lib/stores/encoding/batchSummaryUi.svelte";

const AUTO_KEY = "rencodex.renderView.autoOpen";
const HEIGHT_KEY = "rencodex.lotPanel.height";
function readHeight(): number | null {
  try {
    const v = typeof localStorage === "undefined" ? null : Number(localStorage.getItem(HEIGHT_KEY));
    return v && Number.isFinite(v) && v > 0 ? v : null;
  } catch { return null; }
}
function readAuto(): boolean {
  try { return typeof localStorage === "undefined" || localStorage.getItem(AUTO_KEY) !== "0"; } catch { return true; }
}

class RenderView {
  /** Vue Rendu / Bilan demandée (affichée pendant un encodage, ou tant qu'un lot terminé est disponible). */
  shown = $state(false);
  /** Ouvrir la vue Rendu au lancement d'un lot. */
  autoOpen = $state(readAuto());
  /** Hauteur du panneau Lot choisie à la poignée (px) ; `null` = hauteur par défaut. Persistée. */
  height = $state<number | null>(readHeight());
  private wasEncoding = false;

  sync(encoding: boolean) {
    if (encoding && !this.wasEncoding) this.shown = this.autoOpen;
    // Fin du lot : la vue affichée devient le bilan, à la place de la fenêtre de synthèse.
    if (!encoding && this.wasEncoding && this.shown) batchSummaryUi.close();
    this.wasEncoding = encoding;
  }
  show(v: boolean) { this.shown = v; }
  /** Encodage en cours, ou lot terminé dont le bilan est encore disponible. */
  get available(): boolean { return encoder.encoding || batchRun.ended; }
  /** Bilan d'un lot terminé (plutôt que le rendu en direct). */
  get isBilan(): boolean { return !encoder.encoding && batchRun.ended; }
  setHeight(v: number | null) {
    this.height = v;
    try {
      if (v === null) localStorage.removeItem(HEIGHT_KEY);
      else localStorage.setItem(HEIGHT_KEY, String(Math.round(v)));
    } catch { /* stockage indisponible : réglage gardé en mémoire */ }
  }
  setAutoOpen(v: boolean) {
    this.autoOpen = v;
    try { localStorage.setItem(AUTO_KEY, v ? "1" : "0"); } catch { /* stockage indisponible : réglage gardé en mémoire */ }
  }
}

export const renderView = new RenderView();
