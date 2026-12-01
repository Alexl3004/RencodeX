// waveform.ts — forme d'onde de la frise du Studio : pics de la piste audio (100 par seconde, 0..255, calculés par
// le backend `audio_peaks`) réduits aux colonnes de la fenêtre visible. Logique pure.

/** Pics par seconde fournis par le backend (une tranche = 10 ms). */
export const PEAKS_PER_SEC = 100;

/** Ce que la frise affiche : pics (ou chargement / erreur) et décalage appliqué à l'audio (ms, positif = plus tard). */
export interface WaveView {
  peaks: Uint8Array | null;
  loading: boolean;
  /** 0..1 pendant le calcul (les pics déjà connus sont affichés), `null` sinon. */
  progress?: number | null;
  error: string | null;
  offsetMs: number;
}

/**
 * Niveau de référence de la piste : 98e centile des pics (les crêtes isolées n'écrasent pas le reste). Une piste
 * mixée bas (fond musical, parole) occupe ainsi toute la hauteur de la rangée.
 */
export function waveRef(peaks: Uint8Array): number {
  if (peaks.length === 0) return 255;
  const hist = new Uint32Array(256);
  for (const v of peaks) hist[v]++;
  let left = Math.floor(peaks.length * 0.02);
  for (let v = 255; v > 0; v--) {
    left -= hist[v];
    if (left < 0) return v;
  }
  return 1;
}

/**
 * Hauteurs (0..1) de `cols` colonnes couvrant [startMs, endMs[ : pic maximum de chaque colonne rapporté au niveau de
 * référence `ref` (voir `waveRef`), légèrement comprimé. L'audio décalé de `offsetMs` est montré décalé d'autant.
 */
export function waveColumns(peaks: Uint8Array, startMs: number, endMs: number, cols: number, offsetMs = 0, ref = 255): number[] {
  const out = new Array<number>(cols).fill(0);
  const span = endMs - startMs;
  if (cols <= 0 || span <= 0 || peaks.length === 0) return out;
  const per = 1000 / PEAKS_PER_SEC;
  for (let c = 0; c < cols; c++) {
    const a = startMs + (span * c) / cols - offsetMs;
    const b = startMs + (span * (c + 1)) / cols - offsetMs;
    let i0 = Math.max(0, Math.floor(a / per));
    const i1 = Math.min(peaks.length, Math.ceil(b / per));
    let m = 0;
    for (; i0 < i1; i0++) if (peaks[i0] > m) m = peaks[i0];
    out[c] = Math.min(1, Math.pow(m / Math.max(1, ref), 0.8));
  }
  return out;
}

/** Chemin SVG (viewBox `0 0 cols 100`) : une barre centrée par colonne, hauteur minimale d'un trait. */
export function wavePath(heights: readonly number[]): string {
  let d = "";
  for (let c = 0; c < heights.length; c++) {
    const h = Math.max(2, heights[c] * 100);
    d += `M${c} ${((100 - h) / 2).toFixed(1)}h0.8v${h.toFixed(1)}h-0.8z`;
  }
  return d;
}
