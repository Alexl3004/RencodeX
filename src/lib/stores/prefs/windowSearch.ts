// windowSearch.ts — recherche LOCALE d'une fenêtre de section. Logique pure, testable (aucun Svelte / Tauri / DOM).
//
// Chaque fenêtre (un `WindowId`) n'interroge que SES lignes : l'index est d'abord filtré sur `window === id`, puis classé
// (`searchEntries` : accents et casse ignorés, tous les mots doivent correspondre). Une requête ne remonte donc jamais
// de résultat d'une autre section — contrairement à la palette « Aller à » (paletteModel.ts), seule recherche
// transversale de l'application.
//
// Les trois index (Encodage, Nommage, Paramètres) sont fusionnés ici une fois ; les sections sans ligne indexée
// (Statistiques, Aide, Logs) n'ont pas de recherche locale : `hasLocalSearch` est faux.

import type { WindowId } from "../app/windowsModel";
import { ENCODING_INDEX, RENAMING_INDEX } from "./sectionsIndex";
import { SETTINGS_INDEX, searchEntries, type SearchableEntry } from "./settingsIndex";

/** Ligne cherchable d'une fenêtre : de quoi positionner la fenêtre déjà ouverte (`windows.open`). */
export interface LocalEntry extends SearchableEntry {
  window: WindowId;
  anchor?: string;
  /** Vue Discord (`settings-discord` uniquement). */
  sub?: string;
  /** La ligne vit dans l'éditeur de préréglage (`encoding-presets` uniquement). */
  editor?: boolean;
}

const ALL: readonly LocalEntry[] = [...ENCODING_INDEX, ...RENAMING_INDEX, ...SETTINGS_INDEX];

const BY_WINDOW: ReadonlyMap<WindowId, readonly LocalEntry[]> = (() => {
  const m = new Map<WindowId, LocalEntry[]>();
  for (const e of ALL) (m.get(e.window) ?? m.set(e.window, []).get(e.window)!).push(e);
  return m;
})();

/** Lignes indexées de la fenêtre `id` (vide pour Statistiques, Aide, Logs). */
export function entriesOf(id: WindowId): readonly LocalEntry[] {
  return BY_WINDOW.get(id) ?? [];
}

/** La fenêtre `id` affiche-t-elle un champ de recherche locale ? (au moins une ligne indexée) */
export function hasLocalSearch(id: WindowId): boolean {
  return entriesOf(id).length > 0;
}

/** Lignes de la fenêtre `id` qui correspondent à `query` (au plus `limit`). Requête vide → aucune. */
export function searchInWindow(id: WindowId, query: string, limit = 8): LocalEntry[] {
  return searchEntries(query, entriesOf(id), limit);
}

/** Ancre effective d'une ligne : même règle que la palette (l'ancre par défaut est le libellé). */
export const anchorOf = (e: LocalEntry): string => e.anchor ?? e.label;
