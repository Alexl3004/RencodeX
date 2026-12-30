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
