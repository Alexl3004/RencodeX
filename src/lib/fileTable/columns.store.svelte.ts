// columns.store.svelte.ts — colonnes optionnelles masquées de la table des fichiers.
// Partagé entre FileTable et l'import de configuration (application en direct).

import { loadHiddenCols, saveHiddenCols, sanitizeHiddenCols, toggleHiddenCol, type OptCol } from "./columns";

class ColumnsStore {
  hidden = $state<OptCol[]>(loadHiddenCols());

  toggle(k: OptCol) {
    this.hidden = toggleHiddenCol(this.hidden, k);
    saveHiddenCols(this.hidden);
  }

  /** Remplace la liste (import) : clés inconnues ignorées, puis persistée. */
  set(list: unknown) {
    this.hidden = sanitizeHiddenCols(list);
    saveHiddenCols(this.hidden);
  }
}

export const columnsStore = new ColumnsStore();
