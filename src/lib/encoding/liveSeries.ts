// liveSeries.ts — courbes en direct de « Lot en cours » (vitesse, processeur, carte graphique, encodeur).
// Pur : garde les derniers relevés et les place dans le repère du graphique. Un relevé absent (`null`) coupe la courbe.

/** Points gardés : 2 minutes, à un relevé toutes les 2 s. */
export const SERIES_LENGTH = 60;

export type Series = readonly (number | null)[];

/** Ajoute un relevé, le plus ancien sort. */
export function pushSample(series: Series, value: number | null): Series {
  return [...series, value !== null && Number.isFinite(value) ? value : null].slice(-SERIES_LENGTH);
}

/** Maximum de l'échelle quand la mesure n'en a pas (vitesse) : un peu au-dessus du plus haut relevé. */
export function autoMax(series: Series): number {
  return Math.max(0, ...series.map((v) => v ?? 0)) * 1.1 || 1;
}

/**
 * Tronçons de la courbe dans un repère `width` × `height` (origine en haut à gauche) : le dernier relevé est au bord
 * droit, la courbe avance vers la gauche. `line` = points du trait, `area` = même tronçon fermé sur la base.
 * Un relevé isolé (rien avant ni après) ne fait pas de trait.
 */
export function chartSegments(series: Series, max: number, width: number, height: number): { line: string; area: string }[] {
  const step = width / (SERIES_LENGTH - 1);
  const x0 = width - (series.length - 1) * step;
  const y = (v: number) => height - 1 - Math.min(1, Math.max(0, v / (max || 1))) * (height - 2);
  const out: { line: string; area: string }[] = [];
  let run: [number, number][] = [];
  const flush = () => {
    if (run.length > 1) {
      const line = run.map(([x, v]) => `${x.toFixed(1)},${y(v).toFixed(1)}`).join(" ");
      out.push({ line, area: `${run[0][0].toFixed(1)},${height} ${line} ${run[run.length - 1][0].toFixed(1)},${height}` });
    }
    run = [];
  };
  series.forEach((v, i) => { if (v === null) flush(); else run.push([x0 + i * step, v]); });
  flush();
  return out;
}
