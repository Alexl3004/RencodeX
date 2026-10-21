// columnsPrefs.ts — persistance v2 des colonnes (visibilité, ordre, largeurs fixes) : logique pure.
// Le store (`columns.store.svelte.ts`) ne fait que brancher ces fonctions sur l'état réactif.
//
// Clé `rencodex.fileTable.v2`. AUCUNE lecture de la v1 (ancien moteur en %) : au premier
// lancement, tout retombe sur les défauts. Nom n'est JAMAIS persistée en largeur (toujours calculée).

import { COLUMNS, COLUMN_IDS, FLEX_COLUMN_ID, columnDef, isColumnId, type ColumnId } from "./columns";

export const COLUMNS_PREFS_KEY = "rencodex.fileTable.v2";

export interface ColumnsPrefs {
  visibility: Record<ColumnId, boolean>;
  order: ColumnId[];
  /** Largeurs (px) des colonnes fixes modifiées à la main. Jamais `name`. */
  widthOverrides: Partial<Record<ColumnId, number>>;
}

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem">;

export function defaultVisibility(): Record<ColumnId, boolean> {
  const out = {} as Record<ColumnId, boolean>;
  for (const c of COLUMNS) out[c.id] = c.defaultVisible;
  return out;
}

export function defaultColumnsPrefs(): ColumnsPrefs {
  return { visibility: defaultVisibility(), order: [...COLUMN_IDS], widthOverrides: {} };
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Ids connus et uniques, Nom forcée en tête, colonnes manquantes ajoutées dans l'ordre d'usine. */
export function sanitizeOrder(raw: unknown): ColumnId[] {
  const seen = new Set<ColumnId>();
  if (Array.isArray(raw)) for (const k of raw) if (isColumnId(k)) seen.add(k);
  seen.delete(FLEX_COLUMN_ID);
  const rest = [...seen, ...COLUMN_IDS.filter((id) => id !== FLEX_COLUMN_ID && !seen.has(id))];
  return [FLEX_COLUMN_ID, ...rest];
}

/** Booléen invalide → défaut de la colonne ; une colonne non masquable reste visible. */
export function sanitizeVisibility(raw: unknown): Record<ColumnId, boolean> {
  const out = defaultVisibility();
  if (!isObj(raw)) return out;
  for (const c of COLUMNS) {
    const v = raw[c.id];
    if (typeof v === "boolean") out[c.id] = v;
    if (!c.hideable) out[c.id] = true;
  }
  return out;
}

/** Colonnes fixes uniquement, nombres finis, bornés au min, arrondis au px. Nom écartée. */
export function sanitizeWidthOverrides(raw: unknown): Partial<Record<ColumnId, number>> {
  const out: Partial<Record<ColumnId, number>> = {};
  if (!isObj(raw)) return out;
  for (const c of COLUMNS) {
    if (c.flex) continue;
    const v = raw[c.id];
    if (typeof v === "number" && Number.isFinite(v)) out[c.id] = Math.max(c.min, Math.round(v));
  }
  return out;
}

export function sanitizeColumnsPrefs(raw: unknown): ColumnsPrefs {
  if (!isObj(raw)) return defaultColumnsPrefs();
  return {
    visibility: sanitizeVisibility(raw.visibility),
    order: sanitizeOrder(raw.order),
    widthOverrides: sanitizeWidthOverrides(raw.widthOverrides),
  };
}

export function loadColumnsPrefs(storage: ReadStorage | null): ColumnsPrefs {
  try {
    const raw = storage?.getItem(COLUMNS_PREFS_KEY);
    return raw ? sanitizeColumnsPrefs(JSON.parse(raw)) : defaultColumnsPrefs();
  } catch {
    return defaultColumnsPrefs(); // stockage indisponible ou JSON invalide
  }
}

export function saveColumnsPrefs(p: ColumnsPrefs, storage: WriteStorage | null): void {
  try {
    // Nom exclue de la persistance : on réassainit à l'écriture par sécurité.
    const safe: ColumnsPrefs = { ...p, widthOverrides: sanitizeWidthOverrides(p.widthOverrides) };
    storage?.setItem(COLUMNS_PREFS_KEY, JSON.stringify(safe));
  } catch {
    /* stockage indisponible : on ignore */
  }
}

/** Colonnes masquées, dans l'ordre d'usine (format de `hidden_columns` des sauvegardes / exports). */
export function hiddenFromVisibility(v: Record<ColumnId, boolean>): ColumnId[] {
  return COLUMN_IDS.filter((id) => !v[id]);
}

/** Visibilité à partir d'une liste de colonnes masquées (import) ; ids inconnus / non masquables ignorés. */
export function visibilityFromHidden(hidden: readonly unknown[]): Record<ColumnId, boolean> {
  const out = defaultVisibility();
  for (const k of hidden) if (isColumnId(k) && columnDef(k).hideable) out[k] = false;
  return out;
}

/**
 * Déplace la colonne d'indice `from` vers `to` (indices de `order`). Refuse (renvoie `order`
 * tel quel) si indices invalides, identiques, ou si Nom serait déplacée / quitterait l'indice 0,
 * ou si une autre colonne prendrait l'indice 0.
 */
export function reorderColumns(order: readonly ColumnId[], from: number, to: number): ColumnId[] {
  const n = order.length;
  const ok = Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to >= 0 && from < n && to < n;
  if (!ok || from === to || from === 0 || to === 0) return [...order];
  const next = [...order];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next[0] === FLEX_COLUMN_ID ? next : [...order];
}
