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
