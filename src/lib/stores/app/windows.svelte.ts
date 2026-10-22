// ─────────────────────────────────────────────────────────────────────────────
// windows.svelte.ts — fenêtre d'outil ouverte (une seule à la fois) au-dessus de l'Accueil.
//
// Fine couche réactive sur windowsModel.ts. La section demandée est écrite dans `navMemory` AVANT
// le (re)montage de la page : chaque page lit `navMemory` à son initialisation.
//
// Gardes (lot 5) : une fenêtre peut enregistrer une garde de fermeture (registerGuard). `requestClose` et
// `open` (quand il remplace ou remonte la fenêtre affichée) la consultent AVANT d'agir ; refus → rien ne change.
// `close()` reste le chemin SANS garde (fermeture forcée) : ne l'utiliser que quand la perte est voulue.
//
// Ancres (lot 3) : `open({ id, section, anchor })` dépose aussi une demande `pendingAnchor`
// (avec un `nonce` : choisir deux fois la même destination la relance). AppWindow la consomme une
// fois le contenu monté — ou tout de suite si la fenêtre était déjà affichée — puis la vide.
// ─────────────────────────────────────────────────────────────────────────────

import { navMemory } from "./nav.svelte";
import { requestPresetsEditor } from "./presetsEditor.svelte";
import {
  INITIAL_WINDOWS_STATE, WINDOW_NAV_KEY, anyOpen, closeWindow, createGuardRegistry, discardsCurrent, isOpen,
  isWindowId, openWindow, resolveSection, resolveSub,
  type CloseGuard, type WindowId, type WindowRequest, type WindowsState,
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
  const guards = createGuardRegistry();
  /** Une confirmation est en cours : toute autre demande qui en exigerait une est refusée (pas de double invite). */
  let confirming = false;

  /** Consulte la garde de la fenêtre `id` (une seule à la fois). `false` = refus (ou confirmation déjà ouverte). */
  async function guardAllows(id: WindowId): Promise<boolean> {
    if (!guards.has(id)) return true;
    if (confirming) return false;
    confirming = true;
    try { return await guards.check(id); } finally { confirming = false; }
  }

  /** Section affichée par la fenêtre `id` si elle est ouverte (miroir `navMemory`, écrit par la page). */
  function shownSection(id: WindowId): string | undefined {
    const key = WINDOW_NAV_KEY[id];
    return key && isOpen(state, id) ? navMemory[key] : undefined;
  }

  /** Sous-onglet Discord affiché si Paramètres est ouverte (miroir `navMemory`). */
  function shownSub(id: WindowId): string | undefined {
    return id === "settings" && isOpen(state, id) ? navMemory.settingsDiscord : undefined;
  }

  /**
   * Ouvre `req.id`. Retourne `true` si la demande a été appliquée, `false` si elle a été refusée (id inconnu, ou
   * garde de la fenêtre remplacée / remontée qui refuse). Sans garde à consulter, tout est appliqué de façon
   * SYNCHRONE (aucun `await` avant) : l'état est à jour dès le retour de l'appel.
   */
  async function open(req: WindowRequest): Promise<boolean> {
    if (!isWindowId(req.id)) return false;
    const cur = state.current;
    if (cur && guards.has(cur.id) && discardsCurrent(state, openWindow(state, req, shownSection(req.id), shownSub(req.id)))) {
      if (!(await guardAllows(cur.id))) return false;
    }
    apply(req);
    return true;
  }

  function apply(req: WindowRequest): void {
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

  /** Fermeture FORCÉE, sans garde. Les chemins utilisateur (×, Échap, menus) passent par `requestClose`. */
  function close(id?: WindowId): void {
    const before = state;
    state = closeWindow(state, id);
    if (state !== before) pending = null;
  }

  /**
   * Demande de fermeture (×, Échap, bouton, menus). Consulte la garde de la fenêtre visée : refus → elle reste
   * ouverte et on retourne `false` (jamais d'exception). Rien à fermer pour `id` → `true`.
   */
  async function requestClose(id?: WindowId): Promise<boolean> {
    const cur = state.current;
    if (!cur || (id !== undefined && cur.id !== id)) return true;
    // Sans garde : aucun `await`, la fermeture est synchrone.
    if (guards.has(cur.id) && !(await guardAllows(cur.id))) return false;
    close(cur.id);
    return true;
  }

  /**
   * Ferme toute fenêtre d'outil ouverte (il n'y en a qu'une à la fois), gardes comprises. `false` = une garde refuse,
   * la fenêtre reste ouverte. Sert à la visite guidée, qui part toujours de l'Accueil.
   */
  const closeAllWindows = (): Promise<boolean> => requestClose();

  function registerGuard(id: WindowId, fn: CloseGuard): void { guards.register(id, fn); }
  function unregisterGuard(id: WindowId, fn?: CloseGuard): void { guards.unregister(id, fn); }

  return {
    get current() { return state.current; },
    get seq() { return state.seq; },
    get anyOpen() { return anyOpen(state); },
    get pendingAnchor() { return pending; },
    isOpen: (id: WindowId) => isOpen(state, id),
    open, close, requestClose, closeAllWindows, consumeAnchor, registerGuard, unregisterGuard,
  };
}

export const windows = createWindows();
