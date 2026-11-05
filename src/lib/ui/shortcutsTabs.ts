// shortcutsTabs.ts — Paramètres › Raccourcis : à quel onglet appartient chaque GROUPE de raccourcis (logique pure, testée).
// Les groupes viennent de `DEFAULTS` (shortcuts.store.svelte.ts) ; les onglets de `WINDOW_TABS["settings-shortcuts"]`.
// Un groupe inconnu (ajouté plus tard sans mise à jour d'ici) tombe dans le PREMIER onglet : un raccourci n'est jamais perdu.
import { WINDOW_TABS } from "./windowTabs";

export type ShortcutTabId = (typeof WINDOW_TABS)["settings-shortcuts"][number]["id"];

export const SHORTCUT_GROUP_TAB: Readonly<Record<string, ShortcutTabId>> = {
  Navigation: "nav",
  Interface: "nav",
  Fichiers: "files",
  Encodage: "encoding",
  "Sélection clavier (liste de fichiers)": "keyboard",
  Inspecteur: "inspector",
  "Sous-titres (modale)": "files",
};

/** Onglet d'un groupe de raccourcis (repli : le premier onglet). */
export function shortcutTabOf(group: string): ShortcutTabId {
  return SHORTCUT_GROUP_TAB[group] ?? WINDOW_TABS["settings-shortcuts"][0].id;
}
