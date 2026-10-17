// trackSelection.ts
// Sélection multiple des pistes du panneau « Pistes » (façon explorateur / MKVToolNix) :
//   clic = une seule piste · Ctrl/Cmd+clic = ajoute / retire · Maj+clic = plage depuis l'ancre.
// Pur (aucune dépendance Svelte / Tauri) → testable seul.

export interface TrackSelection {
  /** Index de flux sélectionnés (sans doublon). */
  picked: number[];
  /** Dernière piste cliquée sans Maj : point de départ des plages. */
  anchor: number | null;
}

export const EMPTY_SELECTION: TrackSelection = Object.freeze({ picked: [], anchor: null }) as TrackSelection;

export interface ClickModifiers {
  ctrl: boolean;
  shift: boolean;
}

/**
 * Nouvelle sélection après un clic sur la piste `index`.
 * `order` = index de flux des pistes sélectionnables, dans l'ordre d'AFFICHAGE.
 * `current` = piste « active » avant le clic (elle devient la 1re de la sélection si on commence
 * par Ctrl+clic sans rien avoir choisi).
 */
export function clickSelection(
  sel: TrackSelection,
  order: readonly number[],
  index: number,
  mods: ClickModifiers,
  current: number | null = null,
): TrackSelection {
  if (!order.includes(index)) return sel;
  const base = sel.picked.length === 0 && current !== null && order.includes(current) ? [current] : sel.picked;

  if (mods.shift) {
    const from = sel.anchor !== null && order.includes(sel.anchor) ? sel.anchor : (current ?? index);
    const a = order.indexOf(from);
    const b = order.indexOf(index);
    const range = order.slice(Math.min(a, b), Math.max(a, b) + 1);
    const picked = mods.ctrl ? [...new Set([...base, ...range])] : range;
    return { picked, anchor: from };
  }
  if (mods.ctrl) {
    const picked = base.includes(index) ? base.filter((i) => i !== index) : [...base, index];
    return { picked, anchor: index };
  }
  return { picked: [index], anchor: index };
}

/** Ne garde que les pistes qui existent encore, dans l'ordre d'affichage. */
export function pruneSelection(sel: TrackSelection, order: readonly number[]): number[] {
  const keep = new Set(sel.picked);
  return order.filter((i) => keep.has(i));
}
