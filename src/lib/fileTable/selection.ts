// Logique de sélection du tableau (clic, Ctrl/Cmd, Shift+plage, flèches) — pure et testable.
import type { AppFile } from "$lib/stores/types";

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

export interface RowClickInput {
  file: AppFile;
  /** Liste actuellement affichée (filtrée/triée). */
  files: AppFile[];
  shiftKey: boolean;
  /** Ctrl ou Cmd. */
  ctrlKey: boolean;
  anchorPath: string | null;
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
