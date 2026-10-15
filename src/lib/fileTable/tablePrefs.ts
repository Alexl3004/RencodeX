// tablePrefs.ts — mémorise le tri et la largeur de la colonne « Fichier de sortie »
// (localStorage, valeurs validées : une valeur corrompue retombe sur le défaut).

import type { SortKey, SortState } from "./sortFilter";

const KEY = "rencodex.fileTable.v1";
const SORT_KEYS: readonly SortKey[] = ["name", "size", "duration", "status", "preset"];

export const DEFAULT_NAME_WIDTH = 37; // %
export const MIN_NAME_WIDTH = 20;
export const MAX_NAME_WIDTH = 70;

export interface TablePrefs {
  sort: SortState;
  colNameWidth: number;
}

export function defaultTablePrefs(): TablePrefs {
  return { sort: { key: null, dir: "asc" }, colNameWidth: DEFAULT_NAME_WIDTH };
}

export function loadTablePrefs(): TablePrefs {
  const out = defaultTablePrefs();
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    if (!raw) return out;
    const o = JSON.parse(raw);
    if (o?.sort && SORT_KEYS.includes(o.sort.key)) {
      out.sort = { key: o.sort.key, dir: o.sort.dir === "desc" ? "desc" : "asc" };
    }
    if (typeof o?.colNameWidth === "number" && Number.isFinite(o.colNameWidth)) {
      out.colNameWidth = Math.min(MAX_NAME_WIDTH, Math.max(MIN_NAME_WIDTH, o.colNameWidth));
    }
  } catch { /* stockage indisponible ou JSON invalide : défauts */ }
  return out;
}

export function saveTablePrefs(p: TablePrefs): void {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* stockage indisponible */ }
}
