// queueLayout.svelte.ts — disposition de la file d'attente : liste (défaut) ou grille (direction Studio). Persistée localement.

export type QueueLayout = "list" | "grid";
export const QUEUE_LAYOUT_STORAGE_KEY = "rencodex.queueLayout";

class QueueLayoutStore {
  value = $state<QueueLayout>("list");

  constructor() {
    try {
      if (typeof localStorage !== "undefined" && localStorage.getItem(QUEUE_LAYOUT_STORAGE_KEY) === "grid") this.value = "grid";
    } catch {
      /* stockage indisponible → liste */
    }
  }

  set(v: QueueLayout) {
    this.value = v;
    try {
      localStorage.setItem(QUEUE_LAYOUT_STORAGE_KEY, v);
    } catch {
      /* quota / indisponible : le choix reste en mémoire */
    }
  }
}

export const queueLayout = new QueueLayoutStore();
