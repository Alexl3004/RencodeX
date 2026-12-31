// resultVerdict.ts — seul endroit qui décide si une vidéo encodée compte comme réussie. File, barre du bas, synthèse,
// journal, moyennes et statistiques passent par là (même règle côté Rust : `FileResult::usable`).
// Une sortie coupée ou incomplète est écrite sans erreur par FFmpeg : elle n'est ni un échec, ni un succès, ni un gain.
import type { FileResult } from "../types";

type Judged = Partial<Pick<FileResult, "status" | "verify">>;

/** Vidéo écrite, mais dont le contrôle a échoué (coupée, piste manquante…) : à vérifier avant de s'y fier. */
export function isSuspect(r: Judged | null | undefined): boolean {
  return !!r && (r.status === undefined || r.status === "ok") && r.verify?.status === "failed";
}

/** Vidéo encodée sur laquelle on peut compter : réussites, espace gagné, moyennes. */
export function isUsable(r: Judged | null | undefined): boolean {
  return !!r && (r.status === undefined || r.status === "ok") && !isSuspect(r);
}

/** Sortie bien plus courte que la durée annoncée : le plus souvent, un téléchargement incomplet. */
export function isTruncated(r: Judged | null | undefined): boolean {
  return isSuspect(r) && !!r?.verify?.checks.some((c) => c.id === "duration" && c.status === "failed");
}

export const TRUNCATED_HINT = "La source est peut-être incomplète";

/** Réencoder n'allégeait pas la vidéo : l'originale est gardée, sans perte. Ni un échec, ni un gain (ALE-147). */
export const isOptimized = (r: Pick<FileResult, "status" | "verify" | "size_guard"> | null | undefined): boolean =>
  !!r && r.status === "ok" && !!r.size_guard?.video_kept && !isSuspect(r);
