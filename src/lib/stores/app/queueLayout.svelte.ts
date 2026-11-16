// queueLayout.svelte.ts — disposition de la file d'attente : liste (défaut) ou grille (direction Studio). Persistée localement.
// En grille : deux dispositions de cellule (cartes : image à gauche, texte à droite ; vignettes : image au-dessus) et
// trois tailles (S / M / L), elles aussi persistées.

export type QueueLayout = "list" | "grid";
export type GridStyle = "cards" | "tiles";
export type GridSize = "s" | "m" | "l";

export const QUEUE_LAYOUT_STORAGE_KEY = "rencodex.queueLayout";
export const GRID_STYLE_STORAGE_KEY = "rencodex.gridStyle";
export const GRID_SIZE_STORAGE_KEY = "rencodex.gridSize";

function read<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    if (typeof localStorage === "undefined") return fallback;
    const v = localStorage.getItem(key);
    return v !== null && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  } catch {
    return fallback; /* stockage indisponible → valeur par défaut */
  }
}

function write(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* quota / indisponible : le choix reste en mémoire */
  }
}

class QueueLayoutStore {
  value = $state<QueueLayout>(read(QUEUE_LAYOUT_STORAGE_KEY, ["list", "grid"], "list"));
  gridStyle = $state<GridStyle>(read(GRID_STYLE_STORAGE_KEY, ["cards", "tiles"], "cards"));
  gridSize = $state<GridSize>(read(GRID_SIZE_STORAGE_KEY, ["s", "m", "l"], "m"));

  set(v: QueueLayout) {
    this.value = v;
    write(QUEUE_LAYOUT_STORAGE_KEY, v);
  }

  setGridStyle(v: GridStyle) {
    this.gridStyle = v;
    write(GRID_STYLE_STORAGE_KEY, v);
  }

  setGridSize(v: GridSize) {
    this.gridSize = v;
    write(GRID_SIZE_STORAGE_KEY, v);
  }
}

export const queueLayout = new QueueLayoutStore();
