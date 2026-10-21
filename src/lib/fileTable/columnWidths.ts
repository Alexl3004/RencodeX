// columnWidths.ts — largeurs (px) des colonnes du tableau, modèle « Explorateur » :
// Nom est flexible et absorbe l'espace restant ; les autres colonnes ont une largeur fixe.
// Fonctions pures, sans effet de bord ni dépendance UI / stockage.

import { COLUMNS, COLUMN_IDS, FLEX_COLUMN_ID, columnDef, type ColumnId } from "./columns";

export type ColumnWidths = Record<ColumnId, number>;

/** Largeur minimale de Nom (px). */
export const NAME_MIN = columnDef(FLEX_COLUMN_ID).min;

/**
 * Bordure verticale entre deux colonnes (px), retirée de la place de Nom pour chaque colonne
 * visible. 0 tant que le tableau n'a pas de séparateur qui prend de la place (à fixer en A2b).
 */
export const COLUMN_BORDER_PX = 0;

export interface ComputeOptions {
  /** Colonnes affichées. Défaut : toutes. Une colonne masquée ne prend aucune place. */
  visible?: readonly ColumnId[];
  /** Bordure par colonne visible (px). Défaut : `COLUMN_BORDER_PX`. */
  borderPx?: number;
}

const isFiniteNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Largeurs d'usine (Nom = 0 : sa largeur est toujours calculée). */
export function defaultWidths(): ColumnWidths {
  const out = {} as ColumnWidths;
  for (const c of COLUMNS) out[c.id] = c.default;
  return out;
}

/** Remonte chaque colonne à son minimum. Nom n'est pas concernée (voir `computeWidths`). */
export function clampWidths(widths: ColumnWidths): ColumnWidths {
  const out = { ...widths };
  for (const c of COLUMNS) {
    const v = widths[c.id];
    out[c.id] = isFiniteNum(v) ? Math.max(c.min, v) : c.flex ? c.min : c.default;
  }
  return out;
}

/**
 * Largeurs appliquées pour un conteneur de `totalAvailable` px.
 *  - colonnes fixes : override (borné au min) ou défaut ;
 *  - Nom = max(180, total − somme des fixes visibles − bordures).
 * Si le conteneur est trop étroit, Nom reste à 180 et la somme dépasse `totalAvailable` : le
 * parent gère le défilement horizontal. Les colonnes masquées gardent leur largeur mémorisée
 * (elle sert à leur réapparition) mais ne comptent pas dans le calcul de Nom.
 */
export function computeWidths(
  totalAvailable: number,
  overrides: Partial<Record<ColumnId, number>> = {},
  opts: ComputeOptions = {},
): ColumnWidths {
  const visible = opts.visible ?? COLUMN_IDS;
  const borderPx = isFiniteNum(opts.borderPx) ? Math.max(0, opts.borderPx) : COLUMN_BORDER_PX;
  const out = {} as ColumnWidths;
  let fixedSum = 0;
  for (const c of COLUMNS) {
    if (c.flex) continue;
    const o = overrides[c.id];
    out[c.id] = Math.max(c.min, isFiniteNum(o) ? o : c.default);
    if (visible.includes(c.id)) fixedSum += out[c.id];
  }
  const borders = borderPx * visible.length;
  const total = isFiniteNum(totalAvailable) ? totalAvailable : 0;
  out[FLEX_COLUMN_ID] = Math.max(NAME_MIN, total - fixedSum - borders);
  return out;
}

/**
 * Redimensionne une colonne fixe de `deltaPx` (négatif pour réduire). Nom compense : elle perd
 * ce que la colonne gagne (et inversement). Bornes : la colonne ne passe pas sous son min, et
 * Nom ne passe pas sous 180 (le delta est alors réduit). `current` est l'état de départ, `deltaPx`
 * le déplacement TOTAL depuis cet état. Nom ou id inconnu : `current` renvoyé tel quel.
 */
export function resizeColumn(id: ColumnId, deltaPx: number, current: ColumnWidths): ColumnWidths {
  const def = COLUMNS.find((c) => c.id === id);
  if (!def || def.flex || !isFiniteNum(deltaPx)) return current;
  const width = current[id];
  const name = current[FLEX_COLUMN_ID];
  const lo = def.min - width; // ≤ 0 si la colonne est au-dessus de son min
  const hi = Math.max(0, name - NAME_MIN); // place que Nom peut céder
  // Une colonne déjà sous son min ne « saute » pas : lo est borné à 0 par le haut.
  const d = Math.max(Math.min(lo, 0), Math.min(hi, deltaPx));
  return { ...current, [id]: width + d, [FLEX_COLUMN_ID]: name - d };
}
