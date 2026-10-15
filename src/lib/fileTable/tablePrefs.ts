// tablePrefs.ts — mémorise le tri et les largeurs de colonnes du tableau
// (localStorage, valeurs validées : une valeur corrompue retombe sur le défaut).
//
// Les filtres (statut, codec, résolution, préréglage, recherche) ne sont volontairement
// PAS mémorisés : la liste de fichiers restaurée au lancement n'est pas forcément
// celle qui correspondait au filtre, et un filtre oublié ressemble à une liste vide.

import type { SortKey, SortState } from "./sortFilter";
import {
  defaultColWidths, sanitizeColWidths, widthsFromLegacyName, type ColWidths,
} from "./columnWidths";

const KEY = "rencodex.fileTable.v1";
const SORT_KEYS: readonly SortKey[] = ["name", "size", "duration", "status", "preset"];

export interface TablePrefs {
  sort: SortState;
  colWidths: ColWidths;
}

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem">;

const browserStorage = (): Storage | null => (typeof localStorage !== "undefined" ? localStorage : null);

export function defaultTablePrefs(): TablePrefs {
  return { sort: { key: null, dir: "asc" }, colWidths: defaultColWidths() };
}

export function loadTablePrefs(storage: ReadStorage | null = browserStorage()): TablePrefs {
  const out = defaultTablePrefs();
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return out;
    const o = JSON.parse(raw);
    if (o?.sort && SORT_KEYS.includes(o.sort.key)) {
      out.sort = { key: o.sort.key, dir: o.sort.dir === "desc" ? "desc" : "asc" };
    }
    if (o?.colWidths && typeof o.colWidths === "object") {
      out.colWidths = sanitizeColWidths(o.colWidths);
    } else if (typeof o?.colNameWidth === "number" && Number.isFinite(o.colNameWidth)) {
      out.colWidths = widthsFromLegacyName(o.colNameWidth); // format antérieur
    }
  } catch { /* stockage indisponible ou JSON invalide : défauts */ }
  return out;
}

export function saveTablePrefs(p: TablePrefs, storage: WriteStorage | null = browserStorage()): void {
  try { storage?.setItem(KEY, JSON.stringify(p)); } catch { /* stockage indisponible */ }
}

export const TABLE_PREFS_KEY = KEY;
