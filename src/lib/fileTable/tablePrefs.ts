// tablePrefs.ts — mémorise le tri et le groupement de la liste (localStorage, valeurs validées : une valeur
// corrompue retombe sur le défaut). Les anciens champs de colonnes (`colWidths`, visibilité…) sont ignorés.
// L'ancienne clé `rencodex.fileTable.v2` (colonnes) est purgée par `purgeLegacyColumnsPrefs()`.
//
// Les filtres (statut, codec, résolution, préréglage, recherche) ne sont volontairement
// PAS écrits ici : la liste de fichiers restaurée au lancement n'est pas forcément
// celle qui correspondait au filtre, et un filtre oublié ressemble à une liste vide.
// Ils sont seulement gardés en mémoire (`tableView.filters`) pour survivre au changement
// d'onglet pendant la session.

import { DEFAULT_GROUP_BY, isGroupBy, isMenuSortKey, type GroupBy, type SortState } from "./sortFilter";

const KEY = "rencodex.fileTable.v1";
/** Clé localStorage des anciennes préférences de colonnes (supprimées). */
const LEGACY_COLUMNS_KEY = "rencodex.fileTable.v2";

export interface TablePrefs {
  sort: SortState;
  /** Groupement choisi (le groupement APPLIQUÉ peut retomber sur « none » : `resolveGroupBy`). */
  groupBy: GroupBy;
}

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem">;

const browserStorage = (): Storage | null => (typeof localStorage !== "undefined" ? localStorage : null);

export function defaultTablePrefs(): TablePrefs {
  return { sort: { key: null, dir: "asc" }, groupBy: DEFAULT_GROUP_BY };
}

/**
 * Valide des préférences lues du stockage ou d'un fichier d'import : toute valeur
 * invalide retombe sur le défaut. Migration douce des anciennes versions :
 *  - champs de largeur de colonnes : ignorés ;
 *  - tri sur une ancienne colonne que le menu « Trier » ne propose plus (type, codec, audio, sous-titres) :
 *    retombe sur l'ordre de la file ;
 *  - `groupBy` absent (préférences d'avant le groupement) : groupement par défaut (« Saison »).
 */
export function sanitizeTablePrefs(o: any): TablePrefs {
  const out = defaultTablePrefs();
  if (!o || typeof o !== "object") return out;
  if (o.sort && isMenuSortKey(o.sort.key)) {
    out.sort = { key: o.sort.key, dir: o.sort.dir === "desc" ? "desc" : "asc" };
  }
  if (isGroupBy(o.groupBy)) out.groupBy = o.groupBy;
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

/** Supprime proprement la préférence de colonnes d'une ancienne version (jamais lue, sans erreur si absente). */
export function purgeLegacyColumnsPrefs(storage: Pick<Storage, "removeItem"> | null = browserStorage()): void {
  try { storage?.removeItem(LEGACY_COLUMNS_KEY); } catch { /* stockage indisponible */ }
}
