// queueBarOptions.ts — choix des menus « Trier », « Grouper » et de disposition de la file, partagés entre la barre de la
// file (QueueBar) et le menu contextuel du vide de la file (QueueContextMenu, via FileTable).

import { tableView } from "#lib/fileTable/tableView.store.svelte";
import type { GroupBy } from "#lib/fileTable/sortFilter";
import type { GridStyle } from "#lib/stores/app/queueLayout.svelte";
import type { ListLines } from "#lib/stores/appearance/appearanceModel";

/** « File » = pas de tri : ordre de la file d'encodage (seul ordre qui autorise le glisser-déposer).
 *  "column" : tri posé depuis l'en-tête, absent du Segmented. */
export type SortChoice = "queue" | "name" | "size" | "duration" | "status" | "column";

export const SORT_OPTIONS: { id: SortChoice; label: string }[] = [
  { id: "queue", label: "Ordre d'ajout" }, { id: "name", label: "Nom" }, { id: "size", label: "Taille" },
  { id: "duration", label: "Durée" }, { id: "status", label: "Statut" },
];
export const GRID_STYLE_OPTIONS: { id: GridStyle; label: string }[] = [{ id: "cards", label: "Cartes" }, { id: "tiles", label: "Vignettes" }];
export const LIST_LINES_OPTIONS: { id: ListLines; label: string }[] = [{ id: "two", label: "Deux lignes" }, { id: "one", label: "Une ligne" }];
export const GROUP_OPTIONS: { id: GroupBy; label: string }[] = [
  { id: "none", label: "Aucun" }, { id: "season", label: "Saison" }, { id: "series", label: "Série" }, { id: "status", label: "Statut" },
];

/** Le Segmented ne propose que les clés du menu ; un tri posé depuis l'en-tête (Audio, Sous-titres…) n'en sélectionne aucune. */
export function sortChoiceOf(key: string | null): SortChoice {
  return key === null ? "queue" : SORT_OPTIONS.some((o) => o.id === key) ? (key as SortChoice) : "column";
}

/** Garde le sens choisi quand on change de critère ; « File » le remet à croissant. */
export function applySortChoice(id: SortChoice) {
  if (id === "column") return;
  const sort = tableView.sort;
  tableView.sort = id === "queue" ? { key: null, dir: "asc" } : { key: id, dir: sort.dir };
}
