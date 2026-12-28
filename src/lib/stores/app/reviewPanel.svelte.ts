// reviewPanel.svelte.ts — panneau « Réglages du lot » de la revue avant encodage, déplié ou réduit à une ligne.
// Déplié par défaut, choix persisté localement. Dans une fenêtre étroite, la revue le réduit d'elle-même sans y toucher.

export const REVIEW_PANEL_STORAGE_KEY = "rencodex.reviewPanel.folded";

class ReviewPanelStore {
  shown = $state(true);

  constructor() {
    try {
      if (typeof localStorage !== "undefined") this.shown = localStorage.getItem(REVIEW_PANEL_STORAGE_KEY) !== "1";
    } catch {
      /* stockage indisponible → déplié */
    }
  }

  set(shown: boolean) {
    this.shown = shown;
    try {
      localStorage.setItem(REVIEW_PANEL_STORAGE_KEY, shown ? "0" : "1");
    } catch {
      /* quota / indisponible : le choix reste en mémoire */
    }
  }
}

export const reviewPanel = new ReviewPanelStore();
