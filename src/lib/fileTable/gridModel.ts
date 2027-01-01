// gridModel.ts — vue GRILLE de la file d'attente (direction Studio), logique pure.
//  - Blocs : les items aplatis (listItems.ts) regroupés en « en-tête + tuiles », dans l'ordre visuel ; un groupe replié
//    garde son en-tête, sans tuiles. Sans groupement, un seul bloc sans en-tête.
//  - Navigation clavier : ← / → fichier précédent / suivant, ↑ / ↓ une rangée (`cols` tuiles), bornée.
//  - Horodatage de la vignette : vers 10 % de la durée (évite génériques et écrans noirs).
//  - Ligne de méta d'une tuile, compacte : « S02E04 · 1080p · 47m » à gauche (tronquée si besoin), « 2,3 Go » à droite
//    (toujours visible).

import type { AppFile } from "#lib/stores/types";
import type { GroupItem, ListItem } from "./listItems";
import { resolutionCell } from "./rowModel";
import { frNum } from "#lib/utils";

export interface GridBlock {
  /** En-tête du bloc ; `null` quand la liste n'est pas groupée. */
  group: GroupItem | null;
  files: AppFile[];
}

export function gridBlocks(items: readonly ListItem[]): GridBlock[] {
  const blocks: GridBlock[] = [];
  let cur: GridBlock | null = null;
  for (const it of items) {
    if (it.type === "group") {
      cur = { group: it, files: [] };
      blocks.push(cur);
    } else {
      if (!cur) { cur = { group: null, files: [] }; blocks.push(cur); }
      cur.files.push(it.file);
    }
  }
  return blocks;
}

/** Taille maximale (fichiers du groupe, repliés compris) d'une œuvre rangée en bloc compact. */
export const PACK_MAX_FILES = 2;

/** Rangée de la grille : un bloc seul (pleine largeur) ou plusieurs petits blocs qui se partagent la trame. */
export type GridRow = { kind: "single"; block: GridBlock } | { kind: "packed"; blocks: GridBlock[] };

/**
 * Mise en page : les petits groupes (≤ `max` fichiers) qui se suivent partagent une même trame, côte à côte, au lieu
 * d'une ligne entière chacun ; les grands groupes et le bloc sans en-tête restent seuls. L'ordre est conservé.
 */
export function packGridBlocks(blocks: readonly GridBlock[], max = PACK_MAX_FILES): GridRow[] {
  const rows: GridRow[] = [];
  for (const b of blocks) {
    const small = b.group !== null && b.group.group.files.length <= max;
    const last = rows[rows.length - 1];
    if (!small) rows.push({ kind: "single", block: b });
    else if (last?.kind === "packed") last.blocks.push(b);
    else rows.push({ kind: "packed", blocks: [b] });
  }
  return rows;
}

/** Largeur d'une bande (mode Cartes), en part de --cell-min. */
export const CARD_WIDTH = 0.93;

/** Largeur d'une vignette (minimale en « Auto »), en part de --cell-min, et hauteur de son image (en part de cette largeur). */
export const TILE_SHAPE = { capture: { width: 0.76, ratio: 0.5625 }, poster: { width: 0.66, ratio: 1.5 } } as const;

/**
 * Colonnes d'une rangée de vignettes : autant que la largeur le permet (`base`), sauf si moins de colonnes remplissent
 * la rangée : œuvre plus courte que la rangée, ou une colonne de moins qui évite un trou en bas (6 fichiers : 3 + 3, pas 4 + 2).
 */
export function tileColumns(count: number, width: number, min: number, gap: number): { base: number; cols: number } {
  const base = Math.max(1, Math.floor((width + gap) / (min + gap)));
  if (count <= 0) return { base, cols: base };
  if (count <= base) return { base, cols: count };
  return { base, cols: count % base !== 0 && base > 2 && count % (base - 1) === 0 ? base - 1 : base };
}

/** Hauteur d'image d'une rangée élargie : elle suit la largeur des cases, sans dépasser la moitié en plus. */
export function tileStretch({ base, cols }: { base: number; cols: number }): number {
  return Math.min(1.5, base / cols);
}

export type GridKey ="ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

export function isGridKey(k: string): k is GridKey {
  return k === "ArrowLeft" || k === "ArrowRight" || k === "ArrowUp" || k === "ArrowDown";
}

/** Index visé par une flèche dans la grille (ordre visuel, `cols` tuiles par rangée). Sans focus : premier / dernier. */
export function gridStep(current: number, length: number, key: GridKey, cols: number): number {
  if (length <= 0) return -1;
  const forward = key === "ArrowRight" || key === "ArrowDown";
  if (current < 0) return forward ? 0 : length - 1;
  const step = key === "ArrowLeft" || key === "ArrowRight" ? 1 : Math.max(1, Math.floor(cols));
  return Math.max(0, Math.min(length - 1, current + (forward ? step : -step)));
}

const pad = (n: number) => String(n).padStart(2, "0");

/** « HH:MM:SS » vers 10 % de la durée, au moins 1 s et au plus durée − 1 s ; 5 s si la durée est inconnue. */
export function thumbAt(durationSecs: number): string {
  const d = Number.isFinite(durationSecs) && durationSecs > 0 ? durationSecs : 0;
  const sec = d > 0 ? Math.max(1, Math.min(Math.floor(d * 0.1), Math.floor(d) - 1)) : 5;
  return `${pad(Math.floor(sec / 3600))}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`;
}

const NBSP = " ";

/** Durée compacte : « 47m », « 1h05 » (pas de secondes : la tuile est étroite). */
export function compactDuration(secs: number): string {
  if (!(secs > 0)) return "";
  const m = Math.round(secs / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h${pad(m % 60)}` : `${Math.max(1, m)}m`;
}

/** Taille compacte : « 2,3 Go », « 845 Mo » (une décimale en Go, aucune en Mo). */
export function compactSize(mb: number): string {
  if (!(mb > 0)) return "";
  // Sous 10 Mo : une décimale (0,3 Mo ne doit pas s'afficher « 0 Mo »).
  return mb >= 1024 ? `${frNum(mb / 1024, 1)}${NBSP}Go` : `${frNum(mb, mb < 10 ? 1 : 0)}${NBSP}Mo`;
}

/** Méta d'une tuile : `info` = épisode, résolution, durée (valeurs absentes omises) ; `size` = taille, affichée à part. */
export function tileMeta(
  file: Pick<AppFile, "cleaned" | "streams" | "duration_secs" | "size_mb">,
  /** Le nom affiché commence déjà par l'épisode (file groupée par œuvre) : ne pas le répéter dans la méta. */
  omitEpisode = false,
): { info: string; size: string } {
  const ep = omitEpisode ? "" : (file.cleaned?.season_episode?.trim() ?? "");
  const res = resolutionCell(file);
  return {
    info: [ep, res === "—" ? "" : res, compactDuration(file.duration_secs)].filter(Boolean).join(" · "),
    size: compactSize(file.size_mb),
  };
}
