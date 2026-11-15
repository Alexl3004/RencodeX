// inspectorPreview.svelte.ts — aperçu image de l'inspecteur affiché ou masqué (bouton de l'en-tête). Affiché par défaut,
// choix persisté localement.

export const INSPECTOR_PREVIEW_STORAGE_KEY = "rencodex.inspectorPreview.hidden";

class InspectorPreviewStore {
  shown = $state(true);

  constructor() {
    try {
      if (typeof localStorage !== "undefined") this.shown = localStorage.getItem(INSPECTOR_PREVIEW_STORAGE_KEY) !== "1";
    } catch {
      /* stockage indisponible → affiché */
    }
  }

  toggle() {
    this.shown = !this.shown;
    try {
      localStorage.setItem(INSPECTOR_PREVIEW_STORAGE_KEY, this.shown ? "0" : "1");
    } catch {
      /* quota / indisponible : le choix reste en mémoire */
    }
  }
}

export const inspectorPreview = new InspectorPreviewStore();
