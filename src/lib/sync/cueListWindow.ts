// Fenêtrage de la liste du Studio : lignes de hauteur fixe, seules les visibles sont dans la page (des milliers de
// répliques). Pur (aucune dépendance Svelte), testable seul.

export interface CueWindowInput {
  total: number;
  scrollTop: number;
  viewH: number;
  rowH: number;
  overscan?: number;
}

export interface CueWindow {
  start: number;
  end: number;
  padTop: number;
  padBottom: number;
}

export function cueWindow({ total, scrollTop, viewH, rowH, overscan = 8 }: CueWindowInput): CueWindow {
  if (total <= 0 || rowH <= 0) return { start: 0, end: 0, padTop: 0, padBottom: 0 };
  const at = (y: number) => Math.min(total - 1, Math.max(0, Math.floor(y / rowH)));
  const start = Math.max(0, at(scrollTop) - overscan);
  const end = Math.min(total, at(scrollTop + viewH) + 1 + overscan);
  return { start, end, padTop: start * rowH, padBottom: (total - end) * rowH };
}

/** Défilement qui amène la ligne `index` au milieu de la liste, ou `null` si elle est déjà entièrement visible. */
export function scrollToRow({ scrollTop, viewH, rowH }: CueWindowInput, index: number): number | null {
  const top = index * rowH;
  if (top >= scrollTop && top + rowH <= scrollTop + viewH) return null;
  return Math.max(0, top - (viewH - rowH) / 2);
}
