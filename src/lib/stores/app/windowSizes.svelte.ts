// windowSizes.svelte.ts — tailles de fenêtre mémorisées par WindowId (override du redimensionnement manuel).
// Fine couche réactive sur `createSizeOverrides` (logique pure : src/lib/ui/windowSizing.ts). Persisté localement :
// l'override survit au redémarrage de l'app.
import { createSizeOverrides, type Size } from "#lib/ui/windowSizing";

function createWindowSizes() {
  const store = createSizeOverrides(typeof localStorage !== "undefined" ? localStorage : null);
  let version = $state(0);
  return {
    /** Le store pur (lecture des overrides au montage de la fenêtre). */
    store,
    /** Réactif : une taille manuelle est-elle mémorisée pour `id` ? (affiche « Réinitialiser la taille ») */
    has(id: string): boolean { void version; return store.has(id); },
    set(id: string, s: Size): void { store.set(id, s); version++; },
    clear(id: string): void { store.clear(id); version++; },
  };
}

export const windowSizes = createWindowSizes();
