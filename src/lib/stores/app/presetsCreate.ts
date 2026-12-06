// ─────────────────────────────────────────────────────────────────────────────
// presetsCreate.ts — « Encodage › Presets › Créer un préréglage… » : ouvre la Bibliothèque des préréglages (encoding-presets) avec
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

/** Fenêtre « Bibliothèque des préréglages » : liste + fiche du préréglage (Récap, édition, création). */
export const PRESETS_WINDOW: WindowId = "encoding-presets";
/** L'éditeur (« Créer un préréglage… », « Modifier ») vit dans la fiche de la bibliothèque : même fenêtre. */
export const PRESET_EDITOR_WINDOW: WindowId = PRESETS_WINDOW;
/** Fenêtre des réglages d'« Attribution automatique ». */
export const AUTO_ASSIGN_WINDOW: WindowId = "encoding-auto-assign";

/** Ferme une AUTRE fenêtre ouverte (garde consultée) ; `false` si elle refuse. */
async function closeOther(win: WindowsPort, id: WindowId): Promise<boolean> {
  const cur = win.current;
  return !(cur && cur.id !== id && !(await win.requestClose()));
}

/**
 * Ouvre l'éditeur de préréglage, puis pose la demande (`request`) — seulement une fois la fenêtre ouverte : une
 * ouverture refusée ne laisse aucun drapeau (sinon la prochaine ouverture de l'éditeur s'ouvrirait en création).
 * Si l'éditeur est déjà affiché on ne le ferme pas (pas de remontage) : l'éditeur monté consomme la demande.
 * `true` si la fenêtre est ouverte et la demande posée.
 */
export async function openPresetEditor(win: WindowsPort, request: () => void): Promise<boolean> {
  if (!(await closeOther(win, PRESET_EDITOR_WINDOW))) return false;
  if (!(await win.open({ id: PRESET_EDITOR_WINDOW }))) return false;
  request();
  return true;
}

/** « Créer un préréglage… » : éditeur en création. */
export const openPresetCreator = openPresetEditor;

/**
 * « Attribution automatique » (et « Configurer… ») : ouvre SA fenêtre de réglages, sur la section `anchor` si fournie.
 * Même protocole : une AUTRE fenêtre ouverte est fermée par `requestClose` (refus → rien ne change).
 * `true` si la fenêtre est ouverte.
 */
export async function openPresetsSection(win: WindowsPort, anchor?: string): Promise<boolean> {
  if (!(await closeOther(win, AUTO_ASSIGN_WINDOW))) return false;
  return win.open(anchor ? { id: AUTO_ASSIGN_WINDOW, anchor } : { id: AUTO_ASSIGN_WINDOW });
}
