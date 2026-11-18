// renderView.svelte.ts — vue « Rendu » de la colonne centrale pendant un encodage (état d'affichage seul).
//   · s'ouvre au lancement du lot si « Ouvrir au lancement » (préférence retenue), revient à la file à la fin ;
//   · la bascule « File d'attente / Rendu » n'existe que pendant l'encodage.
// `sync()` est appelé par l'effet de la file (FileTable) qui suit `encoder.encoding`.

const AUTO_KEY = "rencodex.renderView.autoOpen";
function readAuto(): boolean {
  try { return typeof localStorage === "undefined" || localStorage.getItem(AUTO_KEY) !== "0"; } catch { return true; }
}

class RenderView {
  /** Vue Rendu demandée (n'est affichée que pendant un encodage). */
  shown = $state(false);
  /** Ouvrir la vue Rendu au lancement d'un lot. */
  autoOpen = $state(readAuto());
  private wasEncoding = false;

  sync(encoding: boolean) {
    if (encoding && !this.wasEncoding) this.shown = this.autoOpen;
    if (!encoding && this.wasEncoding) this.shown = false;
    this.wasEncoding = encoding;
  }
  show(v: boolean) { this.shown = v; }
  setAutoOpen(v: boolean) {
    this.autoOpen = v;
    try { localStorage.setItem(AUTO_KEY, v ? "1" : "0"); } catch { /* stockage indisponible : réglage gardé en mémoire */ }
  }
}

export const renderView = new RenderView();
