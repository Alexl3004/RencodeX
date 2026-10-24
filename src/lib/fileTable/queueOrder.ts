// Règles de réordonnancement de la file — pures (l'application passe par encoder).
import type { AppFile } from "#lib/stores/types";

/**
 * Fichiers déplaçables. À l'arrêt : ready/queued. Pendant l'encodage, seuls les
 * « queued » existent côté Rust (PENDING_QUEUE) ; les autres ne peuvent pas être
 * déplacés dans la file backend.
 */
export function isMovable(file: AppFile, encoding: boolean): boolean {
  return encoding ? file.status === "queued" : file.status === "ready" || file.status === "queued";
}

export type MoveWhere = "first" | "last";

/**
 * Chemin « cible » à passer à reorderFiles/reorderQueue (déplacement à la position de
 * la cible) pour mettre `path` en premier/dernier parmi les fichiers déplaçables.
 * `null` = rien à faire (fichier non déplaçable, ou déjà à cette place).
 */
export function moveTarget(
  files: AppFile[],
  path: string,
  where: MoveWhere,
  encoding: boolean,
): string | null {
  const movable = files.filter((f) => isMovable(f, encoding));
  if (!movable.some((f) => f.path === path)) return null;
  const edge = where === "first" ? movable[0] : movable[movable.length - 1];
  return edge.path === path ? null : edge.path;
}
