// columnWidths.ts — largeurs (px) des colonnes du tableau, modèle « Explorateur » :
// chaque colonne (Nom comprise) a une largeur en px ; agrandir une colonne décale les suivantes
// vers la droite (la poignée suit donc la souris). Si la somme est plus petite que le conteneur,
// le reste est une zone vide en fin de ligne (colonne « filler » côté UI) ; si elle est plus
// grande, le conteneur défile horizontalement.
// Fonctions pures, sans effet de bord ni dépendance UI / stockage.

import { COLUMNS, COLUMN_IDS, columnDef, type ColumnId } from "./columns";

export type ColumnWidths = Record<ColumnId, number>;

/** Largeur minimale de Nom (px). */
export const NAME_MIN = columnDef("name").min;

export interface ComputeOptions {
  /** Colonnes affichées. Défaut : toutes. Sert à `totalWidth`, pas à la largeur de chaque colonne. */
  visible?: readonly ColumnId[];
}

const isFiniteNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Largeurs d'usine. */
export function defaultWidths(): ColumnWidths {
  const out = {} as ColumnWidths;
  for (const c of COLUMNS) out[c.id] = c.default;
  return out;
}

/** Remonte chaque colonne à son minimum ; valeur non finie → défaut. */
export function clampWidths(widths: ColumnWidths): ColumnWidths {
  const out = { ...widths };
  for (const c of COLUMNS) {
    const v = widths[c.id];
    out[c.id] = isFiniteNum(v) ? Math.max(c.min, v) : c.default;
  }
  return out;
}

/** Largeurs appliquées : override (borné au min) ou défaut. Les colonnes masquées gardent leur largeur mémorisée. */
export function computeWidths(overrides: Partial<Record<ColumnId, number>> = {}): ColumnWidths {
  const out = {} as ColumnWidths;
  for (const c of COLUMNS) {
    const o = overrides[c.id];
    out[c.id] = Math.max(c.min, isFiniteNum(o) ? Math.round(o) : c.default);
  }
  return out;
}

/** Somme des largeurs des colonnes affichées (largeur de la table). */
export function totalWidth(widths: ColumnWidths, visible: readonly ColumnId[] = COLUMN_IDS): number {
  return visible.reduce((n, id) => n + widths[id], 0);
}

/**
 * Redimensionne une colonne de `deltaPx` (négatif pour réduire), sans toucher aux autres : la table
 * s'allonge ou se raccourcit. `current` est l'état de départ, `deltaPx` le déplacement TOTAL depuis
 * cet état. Borné au minimum de la colonne. Id inconnu ou delta non fini : `current` renvoyé tel quel.
 */
export function resizeColumn(id: ColumnId, deltaPx: number, current: ColumnWidths): ColumnWidths {
  const def = COLUMNS.find((c) => c.id === id);
  if (!def || !isFiniteNum(deltaPx)) return current;
  const width = current[id];
  const next = Math.max(def.min, width + deltaPx);
  return next === width ? current : { ...current, [id]: next };
}

/**
 * Largeurs « ajustées » : les colonnes affichées RÉTRÉCISSENT au prorata de leurs largeurs de référence
 * pour tenir dans `available` px (zone utile du tableau, fenêtre et inspecteur déduits), sans passer
 * sous leur minimum. Elles ne s'étirent jamais au-delà de leur référence : si la place est suffisante,
 * les largeurs de référence sont renvoyées telles quelles et le reste est la colonne vide de fin.
 * Si même les minimums ne tiennent pas, ils sont renvoyés tels quels (le conteneur défile alors
 * horizontalement). `available` invalide (≤ 0) : largeurs de référence inchangées.
 */
export function fitWidths(
  widths: ColumnWidths,
  visible: readonly ColumnId[],
  available: number,
): ColumnWidths {
  const out = { ...widths };
  if (!isFiniteNum(available) || available <= 0 || visible.length === 0) return out;
  const refTotal = visible.reduce((n, id) => n + widths[id], 0);
  if (available >= refTotal) return out; // pas d'étirement : le tableau reste compact
  const minSum = visible.reduce((n, id) => n + columnDef(id).min, 0);
  if (available <= minSum) {
    for (const id of visible) out[id] = columnDef(id).min;
    return out;
  }
  // Répartition proportionnelle avec colonnes « bloquées » à leur minimum (itératif).
  const locked = new Set<ColumnId>();
  for (let guard = 0; guard <= visible.length; guard++) {
    const free = visible.filter((id) => !locked.has(id));
    const lockedPx = [...locked].reduce((n, id) => n + columnDef(id).min, 0);
    const refSum = free.reduce((n, id) => n + widths[id], 0);
    const k = (available - lockedPx) / refSum;
    let changed = false;
    for (const id of free) {
      const w = widths[id] * k;
      if (w < columnDef(id).min) { locked.add(id); changed = true; }
      else out[id] = w;
    }
    if (!changed) break;
  }
  for (const id of locked) out[id] = columnDef(id).min;
  return out;
}

/**
 * Redimensionne une colonne à largeur totale CONSTANTE : la colonne suivante absorbe la différence
 * (la précédente pour la dernière colonne). `fitted` = largeurs ajustées au début du geste,
 * `deltaPx` = déplacement total. Renvoie `fitted` si rien ne change.
 */
export function resizeFitted(
  id: ColumnId,
  deltaPx: number,
  fitted: ColumnWidths,
  visible: readonly ColumnId[],
): ColumnWidths {
  const i = visible.indexOf(id);
  if (i < 0 || visible.length < 2 || !isFiniteNum(deltaPx)) return fitted;
  const lastCol = i === visible.length - 1;
  const other = visible[lastCol ? i - 1 : i + 1];
  const d = lastCol ? -deltaPx : deltaPx; // dernière colonne : bord gauche mobile
  const lo = -(fitted[id] - columnDef(id).min);
  const hi = fitted[other] - columnDef(other).min;
  const c = Math.min(hi, Math.max(lo, d));
  if (c === 0) return fitted;
  return { ...fitted, [id]: fitted[id] + c, [other]: fitted[other] - c };
}
