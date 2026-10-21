// columns.ts — définition des 7 colonnes du tableau de fichiers.
// Source unique : libellé, tri, visibilité, largeurs (px). Logique pure, sans UI ni stockage.
// Les largeurs calculées vivent dans `columnWidths.ts`, la persistance dans `columns.store.svelte.ts`.

import type { AppFile } from "$lib/stores/types";
import { sourceVideoInfo } from "$lib/stores/encoding/autoPreset";
import { detectProfileKey } from "$lib/stores/encoding/contentProfiles";

export type ColumnId = "name" | "status" | "size" | "mediaKind" | "codec" | "audio" | "subs";

/** @deprecated Alias de compatibilité (configTransfer.ts) ; utiliser `ColumnId`. À retirer en A2b. */
export type OptCol = ColumnId;

export interface ColumnDef {
  id: ColumnId;
  label: string;
  /**
   * Valeur brute de la colonne pour un fichier (tri, tests). Le tri « statut » dépend en plus de
   * la file d'attente (`pending`) : il est résolu dans `sortFilter.ts`, pas ici.
   */
  accessor: (file: AppFile) => unknown;
  sortable: boolean;
  hideable: boolean;
  defaultVisible: boolean;
  /** Vrai uniquement pour Nom : absorbe l'espace restant, jamais redimensionnée à la main. */
  flex: boolean;
  /** Largeur minimale en px. */
  min: number;
  /** Largeur par défaut en px (0 pour la colonne flexible : elle est toujours calculée). */
  default: number;
}

/** Ordre d'affichage par défaut. Nom reste toujours en tête. */
export const COLUMNS: readonly ColumnDef[] = [
  {
    id: "name", label: "Nom",
    accessor: (f) => f.output_name + f.output_ext,
    sortable: true, hideable: false, defaultVisible: true, flex: true, min: 180, default: 0,
  },
  {
    id: "status", label: "Statut",
    accessor: (f) => f.status,
    sortable: true, hideable: true, defaultVisible: true, flex: false, min: 70, default: 90,
  },
  {
    id: "size", label: "Taille",
    accessor: (f) => f.size_mb,
    sortable: true, hideable: true, defaultVisible: true, flex: false, min: 60, default: 70,
  },
  {
    id: "mediaKind", label: "Type de média",
    accessor: (f) => detectProfileKey(f),
    sortable: true, hideable: true, defaultVisible: true, flex: false, min: 70, default: 90,
  },
  {
    id: "codec", label: "Codec",
    // Codec vidéo de la SOURCE, normalisé (« hevc », « h264 »…) ; null tant que non analysé.
    accessor: (f) => sourceVideoInfo(f.streams).codec,
    sortable: true, hideable: true, defaultVisible: true, flex: false, min: 60, default: 80,
  },
  {
    id: "audio", label: "Audio",
    accessor: (f) => f.audio_langs,
    sortable: true, hideable: true, defaultVisible: true, flex: false, min: 40, default: 50,
  },
  {
    id: "subs", label: "Sous-titres",
    accessor: (f) => f.sub_langs,
    sortable: true, hideable: true, defaultVisible: true, flex: false, min: 40, default: 50,
  },
];

export const COLUMN_IDS: readonly ColumnId[] = COLUMNS.map((c) => c.id);

/** Colonne flexible (Nom). */
export const FLEX_COLUMN_ID: ColumnId = "name";

/** Colonnes à largeur fixe (toutes sauf Nom), dans l'ordre par défaut. */
export const FIXED_COLUMN_IDS: readonly ColumnId[] = COLUMNS.filter((c) => !c.flex).map((c) => c.id);

const BY_ID: Readonly<Record<ColumnId, ColumnDef>> = Object.fromEntries(
  COLUMNS.map((c) => [c.id, c]),
) as Record<ColumnId, ColumnDef>;

export function columnDef(id: ColumnId): ColumnDef {
  return BY_ID[id];
}

export function isColumnId(v: unknown): v is ColumnId {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(BY_ID, v);
}

/**
 * Filtre une liste lue d'un fichier d'import ou d'une sauvegarde : ids connus, masquables,
 * sans doublon. Les anciens ids (« time », « preset ») sont simplement écartés.
 */
export function sanitizeHiddenCols(raw: unknown): ColumnId[] {
  if (!Array.isArray(raw)) return [];
  const out: ColumnId[] = [];
  for (const k of raw) {
    if (isColumnId(k) && BY_ID[k].hideable && !out.includes(k)) out.push(k);
  }
  return out;
}
