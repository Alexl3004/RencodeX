// Raison courte d'un échec, pour la liste d'erreurs de la barre d'état — logique pure.
//
// `error_msg` est la sortie stderr brute de FFmpeg (dernières lignes) : la cause se trouve presque toujours sur la
// DERNIÈRE ligne non vide (« Error while decoding stream… »). Cause connue de errorExplain → son message. Sinon on garde cette ligne, sans
// séquences d'échappement ni espaces superflus, tronquée avec « … ». Absent ou vide → `null` (l'appelant affiche
// son repli : l'erreur d'analyse n'a pas de sortie FFmpeg).

import { explainError, summarizeFfmpegError } from "./errorExplain";

/** Longueur maximale affichée (la ligne complète reste dans le journal et dans les infos du fichier). */
export const ERROR_REASON_MAX = 90;

// Séquences ANSI (couleurs, curseur) : `\x1b[…m`.
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

export function shortErrorReason(raw: string | null | undefined, max = ERROR_REASON_MAX): string | null {
  if (!raw) return null;
  const lines = raw.replace(ANSI, "").split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const last = lines[lines.length - 1];
  if (!last) return null;
  // Cause connue, où qu'elle soit dans le journal : son explication plutôt que la dernière ligne.
  const known = explainError(summarizeFfmpegError(lines.join("\n")));
  if (known.hint) return known.message;
  return last.length > max ? `${last.slice(0, Math.max(1, max - 1)).trimEnd()}…` : last;
}
