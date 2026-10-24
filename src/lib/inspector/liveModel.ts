// liveModel.ts — l'inspecteur pour un fichier EN COURS d'encodage (logique pure, testée).
//
// Données réellement disponibles (ProgressEvent émis par Rust) : pourcentage du fichier, vitesse (×),
// temps restant du fichier / du lot, position dans le lot. ⚠️ Pas de FPS, de temps écoulé ni de taille
// courante dans l'événement : on n'affiche que ce qui existe.

import type { AppFile, ProgressEvent } from "#lib/stores/types";
import { isSpeedKnown } from "#lib/stores/encoding/progressView";

export interface LiveProgress {
  /** 0–100, borné. */
  percent: number;
  speedKnown: boolean;
  speed: number;
  /** Secondes restantes (fichier / lot) ; `null` si la vitesse est inconnue ou si rien ne reste. */
  remainingFile: number | null;
  remainingTotal: number | null;
  /** « 2 / 5 » ; `null` quand le lot ne compte qu'un fichier. */
  position: string | null;
}

/** Même rapprochement que `findByProgressName` : nom de fichier ou fin du chemin. */
function isSameFile(file: Pick<AppFile, "filename" | "path">, name: string): boolean {
  return file.filename === name || file.path.endsWith(name);
}

/** Progression du fichier s'il est en cours d'encodage ET que l'événement le concerne, sinon `null`. */
export function liveProgress(
  file: Pick<AppFile, "status" | "filename" | "path"> | null,
  p: ProgressEvent | null,
): LiveProgress | null {
  if (!file || file.status !== "encoding" || !p || !isSameFile(file, p.file_name)) return null;
  const known = isSpeedKnown(p);
  const clamp = (n: number) => Math.min(100, Math.max(0, Number.isFinite(n) ? n : 0));
  return {
    percent: clamp(p.percent),
    speedKnown: known,
    speed: p.speed,
    remainingFile: known && p.remaining_file > 0 ? p.remaining_file : null,
    remainingTotal: known && p.file_total > 1 && p.remaining_total > 0 ? p.remaining_total : null,
    position: p.file_total > 1 ? `${p.file_index + 1} / ${p.file_total}` : null,
  };
}

/** Commande figée affichable : seulement pour un fichier en cours d'encodage et une commande connue. */
export function liveCommand(file: Pick<AppFile, "status"> | null, command: string | null): string | null {
  return file?.status === "encoding" && command ? command : null;
}

/**
 * Texte du bandeau « verrouillé » (Pistes, Chapitre, Configuration) : seulement en file d'attente ou en cours.
 * `null` pour les autres statuts (prêt, terminé, erreur… : chaque onglet a déjà son propre message).
 */
export function lockedNote(status: AppFile["status"] | undefined): string | null {
  if (status === "encoding") return "Verrouillé pendant l'encodage : modifiable une fois terminé ou annulé.";
  if (status === "queued") return "Verrouillé : fichier en file d'attente. Retirez-le de la file pour le modifier.";
  return null;
}
