// ─────────────────────────────────────────────────────────────────────────────
// windowsModel.ts — logique pure des fenêtres d'outils (testable, sans DOM ni Svelte).
//
// Une seule fenêtre d'outil est ouverte à la fois : en ouvrir une autre REMPLACE la
// courante. L'Accueil reste toujours affiché derrière (fenêtres non modales).
//
// `seq` est une « époque de montage » : elle ne change que si le contenu de la fenêtre doit
// être (re)monté — fenêtre différente, ou section différente de celle déjà affichée. Rouvrir la
// fenêtre déjà visible sur la même section ne remonte rien (aucun état local perdu).
// ─────────────────────────────────────────────────────────────────────────────

import { NAV_ALLOWED, type NavState } from "./navModel";

export type WindowId = "encoding" | "renaming" | "stats" | "settings" | "logs";

export const WINDOW_IDS: readonly WindowId[] = ["encoding", "renaming", "stats", "settings", "logs"];

export interface WindowRequest {
  id: WindowId;
  /** Section à afficher (identifiant de `NAV_ALLOWED`). Inconnue → ignorée (la dernière section mémorisée reste). */
  section?: string;
  /** Ancre (texte de la ligne à retrouver dans la page) : scroll + surlignage après ouverture (lot 3). Absente → haut de la fenêtre. */
  anchor?: string;
  /** Sous-onglet Discord (`NAV_ALLOWED.settingsDiscord`), seulement pour Paramètres › Discord. Inconnu → ignoré. */
  sub?: string;
  /** La ligne vit dans l'éditeur de préréglage (Encodage › Préréglages) : il doit être ouvert avant le scroll. */
  editor?: boolean;
}

export interface WindowsState {
  current: WindowRequest | null;
  /** Époque de montage du contenu (voir en-tête). */
  seq: number;
}

export const INITIAL_WINDOWS_STATE: WindowsState = { current: null, seq: 0 };

/** Clé de `navMemory` qui porte la section active de chaque fenêtre (Logs : aucune). */
export const WINDOW_NAV_KEY: Readonly<Partial<Record<WindowId, keyof NavState>>> = {
  encoding: "encoding",
  renaming: "renaming",
  stats: "dashboard",
  settings: "settings",
};

export function isWindowId(v: unknown): v is WindowId {
  return typeof v === "string" && (WINDOW_IDS as readonly string[]).includes(v);
}

/** Section demandée si elle est valide pour cette fenêtre, sinon `undefined`. */
export function resolveSection(
  id: WindowId,
  section: string | undefined,
  allowed: Record<keyof NavState, readonly string[]> = NAV_ALLOWED,
): string | undefined {
  const key = WINDOW_NAV_KEY[id];
  if (!section || !key) return undefined;
  return allowed[key].includes(section) ? section : undefined;
}

/** Sous-onglet Discord demandé s'il est valide (fenêtre Paramètres uniquement), sinon `undefined`. */
export function resolveSub(
  id: WindowId,
  sub: string | undefined,
  allowed: Record<keyof NavState, readonly string[]> = NAV_ALLOWED,
): string | undefined {
  if (id !== "settings" || !sub) return undefined;
  return allowed.settingsDiscord.includes(sub) ? sub : undefined;
}

/**
 * Ouvre `req.id` (remplace la fenêtre courante). `shownSection` / `shownSub` = section et sous-onglet
 * Discord actuellement affichés par la fenêtre de même id, si elle est ouverte : ils servent à décider
 * d'un remontage. Retourne le MÊME objet d'état quand rien ne change.
 */
export function openWindow(
  state: WindowsState,
  req: WindowRequest,
  shownSection?: string,
  shownSub?: string,
): WindowsState {
  if (!isWindowId(req.id)) return state;
  const section = resolveSection(req.id, req.section);
  const sub = resolveSub(req.id, req.sub);
  const cur = state.current;

  if (cur && cur.id === req.id) {
    const remount =
      (section !== undefined && section !== shownSection) ||
      (sub !== undefined && sub !== shownSub);
    if (!remount && req.anchor === cur.anchor) return state;
    return {
      current: { id: req.id, section: section ?? cur.section, anchor: req.anchor },
      seq: remount ? state.seq + 1 : state.seq,
    };
  }
  return { current: { id: req.id, section, anchor: req.anchor }, seq: state.seq + 1 };
}

/** Ferme la fenêtre courante (ou seulement `id` s'il est donné et correspond). */
export function closeWindow(state: WindowsState, id?: WindowId): WindowsState {
  if (!state.current) return state;
  if (id !== undefined && state.current.id !== id) return state;
  return { current: null, seq: state.seq };
}

export const anyOpen = (s: WindowsState): boolean => s.current !== null;
export const isOpen = (s: WindowsState, id: WindowId): boolean => s.current?.id === id;

// ─── Fenêtres : titre et dimensions par défaut ───────────────────────────────

export interface WindowMeta {
  title: string;
  /** Dimensions par défaut en px (plafonnées à la fenêtre de l'app). */
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
}

export const WINDOW_META: Readonly<Record<WindowId, WindowMeta>> = {
  encoding: { title: "Encodage",     width: 860, height: 520, minWidth: 560, minHeight: 320 },
  renaming: { title: "Nommage",      width: 860, height: 520, minWidth: 560, minHeight: 320 },
  stats:    { title: "Statistiques", width: 860, height: 520, minWidth: 560, minHeight: 320 },
  settings: { title: "Paramètres",   width: 860, height: 520, minWidth: 560, minHeight: 320 },
  logs:     { title: "Logs",         width: 760, height: 440, minWidth: 480, minHeight: 280 },
};

// ─── Barre de menus ──────────────────────────────────────────────────────────

export type MenuId = "encoding" | "renaming" | "stats" | "settings" | "help";

export type MenuAction =
  | { kind: "window"; id: WindowId; section?: string }
  | { kind: "tour" };

export interface MenuEntry {
  label: string;
  action: MenuAction;
}

export interface MenuDef {
  id: MenuId;
  label: string;
  /** Valeur de `data-tour` du déclencheur (la visite guidée pointe encore ces noms jusqu'au lot 6). */
  dataTour?: string;
  entries: MenuEntry[];
}

const win = (id: WindowId, section?: string): MenuAction => ({ kind: "window", id, section });

// Libellés = ceux de la barre latérale de chaque page (pas de second vocabulaire).
export const MENUS: readonly MenuDef[] = [
  {
    id: "encoding", label: "Encodage", dataTour: "tab-encoding",
    entries: [
      { label: "Préréglages",  action: win("encoding", "presets") },
      { label: "Audio",        action: win("encoding", "audio") },
      { label: "Vérification", action: win("encoding", "verify") },
    ],
  },
  {
    id: "renaming", label: "Nommage", dataTour: "tab-renaming",
    entries: [
      { label: "Template",   action: win("renaming", "template") },
      { label: "Langues",    action: win("renaming", "langtags") },
      { label: "Format",     action: win("renaming", "format") },
      { label: "Exclusions", action: win("renaming", "groups") },
      { label: "Aperçu",     action: win("renaming", "preview") },
    ],
  },
  {
    id: "stats", label: "Statistiques", dataTour: "tab-stats",
    entries: [
      { label: "Encodage",   action: win("stats", "encodage") },
      { label: "Extraction", action: win("stats", "extraction") },
      { label: "Historique", action: win("stats", "historique") },
      { label: "Fichiers",   action: win("stats", "fichiers") },
    ],
  },
  {
    id: "settings", label: "Paramètres", dataTour: "settings",
    entries: [
      { label: "Apparence",     action: win("settings", "appearance") },
      { label: "Notifications", action: win("settings", "notifications") },
      { label: "FFmpeg",        action: win("settings", "ffmpeg") },
      { label: "Chemins",       action: win("settings", "presets") },
      { label: "Raccourcis",    action: win("settings", "shortcuts") },
      { label: "Discord",       action: win("settings", "discord") },
      { label: "Transfert",     action: win("settings", "transfer") },
    ],
  },
  {
    id: "help", label: "Aide",
    entries: [
      // « À propos » vit encore dans Paramètres (déplacement au lot 7).
      { label: "À propos",       action: win("settings", "about") },
      { label: "Visite guidée",  action: { kind: "tour" } },
    ],
  },
];
