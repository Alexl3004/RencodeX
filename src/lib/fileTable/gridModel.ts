// gridModel.ts — vue GRILLE de la file d'attente (direction Studio), logique pure.
//  - Blocs : les items aplatis (listItems.ts) regroupés en « en-tête + tuiles », dans l'ordre visuel ; un groupe replié
//    garde son en-tête, sans tuiles. Sans groupement, un seul bloc sans en-tête.
//  - Navigation clavier : ← / → fichier précédent / suivant, ↑ / ↓ une rangée (`cols` tuiles), bornée.
//  - Horodatage de la vignette : vers 10 % de la durée (évite génériques et écrans noirs).
//  - Ligne de méta d'une tuile : « S02E04 · 1080p · 47m 06s ».

import type { AppFile } from "#lib/stores/types";
import type { GroupItem, ListItem } from "./listItems";
import { resolutionCell, shortDuration } from "./rowModel";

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

export type GridKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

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

/** Méta d'une tuile : épisode (s'il est connu), résolution, durée — les valeurs absentes sont omises. */
export function tileMeta(file: Pick<AppFile, "cleaned" | "streams" | "duration_secs">): string {
  const ep = file.cleaned?.season_episode?.trim() ?? "";
  const res = resolutionCell(file);
  return [ep, res === "—" ? "" : res, file.duration_secs > 0 ? shortDuration(file.duration_secs) : ""]
    .filter(Boolean)
    .join(" · ");
}
