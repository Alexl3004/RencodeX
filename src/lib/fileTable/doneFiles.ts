// doneFiles.ts — pure helpers for the "Vider les terminés" action (no store, no Tauri).

import type { AppFile } from "../stores/types";

type DoneCandidate = Pick<AppFile, "path" | "status">;

/** Paths of the files whose encoding is finished (status "done"), in list order. */
export function donePaths(files: readonly DoneCandidate[]): string[] {
  return files.filter((f) => f.status === "done").map((f) => f.path);
}

/** Log line written when finished files are removed from the list. */
export function clearDoneMessage(n: number): string {
  return `${n} fichier${n > 1 ? "s" : ""} terminé${n > 1 ? "s" : ""} retiré${n > 1 ? "s" : ""} de la liste`;
}
