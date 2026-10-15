// tableView.store.svelte.ts — tri et largeurs de colonnes du tableau de fichiers.
// Partagé entre FileTable, l'export / import de configuration, les sauvegardes et la
// remise à zéro (comme `columnsStore` pour les colonnes masquées).
//
// FileTable écrit directement `sort` / `colWidths` (sauvegarde différée de son côté, le
// glisser d'une poignée change la valeur en continu) ; `set()` et `reset()` persistent
// tout de suite, car ils peuvent s'exécuter alors que le tableau n'est pas affiché.

import type { SortState } from "./sortFilter";
import type { ColWidths } from "./columnWidths";
import {
  defaultTablePrefs, loadTablePrefs, sanitizeTablePrefs, saveTablePrefs, type TablePrefs,
} from "./tablePrefs";

class TableViewStore {
  sort = $state<SortState>({ key: null, dir: "asc" });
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

  /** Tri et largeurs d'usine, persistés. */
  reset() {
    this.set(defaultTablePrefs());
  }
}

export const tableView = new TableViewStore();
