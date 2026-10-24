// ─────────────────────────────────────────────────────────────────────────────
// presetsCreate.ts — « Encodage › Presets › Créer un preset… » : ouvre la section Préréglages (encoding-presets) avec
// l'éditeur en création. Logique pure : le store des fenêtres est injecté (testable sans Svelte ni Tauri).
//
//   1. une AUTRE fenêtre est ouverte → on la ferme par `requestClose` (sa garde est consultée) ; refus → rien ne change ;
//   2. la section Préréglages est ouverte (ou vient de l'être) → `open` l'affiche ;
//   3. le drapeau « création » n'est posé qu'une fois la fenêtre ouverte : une ouverture refusée n'en laisse aucun
//      (sinon la prochaine ouverture de Préréglages s'ouvrirait en création sans l'avoir demandé).
// Si Préréglages est déjà affichée on ne la ferme pas (pas de remontage) : l'onglet monté consomme le drapeau.
// ─────────────────────────────────────────────────────────────────────────────

import type { WindowId, WindowRequest } from "./windowsModel";

export interface WindowsPort {
  readonly current: { id: WindowId } | null;
  requestClose(): Promise<boolean>;
  open(req: WindowRequest): Promise<boolean>;
}

export const PRESETS_WINDOW: WindowId = "encoding-presets";

/** `true` si la section est ouverte et la création demandée. */
export async function openPresetCreator(win: WindowsPort, requestNew: () => void): Promise<boolean> {
  const cur = win.current;
  if (cur && cur.id !== PRESETS_WINDOW && !(await win.requestClose())) return false;
  if (!(await win.open({ id: PRESETS_WINDOW }))) return false;
  requestNew();
  return true;
}

/**
 * « Attribution automatique › Configurer… » : ouvre Préréglages (encoding-presets) sur la section `anchor`.
 * Même protocole que `openPresetCreator` : une AUTRE fenêtre ouverte est fermée par `requestClose` (garde consultée,
 * refus → rien ne change), puis `open` affiche la section et la positionne sur l'ancre. `true` si la section est ouverte.
 */
export async function openPresetsSection(win: WindowsPort, anchor: string): Promise<boolean> {
  const cur = win.current;
  if (cur && cur.id !== PRESETS_WINDOW && !(await win.requestClose())) return false;
  return win.open({ id: PRESETS_WINDOW, anchor });
}
