// ─────────────────────────────────────────────────────────────────────────────
// windows.svelte.ts — fenêtre d'outil ouverte (une seule à la fois) au-dessus de l'Accueil.
//
// Fine couche réactive sur windowsModel.ts. La section demandée est écrite dans `navMemory` AVANT
// le (re)montage de la page : chaque page lit `navMemory` à son initialisation.
//
// Ancres (lot 3) : `open({ id, section, anchor })` dépose aussi une demande `pendingAnchor`
// (avec un `nonce` : choisir deux fois la même destination la relance). AppWindow la consomme une
// fois le contenu monté — ou tout de suite si la fenêtre était déjà affichée — puis la vide.
// ─────────────────────────────────────────────────────────────────────────────

import { navMemory } from "./nav.svelte";
import { requestPresetsEditor } from "./presetsEditor.svelte";
import {
  INITIAL_WINDOWS_STATE, WINDOW_NAV_KEY, anyOpen, closeWindow, isOpen, isWindowId, openWindow,
  resolveSection, resolveSub,
  type WindowId, type WindowRequest, type WindowsState,
} from "./windowsModel";

/** Demande « va à cette ancre » en attente de consommation par la fenêtre `id`. */
export interface PendingAnchor {
  id: WindowId;
  /** Texte de l'ancre ; `undefined` = revenir en haut de la fenêtre. */
  anchor?: string;
  nonce: number;
}

function createWindows() {
  // `raw` : l'état est remplacé en bloc (jamais muté) ; pas de proxy, l'identité d'objet sert à détecter « rien n'a changé ».
  let state = $state.raw<WindowsState>(INITIAL_WINDOWS_STATE);
  let pending = $state.raw<PendingAnchor | null>(null);
  let nonce = 0;

  /** Section affichée par la fenêtre `id` si elle est ouverte (miroir `navMemory`, écrit par la page). */
  function shownSection(id: WindowId): string | undefined {
    const key = WINDOW_NAV_KEY[id];
    return key && isOpen(state, id) ? navMemory[key] : undefined;
  }

  /** Sous-onglet Discord affiché si Paramètres est ouverte (miroir `navMemory`). */
  function shownSub(id: WindowId): string | undefined {
    return id === "settings" && isOpen(state, id) ? navMemory.settingsDiscord : undefined;
  }

  function open(req: WindowRequest): void {
    if (!isWindowId(req.id)) return;
    const next = openWindow(state, req, shownSection(req.id), shownSub(req.id));
    const key = WINDOW_NAV_KEY[req.id];
    const section = resolveSection(req.id, req.section);
    const sub = resolveSub(req.id, req.sub);
    if (next !== state) {
      if (key && section) navMemory[key] = section;
      if (sub) navMemory.settingsDiscord = sub;
      state = next;
    }
    // L'éditeur de préréglage est ouvert par l'onglet Préréglages (monté ou non au moment de l'appel).
    if (req.editor && req.id === "encoding") requestPresetsEditor();
    // Navigation explicite (section, sous-onglet ou ancre) : la fenêtre se positionne, même si l'état est inchangé.
    if (req.section !== undefined || req.anchor !== undefined || req.sub !== undefined) {
      pending = { id: req.id, anchor: req.anchor, nonce: ++nonce };
    }
  }

  /** Marque la demande `n` comme traitée (ignoré si une demande plus récente l'a remplacée). */
  function consumeAnchor(n: number): void {
    if (pending && pending.nonce === n) pending = null;
  }

  function close(id?: WindowId): void {
    const before = state;
    state = closeWindow(state, id);
    if (state !== before) pending = null;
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
    get pendingAnchor() { return pending; },
    isOpen: (id: WindowId) => isOpen(state, id),
    open, close, requestClose, consumeAnchor,
  };
}

export const windows = createWindows();
