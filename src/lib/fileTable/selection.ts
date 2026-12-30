// Logique de sélection du tableau (clic, Ctrl/Cmd, Shift+plage, flèches) — pure et testable.
import type { AppFile } from "#lib/stores/types";

/** Chemins des fichiers « ready » entre `anchorPath` et `targetPath` (inclus), dans l'ordre affiché. */
export function selectionRange(files: AppFile[], anchorPath: string, targetPath: string): string[] {
  const a = files.findIndex((f) => f.path === anchorPath);
  const b = files.findIndex((f) => f.path === targetPath);
  if (a === -1 || b === -1) return [];
  const [from, to] = a < b ? [a, b] : [b, a];
  return files
    .slice(from, to + 1)
    .filter((f) => f.status === "ready")
    .map((f) => f.path);
}

/**
 * Fichier qu'on peut cocher sans qu'il soit encodable : échec, annulé, ignoré ou terminé. Ils entrent dans
 * la sélection « état » (actions groupées du menu : Réessayer, Relancer, Ouvrir la destination) et jamais
 * dans « Encoder (N) ».
 */
export function isStateSelectable(file: Pick<AppFile, "status">): boolean {
  return file.status === "done" || file.status === "error" || file.status === "cancelled" || file.status === "skipped";
}

/** Chemins des fichiers sélectionnables « état » entre `anchorPath` et `targetPath` (inclus), dans l'ordre affiché. */
export function stateSelectionRange(files: AppFile[], anchorPath: string, targetPath: string): string[] {
  const a = files.findIndex((f) => f.path === anchorPath);
  const b = files.findIndex((f) => f.path === targetPath);
  if (a === -1 || b === -1) return [];
  const [from, to] = a < b ? [a, b] : [b, a];
  return files.slice(from, to + 1).filter(isStateSelectable).map((f) => f.path);
}

/** « Tout sélectionner » : les lignes données, réparties entre sélection d'encodage (prêts) et sélection « état ». */
export function selectAllOf(files: readonly AppFile[]): { encode: string[]; state: string[] } {
  return {
    encode: files.filter((f) => f.status === "ready").map((f) => f.path),
    state: files.filter(isStateSelectable).map((f) => f.path),
  };
}

/** Union sans doublon (ordre : existant puis ajouts). */
export function mergeSelection(current: Iterable<string>, add: string[]): string[] {
  return [...new Set([...current, ...add])];
}

/** Index suivant du curseur clavier, borné. `current < 0` = aucun focus : on part du bord. */
export function nextFocusIndex(current: number, length: number, dir: 1 | -1): number {
  if (length <= 0) return -1;
  if (current < 0) return dir === 1 ? 0 : length - 1;
  return Math.max(0, Math.min(length - 1, current + dir));
}

export type JumpKey = "Home" | "End" | "PageUp" | "PageDown";

/** Index visé par Début / Fin / Page précédente / Page suivante (borné ; `pageSize` = lignes visibles). */
export function jumpFocusIndex(current: number, length: number, key: JumpKey, pageSize: number): number {
  if (length <= 0) return -1;
  const page = Math.max(1, Math.floor(pageSize));
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  const from = current < 0 ? (key === "PageDown" ? -1 : length) : current;
  return Math.max(0, Math.min(length - 1, from + (key === "PageDown" ? page : -page)));
}

export interface RangeSelectPlan {
  /** Ancre effectivement utilisée (à mémoriser si elle n'existait pas encore). */
  anchorPath: string;
  /** Nouvelle sélection d'encodage (fusion avec l'existante). */
  encodeSelection: string[];
  /** Nouvelle sélection « état », ou null si la plage n'en contient aucun. */
  stateSelection: string[] | null;
}

/**
 * Maj+Début / Maj+Fin / Maj+Page : étend la sélection de l'ancre jusqu'à la ligne visée, comme Maj+Clic.
 * Sans ancre valide dans la liste affichée, on part du curseur clavier, puis de la ligne visée.
 */
export function planRangeSelect(
  files: AppFile[],
  anchorPath: string | null,
  focusedPath: string | null,
  targetPath: string,
  selectedForEncoding: Iterable<string>,
  selectedForState: Iterable<string> = [],
): RangeSelectPlan {
  const has = (p: string | null): p is string => !!p && files.some((f) => f.path === p);
  const anchor = has(anchorPath) ? anchorPath : has(focusedPath) ? focusedPath : targetPath;
  const states = stateSelectionRange(files, anchor, targetPath);
  return {
    anchorPath: anchor,
    encodeSelection: mergeSelection(selectedForEncoding, selectionRange(files, anchor, targetPath)),
    stateSelection: states.length > 0 ? mergeSelection(selectedForState, states) : null,
  };
}

/** Élément du DOM, réduit à ce dont la logique a besoin (testable sans DOM). */
export interface NavTarget { closest(selector: string): unknown }

// Contrôles qui gèrent eux-mêmes les flèches / Début / Fin / Page : le curseur de la table ne doit pas les voler.
// `[role="listbox"]` est traité à part (voir FILE_LIST) : la liste de fichiers EST un listbox, mais c'est elle
// qui possède ces touches via FileTable.
const OWN_KEYS_WIDGETS =
  'input, textarea, select, [role="combobox"], [contenteditable="true"], [contenteditable=""], [role="menu"], ' +
  '[role="radiogroup"], [role="slider"], [role="tablist"], [role="dialog"], dialog';
const ANY_LISTBOX = '[role="listbox"]';
/** Attribut posé sur le conteneur role="listbox" de la liste de fichiers (FileTable). */
export const FILE_LIST_ATTR = "data-file-list";
const FILE_LIST = `[${FILE_LIST_ATTR}]`;
// Contrôles activés par Espace : sur eux, Espace clique au lieu de cocher la ligne.
const SPACE_ACTIVATED = 'button, a[href], summary, [role="button"], [role="checkbox"], [role="switch"], [role="radio"], [role="menuitem"], [role="tab"]';
// Élément d'un fichier (ligne ou tuile de la grille). La tuile EST un <Button> : Espace doit pourtant y cocher le fichier,
// comme sur une ligne, au lieu de cliquer la tuile.
const FILE_ITEM = "[data-file-path]";

/**
 * Vrai si le clavier appartient à autre chose que la table : une fenêtre ou un menu est ouvert,
 * le focus est dans un champ ou un contrôle qui gère ces touches, ou (pour Espace) sur un bouton — sauf la tuile
 * d'un fichier dans la grille, qui est un bouton mais se coche à l'Espace comme une ligne.
 * Une ligne de la liste de fichiers (role="option" dans le listbox de FileTable) n'est PAS un tel contrôle :
 * sinon, dès qu'une ligne a le focus (après un clic), flèches, Début / Fin et Page seraient ignorées.
 */
export function tableKeyBlocked(target: NavTarget | null, key: string, overlayOpen: boolean): boolean {
  if (overlayOpen) return true;
  if (!target || typeof target.closest !== "function") return false;
  if (target.closest(OWN_KEYS_WIDGETS)) return true;
  // Un autre listbox (palette, menu déroulant…) garde ses touches ; celui de la liste de fichiers non.
  const listbox = target.closest(ANY_LISTBOX);
  if (listbox && listbox !== target.closest(FILE_LIST)) return true;
  if (key !== " ") return false;
  const control = target.closest(SPACE_ACTIVATED);
  if (!control) return false;
  // Tuile de la grille (role="group", pas listbox) ou ligne : c'est le fichier lui-même, Espace le coche.
  return !(control === target.closest(FILE_ITEM) && target.closest(FILE_LIST) !== null);
}

export interface RowClickInput {
  file: AppFile;
  /** Liste actuellement affichée (filtrée/triée). */
  files: AppFile[];
  shiftKey: boolean;
  /** Ctrl ou Cmd. */
  ctrlKey: boolean;
  anchorPath: string | null;
  /** Clic sur la case de la ligne : elle seule est cochée, le fichier déjà choisi ne la rejoint pas. */
  onBox?: boolean;
  encodeSelectionMode: boolean;
  extractSelectionMode: boolean;
  selectedForEncoding: ReadonlySet<string>;
  /** Fichiers non prêts déjà cochés (absent = aucun). */
  selectedForState?: ReadonlySet<string>;
}

/** Ce que le composant doit appliquer après un clic sur une ligne. */
export interface RowClickPlan {
  focusPath: string;
  /** Activer le mode sélection d'encodage avant d'appliquer le reste. */
  enableEncodeMode: boolean;
  /** Remplace la sélection d'encodage (plage Shift). */
  setEncodeSelection: string[] | null;
  toggleEncode: boolean;
  toggleExtract: boolean;
  /** Bascule la ligne dans la sélection « état » (fichier non prêt). */
  toggleState: boolean;
  /** Remplace la sélection « état » (plage Shift qui en traverse). */
  setStateSelection: string[] | null;
  /** Nouvelle ancre Shift (null = inchangée). */
  newAnchor: string | null;
  /** Ouvrir le panneau de détail (clic simple hors mode sélection). */
  openDetail: boolean;
}

export function isExtractEligible(file: AppFile): boolean {
  return file.status === "ready" && file.sub_langs.length > 0;
}

export function planRowClick(i: RowClickInput): RowClickPlan {
  const { file } = i;
  const inSelMode = i.encodeSelectionMode || i.extractSelectionMode;
  const encodeEligible = file.status === "ready";
  const stateEligible = isStateSelectable(file);
  const selectable = encodeEligible || stateEligible;
  const extractEligible = isExtractEligible(file);

  const plan: RowClickPlan = {
    focusPath: file.path,
    enableEncodeMode: false,
    setEncodeSelection: null,
    toggleEncode: false,
    toggleExtract: false,
    toggleState: false,
    setStateSelection: null,
    newAnchor: null,
    openDetail: false,
  };

  // Shift+Clic → plage entre l'ancre et la ligne cliquée (l'ancre ne bouge pas) : les fichiers prêts
  // rejoignent la sélection d'encodage, les autres (échec, annulé, terminé…) la sélection « état ».
  if (i.shiftKey && i.anchorPath && selectable) {
    plan.enableEncodeMode = !i.encodeSelectionMode;
    plan.setEncodeSelection = mergeSelection(
      i.selectedForEncoding,
      selectionRange(i.files, i.anchorPath, file.path),
    );
    const states = stateSelectionRange(i.files, i.anchorPath, file.path);
    if (states.length > 0) plan.setStateSelection = mergeSelection(i.selectedForState ?? [], states);
    return plan;
  }

  // Ctrl/Cmd+Clic → active le mode sélection et bascule la ligne
  if (i.ctrlKey && selectable) {
    plan.enableEncodeMode = !i.encodeSelectionMode;
    plan.toggleEncode = encodeEligible;
    plan.toggleState = stateEligible;
    plan.toggleExtract = i.extractSelectionMode && extractEligible;
    plan.newAnchor = file.path;
    // Clic puis Ctrl+clic : le premier fichier reste choisi, comme dans l'Explorateur.
    const first = inSelMode || i.onBox ? undefined : i.files.find((f) => f.path === i.anchorPath && f.path !== file.path);
    if (first?.status === "ready") plan.setEncodeSelection = [first.path];
    else if (first && isStateSelectable(first)) plan.setStateSelection = [first.path];
    return plan;
  }

  plan.newAnchor = file.path;

  if (inSelMode && selectable) {
    plan.toggleEncode = encodeEligible;
    plan.toggleState = stateEligible;
    plan.toggleExtract = i.extractSelectionMode && extractEligible;
  }

  if (!inSelMode && !i.shiftKey && !i.ctrlKey) plan.openDetail = true;

  return plan;
}