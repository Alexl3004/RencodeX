// ─────────────────────────────────────────────────────────────────────────────
// windows.svelte.ts — fenêtre d'outil ouverte (une seule à la fois) au-dessus de l'Accueil.
//
// Une fenêtre = une section (voir windowsModel.ts). Fine couche réactive sur le modèle pur : le store ne connaît
// ni `navMemory` ni onglets internes (la vue Discord et la période des Statistiques sont gérées par leurs fenêtres).
//
// Une SECONDE fenêtre REMPLACE la première : `open` consulte la garde de la fenêtre remplacée (confirmation si des
// modifications seraient perdues) ; refus → `false`, rien ne change. Rouvrir la fenêtre déjà affichée reste permis
// (ancre, sous-onglet Discord).
//
// Gardes (lot 5) : une fenêtre peut enregistrer une garde de fermeture (registerGuard). `requestClose` et
// `open` (quand il remonte la fenêtre affichée) la consultent AVANT d'agir ; refus → rien ne change.
// `close()` reste le chemin SANS garde (fermeture forcée) : ne l'utiliser que quand la perte est voulue.
//
// Ancres (lot 3) : `open({ id, anchor })` dépose une demande `pendingAnchor` (avec un `nonce` : choisir deux fois
// la même destination la relance). AppWindow la consomme une fois le contenu monté — ou tout de suite si la
// fenêtre était déjà affichée — puis la vide.
//
// `help-tour` n'est pas une fenêtre : `open` ferme la fenêtre courante (garde consultée) puis lance la visite.
//
// Logs est à part : c'est la seule fenêtre FLOTTANTE (les autres s'affichent en place dans leur espace, SpaceView).
// Elle s'ouvre PAR-DESSUS la section affichée sans la remplacer, et se ferme sans y toucher (`logsOpen`).
// ─────────────────────────────────────────────────────────────────────────────

import { requestNewPreset, requestPresetsEditor } from "./presetsEditor.svelte";
import { tour } from "./tour.svelte";
import { onboarding } from "./onboarding.svelte";
import {
  INITIAL_WINDOWS_STATE, anyOpen, closeWindow, createGuardRegistry, discardsCurrent, isOpen,
  WINDOW_ALIASES, isOverlayWindow, isWindowId, openWindow, resolveAnchor, resolveSub,
  type CloseGuard, type WindowId, type WindowRequest, type WindowsState,
} from "./windowsModel";

/** Demande « va à cette ancre » en attente de consommation par la fenêtre `id`. */
export interface PendingAnchor {
  id: WindowId;
  /** Texte de l'ancre ; `undefined` = revenir en haut de la fenêtre. */
  anchor?: string;
  nonce: number;
}

const LOGS: WindowId = "logs";

function createWindows() {
  // `raw` : l'état est remplacé en bloc (jamais muté) ; pas de proxy, l'identité d'objet sert à détecter « rien n'a changé ».
  let state = $state.raw<WindowsState>(INITIAL_WINDOWS_STATE);
  let pending = $state.raw<PendingAnchor | null>(null);
  let nonce = 0;
  /** Vue Discord réellement affichée (la fenêtre Discord la déclare : l'utilisateur change de vue sans passer par `open`). */
  let shownSub: string | undefined;
  const guards = createGuardRegistry();
  /** Console Logs ouverte (flottante, indépendante de `state.current`). */
  let logsOpen = $state(false);
  /** Navigation suspendue (revue avant encodage) : appelée à la place de toute ouverture, pour dire pourquoi. */
  let blocked: (() => void) | null = null;
  /** Une confirmation est en cours : toute autre demande qui en exigerait une est refusée (pas de double invite). */
  let confirming = false;

  /** Consulte la garde de la fenêtre `id` (une seule à la fois). `false` = refus (ou confirmation déjà ouverte). */
  async function guardAllows(id: WindowId): Promise<boolean> {
    if (!guards.has(id)) return true;
    if (confirming) return false;
    confirming = true;
    try { return await guards.check(id); } finally { confirming = false; }
  }

  /**
   * Ouvre `req.id` (en remplaçant la fenêtre ouverte, s'il y en a une). Retourne `true` si la demande a été appliquée,
   * `false` si elle a été refusée : id inconnu, ou garde de la fenêtre remplacée / remontée qui refuse. Sans garde à consulter, tout est
   * appliqué de façon SYNCHRONE (aucun `await` avant) : l'état est à jour dès le retour de l'appel.
   * `help-tour` / `help-setup` : ferme la fenêtre ouverte (garde consultée) puis démarre la visite depuis l'Accueil,
   * ou rouvre l'assistant de configuration.
   */
  async function open(req: WindowRequest): Promise<boolean> {
    if (!isWindowId(req.id)) return false;
    if (req.id === LOGS) { logsOpen = true; return true; }
    if (blocked) { blocked(); return false; }
    // Fenêtre-alias (« Créer / modifier un préréglage ») : on ouvre sa cible ; l'éditeur y est demandé une fois ouverte.
    const target = WINDOW_ALIASES[req.id];
    if (target && target !== "encoding-presets") return open({ ...req, id: target });
    if (target) {
      const opened = await open({ ...req, id: target, editor: false });
      // Recherche (ancre de l'éditeur) : modification du préréglage courant ; menu, palette : création.
      if (opened) (req.editor ? requestPresetsEditor : requestNewPreset)();
      return opened;
    }
    // Statistiques › Encodage : affichée dans l'espace Statistiques comme les autres sections (direction Studio).
    if (isOverlayWindow(req.id)) {
      if (!(await requestClose())) return false;
      if (req.id === "help-setup") await onboarding.reopen();
      else tour.start();
      return true;
    }
    const cur = state.current;
    if (cur && guards.has(cur.id) && discardsCurrent(state, openWindow(state, req, shownSub))) {
      if (!(await guardAllows(cur.id))) return false;
    }
    apply(req);
    return true;
  }

  function apply(req: WindowRequest): void {
    const reopened = state.current?.id === req.id;
    if (state.current && !reopened) { shownSub = undefined; pending = null; } // remplacement : rien ne subsiste de l'ancienne fenêtre
    const next = openWindow(state, req, shownSub);
    if (next !== state) state = next;
    // L'éditeur de préréglage est ouvert par sa fenêtre (montée ou non au moment de l'appel).
    // Navigation explicite (ancre, sous-onglet) ou fenêtre déjà affichée que l'on redemande : elle se positionne
    // (ancre, ou haut de la fenêtre), même si l'état est inchangé.
    if (resolveAnchor(req) !== undefined || resolveSub(req.id, req.sub) !== undefined || reopened) {
      pending = { id: req.id, anchor: resolveAnchor(req), nonce: ++nonce };
    }
  }

  /** Marque la demande `n` comme traitée (ignoré si une demande plus récente l'a remplacée). */
  function consumeAnchor(n: number): void {
    if (pending && pending.nonce === n) pending = null;
  }

  /** Fermeture FORCÉE, sans garde. Les chemins utilisateur (×, Échap, menus) passent par `requestClose`. */
  function close(id?: WindowId): void {
    if (id === LOGS) { logsOpen = false; return; }
    const before = state;
    state = closeWindow(state, id);
    if (state !== before) { pending = null; shownSub = undefined; }
  }

  /**
   * Demande de fermeture (×, Échap, bouton, menus). Consulte la garde de la fenêtre visée : refus → elle reste
   * ouverte et on retourne `false` (jamais d'exception). Rien à fermer pour `id` → `true`.
   */
  async function requestClose(id?: WindowId): Promise<boolean> {
    if (id === LOGS) { logsOpen = false; return true; }
    const cur = state.current;
    if (!cur || (id !== undefined && cur.id !== id)) return true;
    // Sans garde : aucun `await`, la fermeture est synchrone.
    if (guards.has(cur.id) && !(await guardAllows(cur.id))) return false;
    close(cur.id);
    return true;
  }

  /** Ferme toute fenêtre ouverte (via sa garde). `false` si la garde refuse ; rien d'ouvert → `true`. */
  async function closeAllWindows(): Promise<boolean> {
    return requestClose();
  }

  /** La fenêtre Discord déclare la vue qu'elle affiche, pour que `open({ sub })` sache si un remontage est nécessaire. */
  function reportSub(sub: string | undefined): void { shownSub = sub; }

  function registerGuard(id: WindowId, fn: CloseGuard): void { guards.register(id, fn); }
  function unregisterGuard(id: WindowId, fn?: CloseGuard): void { guards.unregister(id, fn); }

  return {
    /** Suspend l'ouverture des pages (sauf Logs) : `say` explique pourquoi ; `null` la rétablit. */
    setBlocked(say: (() => void) | null): void { blocked = say; },
    get current() { return state.current; },
    get seq() { return state.seq; },
    get anyOpen() { return logsOpen || anyOpen(state); },
    get pendingAnchor() { return pending; },
    /** Console Logs ouverte (par-dessus l'Accueil ou un espace). */
    get logsOpen() { return logsOpen; },
    isOpen: (id: WindowId) => (id === LOGS ? logsOpen : isOpen(state, id)),
    open, close, requestClose, closeAllWindows, consumeAnchor, reportSub, registerGuard, unregisterGuard,
  };
}

export const windows = createWindows();
