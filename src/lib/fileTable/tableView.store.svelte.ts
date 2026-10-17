// tableView.store.svelte.ts — tri et largeurs de colonnes du tableau de fichiers.
// Partagé entre FileTable, l'export / import de configuration, les sauvegardes et la
// remise à zéro (comme `columnsStore` pour les colonnes masquées).
//
// FileTable écrit directement `sort` / `colWidths` (sauvegarde différée de son côté, le
// glisser d'une poignée change la valeur en continu) ; `set()` et `reset()` persistent
// tout de suite, car ils peuvent s'exécuter alors que le tableau n'est pas affiché.

import { FACET_ALL, type SortState, type StatusFilter } from "./sortFilter";
import type { ColWidths } from "./columnWidths";
import {
  defaultTablePrefs, loadTablePrefs, sanitizeTablePrefs, saveTablePrefs, type TablePrefs,
} from "./tablePrefs";

/** Filtres du tableau (recherche, statut, codec, résolution, préréglage). */
export interface TableFilters {
  text: string;
  status: StatusFilter;
  codec: string;
  resolution: string;
  preset: string;
}

export function defaultTableFilters(): TableFilters {
  return { text: "", status: "all", codec: FACET_ALL, resolution: FACET_ALL, preset: FACET_ALL };
}

class TableViewStore {
  sort = $state<SortState>({ key: null, dir: "asc" });
  /**
   * Filtres appliqués. Gardés EN MÉMOIRE seulement : ils survivent au changement d'onglet (le
   * tableau est démonté / remonté), mais pas au redémarrage — ils ne font volontairement pas
   * partie de `snapshot()` (ni de la sauvegarde, de l'export ou de l'import de configuration).
   */
  filters = $state<TableFilters>(defaultTableFilters());
  colWidths = $state<ColWidths>(defaultTablePrefs().colWidths);

  constructor() {
    const p = loadTablePrefs();
    this.sort = p.sort;
    this.colWidths = p.colWidths;
  }

  /** Copie détachée de l'état (export, sauvegarde). */
  snapshot(): TablePrefs {
    return { sort: { ...this.sort }, colWidths: { ...this.colWidths } };
  }

  save() {
    saveTablePrefs(this.snapshot());
  }

  /** Remplace l'état (import) : valeurs invalides ignorées, puis persisté. */
  set(raw: unknown) {
    const p = sanitizeTablePrefs(raw);
    this.sort = p.sort;
    this.colWidths = p.colWidths;
    this.save();
  }

  /** Retire tous les filtres (en mémoire). */
  resetFilters() {
    this.filters = defaultTableFilters();
  }

  /** Tri et largeurs d'usine, persistés. */
  reset() {
    this.set(defaultTablePrefs());
  }
}

export const tableView = new TableViewStore();
