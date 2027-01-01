// renamingPreview.ts — fichier choisi dans la file, repris comme exemple par les pages de Nommage.
// Lire dans un `$derived` : la sélection est réactive.

import { encoder } from "#lib/stores/encoder.svelte";
import { inspector } from "#lib/stores/app/inspector.store.svelte";

/** Fichier sélectionné (fiche, sinon fichier ciblé par l'inspecteur dans la file) et analysé, sinon `null`. */
export function selectedFile() {
  const path = encoder.selectedDetailPath ?? inspector.focusedPath ?? inspector.targets[0] ?? null;
  if (!path) return null;
  const f = encoder.files.find((x) => x.path === path);
  return f?.cleaned ? f : null;
}
