// listItems.ts — liste « aplatie » de la table de fichiers : en-têtes de groupe + fichiers, dans l'ordre VISUEL.
// Pure (sans UI ni store). Les en-têtes comptent dans la virtualisation (une ligne de plus, hauteur propre) mais ne
// sont jamais sélectionnables ; les fichiers d'un groupe replié n'ont pas d'item (donc ni plage Shift, ni clavier).
import type { AppFile } from "#lib/stores/types";
import type { FileGroup } from "./sortFilter";

export type GroupItem = { type: "group"; key: string; group: FileGroup; collapsed: boolean;
  /** Repli / dépli en cours : des lignes sont encore sous l'en-tête. */
  folding?: boolean;
};
export type FileItem = {
  type: "file"; key: string; file: AppFile; groupKey: string;
  /** Place dans le panneau du groupe (coins arrondis) : première ligne d'un groupe sans en-tête, dernière ligne. */
  first?: boolean;
  last?: boolean;
  /** Fichier seul dans son panneau (film), à la hauteur d'un en-tête. */
  solo?: boolean;
  /** Repli / dépli en cours : rang parmi les `n` lignes animées du groupe. */
  fold?: FoldPlace;
};
export type FoldPlace = { i: number; n: number };
/** Lignes animées d'un groupe qu'on replie ou déplie : les seules montées pendant le mouvement. */
export type FoldRows = ReadonlyMap<string, { from: number; count: number }>;
export type ListItem = GroupItem | FileItem;

export const groupItemKey = (groupKey: string) => `g:${groupKey}`;
export const fileItemKey = (path: string) => `f:${path}`;

/**
 * Aplati les groupes. `grouped = false` (groupement « Aucun ») : uniquement des fichiers, sans en-tête
 * (le repli est alors ignoré).
 */
export function flattenGroups(groups: readonly FileGroup[], collapsed: ReadonlySet<string>, grouped: boolean): ListItem[] {
  const out: ListItem[] = [];
  for (const g of groups) {
    const isCollapsed = grouped && collapsed.has(g.key);
    if (grouped) out.push({ type: "group", key: groupItemKey(g.key), group: g, collapsed: isCollapsed });
    if (isCollapsed) continue;
    for (const file of g.files) out.push({ type: "file", key: fileItemKey(file.path), file, groupKey: g.key });
  }
  return out;
}

/** Présentation d'un groupe dans la liste : en-tête + lignes, lignes sans en-tête, ou un panneau par fichier. */
export type GroupLook = "panel" | "headless" | "solo";

/**
 * Comme `flattenGroups`, avec la place de chaque fichier dans son panneau. Un groupe « headless » ou « solo » n'a pas
 * d'en-tête, donc rien pour le déplier : son repli est ignoré. `fold` : groupes en cours de repli / dépli, réduits à
 * leurs lignes animées, quel que soit leur état final.
 */
export function panelItems(groups: readonly FileGroup[], collapsed: ReadonlySet<string>, look: (g: FileGroup) => GroupLook, fold?: FoldRows): ListItem[] {
  const out: ListItem[] = [];
  for (const g of groups) {
    const l = look(g);
    const span = l === "panel" ? fold?.get(g.key) : undefined;
    if (l === "panel") {
      const isCollapsed = collapsed.has(g.key);
      out.push({ type: "group", key: groupItemKey(g.key), group: g, collapsed: isCollapsed, ...(span && span.count > 0 && { folding: true }) });
      if (isCollapsed && !span) continue;
    }
    const files = span ? g.files.slice(span.from, span.from + span.count) : g.files;
    files.forEach((file, i) => out.push({
      type: "file", key: fileItemKey(file.path), file, groupKey: g.key,
      first: l === "headless" && i === 0, last: l !== "solo" && i === files.length - 1, solo: l === "solo",
      ...(span && { fold: { i, n: files.length } }),
    }));
  }
  return out;
}

/** Hauteur visible d'une ligne animée : le bloc glisse sous l'en-tête, les premières lignes disparaissent d'abord. `open` : 0 à 1. */
export function foldedHeight({ i, n }: FoldPlace, open: number, rowH: number): number {
  return Math.min(rowH, Math.max(0, (i + 1 - (1 - open) * n) * rowH));
}

/** « Tout replier / déplier », liste en haut : lignes visibles de chaque groupe ouvert quand tout est déplié. */
export function foldAllRows(
  groups: readonly FileGroup[], look: (g: FileGroup) => GroupLook, collapsed: ReadonlySet<string>, viewH: number, rowH: number, groupH: number,
): Map<string, { from: number; count: number }> {
  const out = new Map<string, { from: number; count: number }>();
  let y = 0;
  for (const g of groups) {
    if (y >= viewH) break;
    const l = look(g);
    if (l === "panel") y += groupH;
    if (l === "panel" && collapsed.has(g.key)) continue;
    if (l === "panel") out.set(g.key, { from: 0, count: Math.min(g.files.length, Math.max(0, Math.ceil((viewH - y) / rowH)) + 1) });
    y += g.files.length * (l === "solo" ? groupH : rowH);
  }
  return out;
}

/** Fichiers visibles, dans l'ordre affiché (base de la plage Shift et de la navigation clavier). */
export function visualFiles(items: readonly ListItem[]): AppFile[] {
  const out: AppFile[] = [];
  for (const it of items) if (it.type === "file") out.push(it.file);
  return out;
}

/** Fichiers cachés par un groupe replié. */
export function collapsedFilePaths(groups: readonly FileGroup[], collapsed: ReadonlySet<string>, grouped: boolean): Set<string> {
  const out = new Set<string>();
  if (!grouped) return out;
  for (const g of groups) if (collapsed.has(g.key)) for (const f of g.files) out.add(f.path);
  return out;
}

/** Nombre de chemins sélectionnés (dans l'une ou l'autre sélection) qui sont cachés par un groupe replié. */
export function countHiddenSelected(hidden: ReadonlySet<string>, ...selections: Iterable<string>[]): number {
  if (hidden.size === 0) return 0;
  const seen = new Set<string>();
  for (const sel of selections) for (const p of sel) if (hidden.has(p)) seen.add(p);
  return seen.size;
}

/** Pour chaque item, l'index de l'en-tête de son groupe (celui qui le précède le plus près), -1 sans en-tête. */
export function precedingGroupIndexes(items: readonly ListItem[]): number[] {
  let current = -1;
  return items.map((it, i) => {
    if (it.type === "group") current = i;
    return current;
  });
}

/** Index de l'item du fichier `path` (-1 s'il est caché ou absent). */
export function itemIndexOfFile(items: readonly ListItem[], path: string): number {
  return items.findIndex((it) => it.type === "file" && it.file.path === path);
}

/** Libellé « N fichier(s) · taille » du côté droit d'un en-tête (la taille est formatée par l'appelant). */
export function groupCountLabel(n: number): string {
  return `${n} fichier${n > 1 ? "s" : ""}`;
}
