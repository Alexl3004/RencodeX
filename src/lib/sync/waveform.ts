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
  /** Niveau de référence calculé sur les seules parties connues (pendant le calcul) ; absent = toute la piste. */
  level?: number | null;
}

/** Tranches [start, end[ (en pics) déjà connues. */
export interface PeakSpan { start: number; end: number }

/** `spans` augmenté de `add`, trié et fusionné. */
export function addSpan(spans: readonly PeakSpan[], add: PeakSpan): PeakSpan[] {
  if (add.end <= add.start) return [...spans];
  const out: PeakSpan[] = [];
  for (const s of [...spans, add].sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out;
}

/** Première fenêtre demandée autour de la tête de lecture (petite : réponse immédiate), puis la fenêtre élargie. */
const NEAR_SECS = 20;
const WIDE_SECS = 75;

/**
 * Fenêtre (en secondes entières) à calculer d'abord autour de `posSecs`, ou `null` si la zone visible est déjà connue.
 * D'abord ±20 s (zoom 10 s et 30 s), puis ±75 s (zoom 2 min).
 */
export function windowToLoad(spans: readonly PeakSpan[], posSecs: number, durationSecs: number): { start: number; secs: number } | null {
  if (durationSecs <= 0) return null;
  const pos = Math.min(Math.max(0, posSecs), durationSecs);
  for (const [need, half] of [[15, NEAR_SECS], [60, WIDE_SECS]]) {
    // 1 s de marge en fin de fichier : l'audio s'arrête souvent un peu avant la durée annoncée.
    const a = Math.max(0, pos - need) * PEAKS_PER_SEC;
    const b = Math.max(0, Math.min(durationSecs - 1, pos + need)) * PEAKS_PER_SEC;
    if (b <= a || spans.some((s) => s.start <= a && s.end >= b)) continue;
    const start = Math.max(0, Math.floor(pos - half));
    return { start, secs: Math.ceil(Math.min(durationSecs, pos + half)) - start };
  }
  return null;
}

/**
 * Niveau de référence de la piste : 98e centile des pics (les crêtes isolées n'écrasent pas le reste). Une piste
 * mixée bas (fond musical, parole) occupe ainsi toute la hauteur de la rangée.
 */
export function waveRef(peaks: Uint8Array, spans: readonly PeakSpan[] = [{ start: 0, end: peaks.length }]): number {
  const hist = new Uint32Array(256);
  let count = 0;
  for (const s of spans) {
    const end = Math.min(s.end, peaks.length);
    for (let i = s.start; i < end; i++) hist[peaks[i]]++;
    count += Math.max(0, end - s.start);
  }
  if (count === 0) return 255;
  let left = Math.floor(count * 0.02);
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

/**
 * Barres calées sur le temps ABSOLU (et non sur le bord de la fenêtre) : pendant la lecture, la fenêtre glisse en
 * continu ; si les colonnes suivaient son bord, chaque barre changerait de hauteur à chaque image (scintillement).
 * Ici une barre couvre toujours la même tranche de temps et le dessin est seulement décalé de `shift` colonne (0..1).
 */
export function waveBins(peaks: Uint8Array, startMs: number, endMs: number, cols: number, offsetMs = 0, ref = 255): { heights: number[]; shift: number } {
  const span = endMs - startMs;
  if (cols <= 0 || span <= 0) return { heights: [], shift: 0 };
  const binMs = span / cols;
  const first = Math.floor(startMs / binMs);
  const shift = startMs / binMs - first;
  const heights = waveColumns(peaks, first * binMs, (first + cols + 1) * binMs, cols + 1, offsetMs, ref);
  return { heights, shift };
}

/**
 * Chemin SVG (viewBox `0 0 cols 100`) : enveloppe pleine et CONTINUE, symétrique autour du milieu, décalée de `shift`.
 * Pas de barres séparées : les fins espaces entre barres, à des positions sous le pixel, scintillaient au défilement.
 * Épaisseur minimale d'un trait pour que le silence reste visible.
 */
export function wavePath(heights: readonly number[], shift = 0): string {
  if (heights.length === 0) return "";
  const half = (h: number) => Math.max(1, h * 100) / 2;
  const x = (c: number) => (c + 0.5 - shift).toFixed(3);
  let top = "";
  let bottom = "";
  for (let c = 0; c < heights.length; c++) {
    const h = half(heights[c]);
    top += `${c === 0 ? "M" : "L"}${x(c)} ${(50 - h).toFixed(1)}`;
  }
  for (let c = heights.length - 1; c >= 0; c--) {
    bottom += `L${x(c)} ${(50 + half(heights[c])).toFixed(1)}`;
  }
  return `${top}${bottom}Z`;
}
