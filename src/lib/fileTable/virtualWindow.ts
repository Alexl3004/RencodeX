// virtualWindow.ts — fenêtrage des lignes de la liste de fichiers (virtualisée, hauteur de ligne fixe).
// Plus d'en-tête collant : la première ligne commence à scrollTop = 0.
// Fonctions pures, testables sans DOM ni runes.

/** Au-delà de ce nombre de lignes, la liste ne monte que celles proches de la zone visible. */
export const VIRTUAL_MIN = 120;
/** Lignes montées en plus, au-dessus et en dessous de la zone visible (défilement fluide). */
export const OVERSCAN = 12;

export interface WindowInput {
  total: number;
  scrollTop: number;
  viewH: number;
  rowH: number;
}

export interface RowWindow {
  virtual: boolean;
  start: number;
  /** Exclu. */
  end: number;
  padTop: number;
  padBottom: number;
}

export function computeWindow(i: WindowInput, min = VIRTUAL_MIN, overscan = OVERSCAN): RowWindow {
  if (i.total <= min || i.rowH <= 0) {
    return { virtual: false, start: 0, end: i.total, padTop: 0, padBottom: 0 };
  }
  const first = Math.floor(i.scrollTop / i.rowH) - overscan;
  const start = Math.min(Math.max(0, first), i.total - 1);
  const last = Math.ceil((i.scrollTop + i.viewH) / i.rowH) + overscan;
  const end = Math.min(i.total, Math.max(start + 1, last));
  return { virtual: true, start, end, padTop: start * i.rowH, padBottom: (i.total - end) * i.rowH };
}

/**
 * Position de défilement qui rend la ligne `index` visible (« nearest »), ou null si elle l'est déjà.
 */
export function scrollTargetForRow(
  index: number,
  i: { scrollTop: number; clientHeight: number; rowH: number },
): number | null {
  const top = index * i.rowH;
  const bottom = top + i.rowH;
  if (top < i.scrollTop) return top;
  if (bottom > i.scrollTop + i.clientHeight) return Math.max(0, bottom - i.clientHeight);
  return null;
}

// ── Liste mixte : en-têtes de groupe (hauteur propre) + lignes de fichiers ───────────────────────────────

/**
 * Positions verticales des items : `offsets[i]` = haut de l'item i, `offsets[n]` = hauteur totale.
 * `isGroup[i]` = l'item i est un en-tête (hauteur `groupH`), sinon une ligne (`rowH`).
 */
export function buildOffsets(isGroup: readonly boolean[], rowH: number, groupH: number): number[] {
  const out = new Array<number>(isGroup.length + 1);
  let y = 0;
  for (let i = 0; i < isGroup.length; i++) {
    out[i] = y;
    y += isGroup[i] ? groupH : rowH;
  }
  out[isGroup.length] = y;
  return out;
}

/** Comme `buildOffsets`, pour des hauteurs quelconques (repli / dépli en cours). */
export function offsetsOf(heights: readonly number[]): number[] {
  const out = [0];
  for (const h of heights) out.push(out[out.length - 1] + h);
  return out;
}

/** Index de l'item qui contient la position `y` (borné à [0, n-1]) — recherche dichotomique. */
export function itemIndexAt(offsets: readonly number[], y: number): number {
  const n = offsets.length - 1;
  if (n <= 0) return 0;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Même contrat que `computeWindow`, pour des items de hauteurs différentes (`offsets` de `buildOffsets`). */
export function computeItemWindow(
  offsets: readonly number[],
  scrollTop: number,
  viewH: number,
  min = VIRTUAL_MIN,
  overscan = OVERSCAN,
): RowWindow {
  const total = offsets.length - 1;
  if (total <= min) return { virtual: false, start: 0, end: total, padTop: 0, padBottom: 0 };
  const first = itemIndexAt(offsets, Math.max(0, scrollTop));
  const last = itemIndexAt(offsets, Math.max(0, scrollTop + viewH));
  const start = Math.max(0, first - overscan);
  const end = Math.min(total, Math.max(start + 1, last + 1 + overscan));
  return { virtual: true, start, end, padTop: offsets[start], padBottom: offsets[total] - offsets[end] };
}

/**
 * Position de défilement qui rend visible l'item [top, top + height] (« nearest »), ou null s'il l'est déjà.
 * `stickyH` = hauteur de l'en-tête collant, qui masque le haut de la zone visible.
 */
export function scrollTargetForSpan(
  top: number,
  height: number,
  i: { scrollTop: number; clientHeight: number; stickyH?: number },
): number | null {
  const sticky = i.stickyH ?? 0;
  if (top < i.scrollTop + sticky) return Math.max(0, top - sticky);
  const bottom = top + height;
  if (bottom > i.scrollTop + i.clientHeight) return Math.max(0, bottom - i.clientHeight);
  return null;
}
