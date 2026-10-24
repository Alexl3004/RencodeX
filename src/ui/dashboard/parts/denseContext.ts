// denseContext.ts — StatsFrame publie son mode `dense` aux composants qui ne peuvent pas le lire en CSS pur
// (CompressionChart : la hauteur du tracé SVG entre dans les coordonnées, un simple `height` CSS déformerait le texte).
// Tout le reste (cartes KPI, grilles, barres) réagit par variables CSS posées par `.frame--dense`.

export const DENSE_KEY = Symbol("stats-dense");

export interface DenseCtx {
  readonly dense: boolean;
}
