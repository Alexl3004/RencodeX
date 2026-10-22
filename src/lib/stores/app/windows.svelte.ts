// ─────────────────────────────────────────────────────────────────────────────
// windows.svelte.ts — fenêtre d'outil ouverte (une seule à la fois) au-dessus de l'Accueil.
//
// Fine couche réactive sur windowsModel.ts. La section demandée est écrite dans `navMemory` AVANT
// le (re)montage de la page : chaque page lit `navMemory` à son initialisation.
// ─────────────────────────────────────────────────────────────────────────────

import { navMemory } from "./nav.svelte";
import {
  INITIAL_WINDOWS_STATE, WINDOW_NAV_KEY, anyOpen, closeWindow, isOpen, openWindow, resolveSection,
  type WindowId, type WindowRequest, type WindowsState,
} from "./windowsModel";

function createWindows() {
  // `raw` : l'état est remplacé en bloc (jamais muté) ; pas de proxy, l'identité d'objet sert à détecter « rien n'a changé ».
  let state = $state.raw<WindowsState>(INITIAL_WINDOWS_STATE);

  /** Section affichée par la fenêtre `id` si elle est ouverte (miroir `navMemory`, écrit par la page). */
  function shownSection(id: WindowId): string | undefined {
    const key = WINDOW_NAV_KEY[id];
    return key && isOpen(state, id) ? navMemory[key] : undefined;
  }

  function open(req: WindowRequest): void {
    const next = openWindow(state, req, shownSection(req.id));
    if (next === state) return;
    const key = WINDOW_NAV_KEY[req.id];
    const section = resolveSection(req.id, req.section);
    if (key && section) navMemory[key] = section;
    state = next;
  }

  function close(id?: WindowId): void {
    state = closeWindow(state, id);
  }

  /**
   * Demande de fermeture (×, Échap, bouton). Point d'extension des gardes « modifications non
   * enregistrées » (lot 5) : en attendant, elle ferme toujours.
   */
  async function requestClose(id?: WindowId): Promise<boolean> {
    close(id);
    return true;
  }

  return {
    get current() { return state.current; },
    get seq() { return state.seq; },
    get anyOpen() { return anyOpen(state); },
    isOpen: (id: WindowId) => isOpen(state, id),
    open, close, requestClose,
  };
}

export const windows = createWindows();
