// retryLabel.ts — libellés de « Réessayer » : distingue les vrais échecs d'encodage des fichiers ignorés parce que leur
// sortie existait déjà (ou supprimée par le garde-fou de taille). Les deux restent relançables (isRetryable), mais un
// fichier ignoré n'est pas un échec : le dire autrement évite « 4 échecs » pour 4 sorties déjà présentes.
// Logique pure (aucune règle métier ici : le tri suit les mêmes champs que isRetryable).

import type { AppFile } from "#lib/stores/types";

export interface RetryCounts {
  /** Encodages en échec (erreur FFmpeg). */
  errors: number;
  /** Fichiers ignorés avec une raison (sortie déjà existante, garde-fou de taille). */
  skipped: number;
}

export function retryCounts(files: readonly Pick<AppFile, "status" | "error_msg" | "skip_reason">[]): RetryCounts {
  let errors = 0;
  let skipped = 0;
  for (const f of files) {
    if (f.status === "error" && f.error_msg !== undefined) errors++;
    else if (f.status === "skipped" && f.skip_reason !== undefined) skipped++;
  }
  return { errors, skipped };
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** « 1 échec », « 4 ignorés », « 1 échec et 4 ignorés » ; chaîne vide s'il n'y a rien à relancer. */
export function retryNoun(c: RetryCounts): string {
  const parts = [
    c.errors > 0 ? plural(c.errors, "échec", "échecs") : "",
    c.skipped > 0 ? plural(c.skipped, "ignoré", "ignorés") : "",
  ].filter(Boolean);
  return parts.join(" et ");
}

/** Infobulle : ce que « Réessayer » va faire, y compris pour les fichiers ignorés. */
export function retryTitle(c: RetryCounts): string {
  const lines = [`Relancer ${retryNoun(c)}`];
  if (c.skipped > 0) lines.push("Un fichier ignoré parce que sa sortie existe déjà le sera de nouveau tant que cette sortie n'est pas supprimée.");
  return lines.join("\n");
}
