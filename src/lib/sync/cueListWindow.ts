// Fenêtrage de la liste des répliques du calage : lignes de hauteur fixe, sauf la réplique sélectionnée, ouverte sur
// place (éditeur intégré) et donc plus haute. Pur (aucune dépendance Svelte), testable seul.

export interface CueWindowInput {
  total: number;
  scrollTop: number;
  viewH: number;
  rowH: number;
  /** Position (dans la liste affichée) de la ligne ouverte, ou `null`. */
  expanded: number | null;
  /** Hauteur AJOUTÉE par l'éditeur sous la ligne ouverte. */
  expandedH: number;
  overscan?: number;
}

export interface CueWindow {
  start: number;
  end: number;
  padTop: number;
  padBottom: number;
}

const extra = (i: CueWindowInput) => (i.expanded !== null && i.expanded < i.total ? Math.max(0, i.expandedH) : 0);

/** Haut de la ligne `index`. */
export function rowTop(i: CueWindowInput, index: number): number {
  return index * i.rowH + (i.expanded !== null && index > i.expanded ? extra(i) : 0);
}

/** Hauteur de la ligne `index` (éditeur compris pour la ligne ouverte). */
export function rowHeight(i: CueWindowInput, index: number): number {
  return i.rowH + (index === i.expanded ? extra(i) : 0);
}

/** Ligne sous l'ordonnée `y` (bornée à la liste). */
export function indexAt(i: CueWindowInput, y: number): number {
  if (i.total <= 0 || i.rowH <= 0) return 0;
  const e = extra(i);
  let k: number;
  if (i.expanded === null || e === 0 || y < rowTop(i, i.expanded)) k = Math.floor(y / i.rowH);
  else if (y < rowTop(i, i.expanded) + i.rowH + e) k = i.expanded;
  else k = Math.floor((y - e) / i.rowH);
  return Math.min(i.total - 1, Math.max(0, k));
}

export function cueWindow(i: CueWindowInput): CueWindow {
  const overscan = i.overscan ?? 8;
  if (i.total <= 0 || i.rowH <= 0) return { start: 0, end: 0, padTop: 0, padBottom: 0 };
  const start = Math.max(0, indexAt(i, i.scrollTop) - overscan);
  const end = Math.min(i.total, indexAt(i, i.scrollTop + i.viewH) + 1 + overscan);
  const totalH = i.total * i.rowH + extra(i);
  return { start, end, padTop: rowTop(i, start), padBottom: Math.max(0, totalH - rowTop(i, end)) };
}

/** Défilement qui rend la ligne `index` entièrement visible (au plus près), ou `null` si elle l'est déjà. */
export function scrollToRow(i: CueWindowInput, index: number): number | null {
  const top = rowTop(i, index);
  const bottom = top + rowHeight(i, index);
  if (top < i.scrollTop) return top;
  if (bottom > i.scrollTop + i.viewH) return Math.max(0, Math.min(top, bottom - i.viewH));
  return null;
}
