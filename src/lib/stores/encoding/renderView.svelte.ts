// renderView.svelte.ts — vue « Lot en cours » (RunReview) pendant un encodage (état d'affichage seul).
// `shown` = vue demandée ; elle s'affiche À LA PLACE de la file, comme la revue avant encodage et la synthèse de fin.
//   · s'ouvre au lancement du lot si le réglage « Lot en cours au lancement » est actif (`encoder.batchRunAuto`) ;
//   · se referme à la fin du lot : le bilan est la synthèse de fin (EndReview, `batchSummaryUi`), sinon la file revient.
// `sync()` est appelé par l'effet de la file (FileTable) qui suit `encoder.encoding`.

import { encoder } from "#lib/stores/encoder.svelte";

class RenderView {
  /** Vue « Lot en cours » demandée (affichée seulement pendant un encodage). */
  shown = $state(false);
  private wasEncoding = false;

  sync(encoding: boolean) {
    if (encoding && !this.wasEncoding) this.shown = encoder.batchRunAuto;
    if (!encoding && this.wasEncoding) this.shown = false;
    this.wasEncoding = encoding;
  }
  show(v: boolean) { this.shown = v; }
  /** La vue ne montre que le lot en cours. */
  get available(): boolean { return encoder.encoding; }
}

export const renderView = new RenderView();
