// Fichiers visés par le menu : la sélection multiple si le fichier cliqué en fait partie, sinon lui seul.
import { encoder } from "$lib/stores/encoder.svelte";
import type { AppFile } from "$lib/stores/types";
import type { CtxMenuState } from "./contextHelpers";

export function createBatchTargets(getMenu: () => CtxMenuState | null) {
  /** Vrai quand le fichier courant fait partie d'une sélection multi-fichiers. */
  const isBatchMode = $derived.by(() => {
    const menu = getMenu();
    return menu
      ? encoder.selectedForEncoding.size > 1 && encoder.selectedForEncoding.has(menu.file.path)
      : false;
  });

  const targets = $derived.by<AppFile[]>(() => {
    const menu = getMenu();
    if (!menu) return [];
    return isBatchMode
      ? encoder.files.filter((f) => encoder.selectedForEncoding.has(f.path))
      : [menu.file];
  });

  return {
    get isBatchMode() { return isBatchMode; },
    get targets() { return targets; },
  };
}
export type BatchTargets = ReturnType<typeof createBatchTargets>;
