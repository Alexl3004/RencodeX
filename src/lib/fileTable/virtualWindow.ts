// virtualWindow.ts — fenêtrage des lignes du tableau (liste virtualisée à hauteur de ligne fixe).
// Fonctions pures, testables sans DOM ni runes.

/** Au-delà de ce nombre de lignes, le tableau ne monte que celles proches de la zone visible. */
export const VIRTUAL_MIN = 120;
/** Lignes montées en plus, au-dessus et en dessous de la zone visible (défilement fluide). */
export const OVERSCAN = 12;

export interface WindowInput {
  total: number;
  scrollTop: number;
  viewH: number;
  rowH: number;
  /** Hauteur de l'en-tête collant (les lignes commencent juste en dessous). */
  headH: number;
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
  const first = Math.floor((i.scrollTop - i.headH) / i.rowH) - overscan;
  const start = Math.min(Math.max(0, first), i.total - 1);
  const last = Math.ceil((i.scrollTop - i.headH + i.viewH) / i.rowH) + overscan;
  const end = Math.min(i.total, Math.max(start + 1, last));
  return { virtual: true, start, end, padTop: start * i.rowH, padBottom: (i.total - end) * i.rowH };
}

/**
 * Position de défilement qui rend la ligne `index` visible (« nearest »), ou null si elle l'est déjà.
 * L'en-tête collant recouvre le haut de la zone visible.
 */
export function scrollTargetForRow(
  index: number,
  i: { scrollTop: number; clientHeight: number; rowH: number; headH: number },
): number | null {
  const top = i.headH + index * i.rowH;
  const bottom = top + i.rowH;
  if (top < i.scrollTop + i.headH) return Math.max(0, top - i.headH);
  if (bottom > i.scrollTop + i.clientHeight) return Math.max(0, bottom - i.clientHeight);
  return null;
}
