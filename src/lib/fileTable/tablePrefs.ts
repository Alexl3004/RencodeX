// tablePrefs.ts — mémorise le tri et les largeurs de colonnes du tableau
// (localStorage, valeurs validées : une valeur corrompue retombe sur le défaut).
//
// Les filtres (statut, codec, résolution, préréglage, recherche) ne sont volontairement
// PAS écrits ici : la liste de fichiers restaurée au lancement n'est pas forcément
// celle qui correspondait au filtre, et un filtre oublié ressemble à une liste vide.
// Ils sont seulement gardés en mémoire (`tableView.filters`) pour survivre au changement
// d'onglet pendant la session.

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

/**
 * Valide des préférences lues du stockage ou d'un fichier d'import : toute valeur
 * invalide retombe sur le défaut. Accepte l'ancien format (`colNameWidth` seul).
 */
export function sanitizeTablePrefs(o: any): TablePrefs {
  const out = defaultTablePrefs();
  if (!o || typeof o !== "object") return out;
  {
    if (o?.sort && SORT_KEYS.includes(o.sort.key)) {
      out.sort = { key: o.sort.key, dir: o.sort.dir === "desc" ? "desc" : "asc" };
    }
    if (o?.colWidths && typeof o.colWidths === "object") {
      out.colWidths = sanitizeColWidths(o.colWidths);
    } else if (typeof o?.colNameWidth === "number" && Number.isFinite(o.colNameWidth)) {
      out.colWidths = widthsFromLegacyName(o.colNameWidth); // format antérieur
    }
  }
  return out;
}

export function loadTablePrefs(storage: ReadStorage | null = browserStorage()): TablePrefs {
  try {
    const raw = storage?.getItem(KEY);
    return raw ? sanitizeTablePrefs(JSON.parse(raw)) : defaultTablePrefs();
  } catch {
    return defaultTablePrefs(); // stockage indisponible ou JSON invalide
  }
}

export function saveTablePrefs(p: TablePrefs, storage: WriteStorage | null = browserStorage()): void {
  try { storage?.setItem(KEY, JSON.stringify(p)); } catch { /* stockage indisponible */ }
}

export const TABLE_PREFS_KEY = KEY;
