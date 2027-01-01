// goToQueue.ts — « Aller à la File d'attente » (Ctrl+1, icône de la barre de gauche) : ramène à la liste depuis n'importe
// quelle vue (espace, lecteur ou Studio, fiche, lot en cours, synthèse). Rien n'est perdu : les brouillons du Studio
// vivent dans leurs sessions, le lot continue, la synthèse se rouvre depuis la barre du bas.

import { batchSummaryUi } from "#lib/stores/encoding/batchSummaryUi.svelte";
import { renderView } from "#lib/stores/encoding/renderView.svelte";
import { startRecapUi } from "#lib/stores/encoding/startRecapUi.svelte";
import { ficheView } from "./ficheView.svelte";
import { notice } from "./notice.svelte";
import { syncView } from "./syncView.svelte";
import { windows } from "./windows.svelte";

/** Affiché quand une page est demandée pendant la revue avant encodage : la revue ne se quitte que par une décision. */
export const REVIEW_BLOCKS_NAV = "Revue en cours : lancez ou annulez le lot avant de changer de page";

export async function goToQueue(): Promise<void> {
  if (startRecapUi.current) { notice.show(REVIEW_BLOCKS_NAV); return; }
  if (!(await windows.closeAllWindows())) return; // modifications gardées par la fenêtre
  syncView.close();
  ficheView.close();
  renderView.show(false);
  batchSummaryUi.close();
}

/** Une page, le Studio ou la fiche cachent la file, donc aussi la synthèse et le lot en cours. */
const queueCovered = (): boolean => !!windows.current || !!syncView.current || !!ficheView.current;

/** Bouton « Voir le bilan » : ouvre ou ferme la synthèse ; depuis une autre page, revient d'abord à la file. */
export async function toggleBatchSummary(): Promise<void> {
  if (!queueCovered() && batchSummaryUi.opened) { batchSummaryUi.close(); return; }
  await goToQueue();
  if (!queueCovered()) batchSummaryUi.open();
}

/** Idem pour « Lot en cours », pendant un encodage. */
export async function toggleBatchRun(): Promise<void> {
  if (!queueCovered() && renderView.shown) { renderView.show(false); return; }
  await goToQueue();
  if (!queueCovered()) renderView.show(true);
}
