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
  const extractEligible = isExtractEligible(file);

  const plan: RowClickPlan = {
    focusPath: file.path,
    enableEncodeMode: false,
    setEncodeSelection: null,
    toggleEncode: false,
    toggleExtract: false,
    newAnchor: null,
    openDetail: false,
  };

  // Shift+Clic → plage entre l'ancre et la ligne cliquée (l'ancre ne bouge pas)
  if (i.shiftKey && i.anchorPath && encodeEligible) {
    plan.enableEncodeMode = !i.encodeSelectionMode;
    plan.setEncodeSelection = mergeSelection(
      i.selectedForEncoding,
      selectionRange(i.files, i.anchorPath, file.path),
    );
    return plan;
  }

  // Ctrl/Cmd+Clic → active le mode sélection et bascule la ligne
  if (i.ctrlKey && encodeEligible) {
    plan.enableEncodeMode = !i.encodeSelectionMode;
    plan.toggleEncode = true;
    plan.toggleExtract = i.extractSelectionMode && extractEligible;
    plan.newAnchor = file.path;
    return plan;
  }

  plan.newAnchor = file.path;

  if (inSelMode && encodeEligible) {
    plan.toggleEncode = true;
    plan.toggleExtract = i.extractSelectionMode && extractEligible;
  }

  if (!inSelMode && !i.shiftKey && !i.ctrlKey) plan.openDetail = true;

  return plan;
}
