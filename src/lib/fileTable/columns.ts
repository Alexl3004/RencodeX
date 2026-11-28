// Colonnes de la liste de fichiers (en-tête cliquable) — logique pure, sans UI ni store.
import type { SortKey, SortState } from "#lib/fileTable/sortFilter";

export type FileColumnId = "name" | "size" | "audio" | "subs" | "status" | "duration";

export interface FileColumn {
  id: FileColumnId;
  label: string;
  /** Clé de tri du moteur (`sortFilter.ts`). */
  sortKey: SortKey;
}

/** Ordre d'affichage = ordre des cellules de `FileListRow` (Nom · Taille · Audio · Sous-titres · État). */
export const FILE_COLUMNS: readonly FileColumn[] = [
  { id: "name", label: "Nom", sortKey: "name" },
  { id: "size", label: "Taille", sortKey: "size" },
  { id: "audio", label: "Audio", sortKey: "audio" },
  { id: "subs", label: "Sous-titres", sortKey: "subs" },
  { id: "status", label: "État", sortKey: "status" },
] as const;

/** Colonne Durée : facultative (Paramètres › Apparence › Affichage de la file), hors de l'ordre par défaut. */
export const DURATION_COLUMN: FileColumn = { id: "duration", label: "Durée", sortKey: "duration" };

/** Libellés des clés de tri affichés dans le menu « Trier » (toutes les clés proposées par l'UI). */
export const SORT_KEY_LABELS: Partial<Record<SortKey, string>> = {
  name: "Nom", size: "Taille", duration: "Durée", status: "Statut", audio: "Audio", subs: "Sous-titres",
};

export type AriaSort = "ascending" | "descending" | "none";

/** Valeur de `aria-sort` d'un en-tête : seule la colonne triée porte un sens. */
export function ariaSortFor(sort: SortState, key: SortKey): AriaSort {
  if (sort.key !== key) return "none";
  return sort.dir === "asc" ? "ascending" : "descending";
}

/** Infobulle / nom accessible de l'en-tête : dit ce que fera le prochain clic (cycle asc → desc → aucun). */
export function sortHint(sort: SortState, column: FileColumn): string {
  if (sort.key !== column.sortKey) return `Trier par ${column.label.toLowerCase()}`;
  return sort.dir === "asc"
    ? `${column.label} : croissant. Cliquer pour trier en décroissant`
    : `${column.label} : décroissant. Cliquer pour retirer le tri`;
}
