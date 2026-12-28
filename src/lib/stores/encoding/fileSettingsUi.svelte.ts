// fileSettingsUi.svelte.ts — ouverture de la fenêtre « Paramètres d'encodage » (FileSettingsModal), depuis la file, l'en-tête
// d'une œuvre, l'inspecteur ou la revue avant encodage. État d'affichage seul : les réglages vivent sur les fichiers.

import { encoder } from "#lib/stores/encoder.svelte";
import { canSetFileSettings } from "#lib/stores/files/presetAssign";
import type { AppFile } from "#lib/stores/types";
import { startRecapUi } from "./startRecapUi.svelte";

let paths = $state<string[] | null>(null);

export const fileSettingsUi = {
  /** Fichiers visés (chemins source) ; `null` = fenêtre fermée. */
  get paths() { return paths; },

  /** Fichiers dont les paramètres peuvent être modifiés maintenant. Pendant la revue, le lot n'est pas encore parti : permis. */
  editable(files: readonly AppFile[]): AppFile[] {
    return encoder.encoding && !startRecapUi.current ? [] : files.filter(canSetFileSettings);
  },

  /** Pourquoi la fenêtre ne peut pas s'ouvrir ; `undefined` = elle le peut. */
  blockedReason(files: readonly AppFile[]): string | undefined {
    if (encoder.encoding && !startRecapUi.current) return "Indisponible pendant un encodage";
    return files.some(canSetFileSettings) ? undefined : "Non modifiable : pas encore analysé, en file, en cours ou terminé";
  },

  open(files: readonly AppFile[]) {
    const ok = fileSettingsUi.editable(files);
    if (ok.length > 0) paths = ok.map((f) => f.path);
  },
  close() { paths = null; },
};
