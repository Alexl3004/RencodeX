// queueNav.ts — décisions des raccourcis de la file d'attente (déplacer un fichier, aller au fichier à revoir, au
// fichier en cours). Pur : la liste est l'ordre VISUEL de la file (groupes repliés exclus) ; FileTable applique.

import type { AppFile } from "../stores/types";

/** Voisin de `path` dans l'ordre visuel (`dir` = -1 au-dessus, +1 en dessous), ou null en bout de liste. */
export function neighborPath(files: readonly Pick<AppFile, "path">[], path: string | null, dir: -1 | 1): string | null {
  if (!path) return null;
  const i = files.findIndex((f) => f.path === path);
  if (i < 0) return null;
  return files[i + dir]?.path ?? null;
}

/** Fichier « à revoir » : en erreur, ignoré (garde-fou), ou encodé avec une vérification en avertissement / échec. */
export function needsReview(f: Pick<AppFile, "status" | "result">): boolean {
  if (f.status === "error" || f.status === "skipped") return true;
  const v = f.result?.verify?.status;
  return f.status === "done" && (v === "warning" || v === "failed");
}

/**
 * Prochain fichier à revoir après `fromPath` (`dir` = +1) ou avant (`dir` = -1), en bouclant ; sans fichier de
 * départ, le premier (ou le dernier) à revoir. Null s'il n'y en a aucun. Le fichier de départ n'est rendu que s'il
 * est le seul à revoir.
 */
export function nextReviewPath(files: readonly Pick<AppFile, "path" | "status" | "result">[], fromPath: string | null, dir: -1 | 1): string | null {
  const n = files.length;
  if (n === 0) return null;
  const start = fromPath ? files.findIndex((f) => f.path === fromPath) : -1;
  for (let step = 1; step <= n; step++) {
    const i = start < 0
      ? (dir === 1 ? step - 1 : n - step)
      : (((start + dir * step) % n) + n) % n;
    if (needsReview(files[i])) return files[i].path;
  }
  return null;
}

/** Fichier en cours d'encodage (le premier, s'il y en a plusieurs), ou null. */
export function encodingPath(files: readonly Pick<AppFile, "path" | "status">[]): string | null {
  return files.find((f) => f.status === "encoding")?.path ?? null;
}
