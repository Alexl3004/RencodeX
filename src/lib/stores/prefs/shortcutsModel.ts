// ─────────────────────────────────────────────────────────────────────────────
// shortcutsModel.ts — logique pure des raccourcis clavier (testable sans DOM ni Svelte).
//
// Ce que ce module décide (ShortcutManager.svelte ne fait que l'appliquer) :
//   • quel raccourci correspond à une touche, et s'il est SUSPENDU parce qu'une fenêtre d'outil est ouverte ;
//   • quelle fenêtre ferme Échap (jamais plus d'une, jamais en cascade) ;
//   • quel champ de recherche reçoit Ctrl+F (fenêtre au premier plan d'abord, puis l'Accueil) ;
//   • comment relire les surcharges utilisateur enregistrées (ids supprimés ignorés, pas de raccourci fantôme).
// ─────────────────────────────────────────────────────────────────────────────

import { sanitizeShortcutOverrides } from "./configTransfer";
import type { WindowId, WindowRequest } from "../app/windowsModel";

// ── Bindings ────────────────────────────────────────────────────────────────

export type Binding = { ctrl?: boolean; shift?: boolean; alt?: boolean; key: string };

export const normKey = (k: string) => (k.length === 1 ? k.toLowerCase() : k);

export function bindingEquals(a: Binding, b: Binding): boolean {
  return (
    !!a.ctrl === !!b.ctrl &&
    !!a.shift === !!b.shift &&
    !!a.alt === !!b.alt &&
    normKey(a.key) === normKey(b.key)
  );
}

// ── Raccourcis → fenêtres d'outils ──────────────────────────────────────────

/**
 * Fenêtre ouverte par chaque raccourci de navigation : une SECTION (une fenêtre = une section), la première de
 * son menu — il n'y a plus de « dernière section vue » à rouvrir. `open-help` (F1) ouvre « À propos ».
 */
export const WINDOW_SHORTCUT_TARGETS = {
  // Espaces de la barre de gauche (Ctrl+2/3/4) : un seul jeu ; Ctrl+Maj+E/N/S ouvraient exactement la même chose.
  "goto-presets":  { id: "encoding-presets" },
  "open-auto-assign": { id: "encoding-auto-assign" },
  "open-audio-rules": { id: "encoding-audio" },
  "open-verify":   { id: "encoding-verify" },
  "goto-renaming": { id: "renaming-template" },
  "goto-stats":    { id: "stats-encoding" },
  "goto-releases": { id: "releases" },
  "open-help":     { id: "help-about" },
  "goto-settings": { id: "settings-home" },
  "goto-logs":     { id: "logs" },
} as const satisfies Record<string, WindowRequest>;

export type WindowShortcutId = keyof typeof WINDOW_SHORTCUT_TARGETS;

export function isWindowShortcut(id: string): id is WindowShortcutId {
  return Object.prototype.hasOwnProperty.call(WINDOW_SHORTCUT_TARGETS, id);
}

/** Raccourci qui ouvre la fenêtre `windowId` (pour l'indice des menus), ou `null` s'il n'y en a pas. */
export function shortcutForWindow(windowId: WindowId): WindowShortcutId | null {
  const hit = (Object.entries(WINDOW_SHORTCUT_TARGETS) as [WindowShortcutId, WindowRequest][]).find(([, r]) => r.id === windowId);
  return hit ? hit[0] : null;
}

// ── Suspension pendant qu'une fenêtre d'outil est ouverte ───────────────────

/**
 * Raccourcis qui agissent sur la liste de fichiers de l'Accueil (ou sur son fichier focalisé / son inspecteur).
 * Tant qu'une fenêtre d'outil est ouverte, ils sont ignorés : rien n'est transmis à la table, et la touche
 * garde son effet natif (ex. Entrée sur un bouton de la fenêtre, lettre tapée dans un champ).
 *
 * Ne figurent PAS ici (ils restent actifs avec une fenêtre ouverte) : navigation (`open-*`, `goto-*`),
 * palette, recherche, ajout / scan, extraction, encodage, pause, préréglage / sortie, vider la session,
 * annuler / rétablir.
 */
export const FILE_SHORTCUT_IDS: ReadonlySet<string> = new Set([
  // Fichiers
  "delete-selected", "select-all", "deselect-all", "rename-file",
  // Inspecteur (onglets du fichier focalisé)
  "file-info", "file-thumbnail", "file-expand", "open-studio", "player-expand",
  // Sélection clavier (liste de fichiers)
  "file-rename", "file-menu", "file-chapter-import", "file-chapter-export",
  "file-encode", "file-retry", "file-open-output",
  // File d'attente (ordre, revue, groupes, disposition, colonne de vues, inspecteur)
  "toggle-views", "toggle-inspector", "queue-move-up", "queue-move-down", "queue-next-issue", "queue-prev-issue", "queue-goto-encoding",
  "queue-toggle-layout", "queue-collapse-all", "queue-expand-all", "queue-clear-done",
]);

export function isSuspendedByWindow(id: string, anyOpen: boolean): boolean {
  return anyOpen && FILE_SHORTCUT_IDS.has(id);
}

// ── Décision pour une touche ────────────────────────────────────────────────

export interface KeyContext {
  /** `windows.anyOpen`. */
  anyOpen: boolean;
  /** La palette de commandes est ouverte : seule sa propre touche (fermeture) reste active. */
  paletteOpen?: boolean;
}

export type KeyDecision =
  /** Exécuter l'action `id`. */
  | { kind: "run"; id: string }
  /** Alias fixes non configurables : Ctrl+Y (rétablir), Retour arrière (supprimer). */
  | { kind: "fixed"; action: "redo" | "delete-selected" }
  /** Reconnue mais suspendue (fenêtre ouverte) : ni exécutée, ni consommée, ni transmise à la table. */
  | { kind: "suspended"; id: string }
  /** Reconnue mais ignorée (palette ouverte). */
  | { kind: "blocked" }
  | { kind: "none" };

/**
 * `pressed` : touche normalisée (voir `eventKey`). `shortcuts` : raccourcis effectifs (défauts + surcharges).
 * Le premier raccourci qui correspond décide — comme la boucle historique de ShortcutManager.
 */
export function decideKey(
  pressed: Binding,
  shortcuts: ReadonlyArray<{ id: string; binding: Binding }>,
  ctx: KeyContext,
): KeyDecision {
  for (const s of shortcuts) {
    if (!bindingEquals(s.binding, pressed)) continue;
    if (ctx.paletteOpen && s.id !== "command-palette") return { kind: "blocked" };
    if (isSuspendedByWindow(s.id, ctx.anyOpen)) return { kind: "suspended", id: s.id };
    return { kind: "run", id: s.id };
  }
  // Non configurables
  if (pressed.ctrl && !pressed.shift && !pressed.alt && pressed.key === "y") {
    return { kind: "fixed", action: "redo" };
  }
  if (!pressed.ctrl && !pressed.shift && pressed.key === "Backspace") {
    return ctx.anyOpen ? { kind: "suspended", id: "backspace" } : { kind: "fixed", action: "delete-selected" };
  }
  return { kind: "none" };
}

// ── Exécution ───────────────────────────────────────────────────────────────

/** Actions par id (ShortcutManager.ACTIONS). Une action retourne `false` quand sa garde métier refuse. */
export type ActionMap = Readonly<Record<string, (() => boolean | void) | undefined>>;

/**
 * Point d'entrée unique d'exécution (clavier, menu contextuel, palette). Retourne `true` si l'action a été
 * exécutée et la touche consommée. Une action SUSPENDUE n'est jamais appelée — donc jamais transmise à la table
 * (les actions de fichier ne font que lui dispatcher un évènement) ; un id inconnu (supprimé, périmé) est sans effet.
 */
export function runShortcut(id: string, anyOpen: boolean, actions: ActionMap): boolean {
  if (isSuspendedByWindow(id, anyOpen)) return false;
  if (!Object.prototype.hasOwnProperty.call(actions, id)) return false;
  const action = actions[id];
  return !!action && action() !== false;
}

/** Route une touche : `true` = exécutée → le composant appelle `preventDefault()`. `false` = on ne touche à rien. */
export function routeKey(
  pressed: Binding,
  shortcuts: ReadonlyArray<{ id: string; binding: Binding }>,
  ctx: KeyContext,
  actions: ActionMap,
): boolean {
  const d = decideKey(pressed, shortcuts, ctx);
  switch (d.kind) {
    case "run": return runShortcut(d.id, ctx.anyOpen, actions);
    case "fixed": return runShortcut(d.action, ctx.anyOpen, actions);
    default: return false; // suspended · blocked · none
  }
}

// ── Échap ───────────────────────────────────────────────────────────────────

export interface EscapeContext {
  /** Fenêtre d'outil au premier plan (`windows.current?.id`). */
  windowId: WindowId | null;
  /** Un <KeyCapture> écoute (la touche lui appartient). */
  capturing: boolean;
  paletteOpen: boolean;
  tourVisible: boolean;
  /** Menu ouvert ou vraie modale (elles gèrent leur propre Échap). */
  overlayOpen: boolean;
  /** Focus dans un champ de saisie / une liste déroulante (l'éditeur garde son Échap). */
  editableFocused: boolean;
}

/**
 * Fenêtre à fermer avec Échap, ou `null` si la touche appartient à autre chose.
 * Une seule cible possible → pas de cascade : un Échap ferme la fenêtre au premier plan et rien d'autre
 * (le composant stoppe la propagation, donc ni sortie du mode sélection, ni second `requestClose`).
 */
export function escapeTarget(c: EscapeContext): WindowId | null {
  if (!c.windowId) return null;
  if (c.capturing || c.paletteOpen || c.tourVisible || c.overlayOpen || c.editableFocused) return null;
  return c.windowId;
}

// ── Ctrl+F ──────────────────────────────────────────────────────────────────

export interface SearchCandidate<T> {
  el: T;
  /** Le champ est dans la fenêtre d'outil au premier plan. */
  inWindow: boolean;
  /** Champ « global » (recherche des Paramètres) : cède la place au filtre propre à la page affichée. */
  global: boolean;
  /** Visible dans la fenêtre de l'app. */
  onScreen: boolean;
}

/**
 * Champ de recherche visé par Ctrl+F : celui de la fenêtre au premier plan s'il y en a un, sinon celui de
 * l'Accueil. Dans chaque cas : champ local avant champ global, puis celui qui est à l'écran, puis le premier.
 */
export function pickSearchField<T>(cands: readonly SearchCandidate<T>[]): T | null {
  const inWindow = cands.filter((c) => c.inWindow);
  const scope = inWindow.length > 0 ? inWindow : cands.filter((c) => !c.inWindow);
  const local = scope.filter((c) => !c.global);
  const pool = local.length > 0 ? local : scope;
  return (pool.find((c) => c.onScreen) ?? pool[0])?.el ?? null;
}

// ── Surcharges enregistrées : migration ─────────────────────────────────────

export interface DefaultBinding { id: string; binding: Binding }

export interface NormalizedOverrides {
  overrides: Record<string, Binding>;
  /** Ids présents dans l'entrée mais écartés (inconnus / supprimés, mal formés, ou masqués par un défaut). */
  dropped: string[];
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Nettoie des surcharges lues du stockage ou d'un import. Ne lève jamais.
 *  1. id inconnu (ex. `goto-tab-3`, `toggle-sidebar` supprimés) ou liaison mal formée → écarté ;
 *  2. surcharge identique au raccourci PAR DÉFAUT d'une autre action → écartée : sans ça, un nouveau défaut
 *     (ex. Ctrl+Maj+E) serait masqué en silence par l'ancienne surcharge, qui gagnerait à l'ordre de la liste.
 *     Les échanges légitimes (A prend le défaut de B et B celui de A) sont conservés.
 */
export function normalizeOverrides(raw: unknown, defaults: readonly DefaultBinding[]): NormalizedOverrides {
  const rawIds = isPlainObject(raw) ? Object.keys(raw) : [];
  const valid = new Set(defaults.map((d) => d.id));
  const overrides = sanitizeShortcutOverrides(raw, valid) as Record<string, Binding>;

  const eff = new Map(
    defaults.map((d) => [d.id, { binding: overrides[d.id] ?? d.binding, overridden: d.id in overrides }]),
  );
  for (const d of defaults) {
    if (!(d.id in overrides)) continue;
    const mine = eff.get(d.id)!.binding;
    const shadowsDefault = defaults.some((o) => {
      if (o.id === d.id) return false;
      const e = eff.get(o.id)!;
      return !e.overridden && bindingEquals(e.binding, mine);
    });
    if (shadowsDefault) {
      delete overrides[d.id];
      eff.set(d.id, { binding: d.binding, overridden: false });
    }
  }

  return { overrides, dropped: rawIds.filter((id) => !(id in overrides)) };
}

/** Relit le JSON du stockage : absent ou corrompu → aucune surcharge (jamais d'exception). */
export function parseStoredOverrides(text: string | null, defaults: readonly DefaultBinding[]): NormalizedOverrides {
  if (!text) return { overrides: {}, dropped: [] };
  try {
    return normalizeOverrides(JSON.parse(text), defaults);
  } catch {
    return { overrides: {}, dropped: [] };
  }
}
