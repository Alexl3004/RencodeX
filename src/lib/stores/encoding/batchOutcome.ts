// batchOutcome.ts — textes et niveaux du journal d'un encodage : ligne d'un
// fichier terminé, bilan d'un lot. Fonctions pures (aucun store, aucune horloge).

import type { EncodeSummary, FileResult } from "../types";
import { formatDuration, formatMb } from "../naming";
import { sizeGuardSkipReason } from "./sizeGuard";
import { formatFailureLog } from "./errorExplain";
import { isSuspect, isTruncated, isUsable, TRUNCATED_HINT } from "./resultVerdict";

export type Level = "info" | "warn" | "error" | "success";

/** Gain en % (1 décimale) entre taille d'origine et finale ; null si l'origine est nulle. */
export function gainPercent(originalMb: number, encodedMb: number): string | null {
  return originalMb > 0 ? (((originalMb - encodedMb) / originalMb) * 100).toFixed(1) : null;
}

/** « 58.9 » → « 58,9 % » : écriture française pour le journal. */
const frPercent = (gain: string) => `${gain.replace(".", ",")} %`;

/** Événement `encode-file-done` (champs utilisés). */
export interface FileDonePayload {
  job_id: string;
  status: FileResult["status"];
  verify?: FileResult["verify"];
  name: string;
  error_msg?: string;
  size_guard?: { discarded?: boolean } & Record<string, any>;
  original_mb: number;
  encoded_mb: number;
  duration_secs: number;
  source_action?: any;
  /** Rangement en bibliothèque (`LibrarySortResult`) ; absent = tri désactivé. `output_path` est alors le chemin FINAL. */
  library_sort?: import("../types").LibrarySortResult;
  [k: string]: any;
}

/** Ligne de journal d'un fichier terminé (réussi, ignoré ou en échec). */
export function fileDoneLog(
  p: FileDonePayload,
  isCopy: boolean,
): { msg: string; level: Level; detail?: string } {
  if (p.status === "ok" && isSuspect(p)) {
    const why = isTruncated(p) ? `vidéo plus courte que prévu. ${TRUNCATED_HINT}` : "la vérification a échoué";
    return { msg: `⚠ ${p.name} — à vérifier : ${why} (${formatMb(p.encoded_mb)})`, level: "warn" };
  }
  if (p.status === "ok") {
    const gain = gainPercent(p.original_mb, p.encoded_mb);
    const dur = formatDuration(p.duration_secs);
    // Copie vidéo : on le dit, et on n'affiche le gain que s'il est réel
    // (pistes audio/sous-titres retirées…) plutôt qu'un « gain 0.0% » trompeur.
    const kept = p.size_guard?.video_kept;
    const gainTxt = isCopy || kept
      ? (kept ? " — déjà bien compressée, vidéo d'origine gardée" : " — copie vidéo, pas de réencodage") +
        (gain && Math.abs(Number(gain)) >= 0.05 ? `, gain ${frPercent(gain)}` : "")
      : gain ? ` — gain ${frPercent(gain)}` : "";
    return {
      msg: `✓ ${p.name}` + gainTxt + ` (${formatMb(p.encoded_mb)}` + (dur ? `, ${dur}` : "") + `)`,
      level: "success",
    };
  }
  if (p.status === "skipped") {
    return {
      msg: p.size_guard?.discarded
        ? `↩ ${p.name} — ${sizeGuardSkipReason(p.size_guard as any)}`
        : `⏭ ${p.name} — ignoré`,
      level: "warn",
    };
  }
  // Annulé pendant son encodage (ex. depuis le bot Discord) : ce n'est pas un échec.
  if (p.status === "cancelled") {
    return { msg: `⏹ ${p.name} — annulé`, level: "warn" };
  }
  // Une ligne de résumé ; le stderr complet reste consultable en le dépliant.
  const failure = formatFailureLog(p.name, p.error_msg);
  return { msg: failure.msg, level: "error", detail: failure.detail };
}

export interface BatchOutcome {
  ok: number;
  /** Écrits mais à vérifier (voir `resultVerdict.ts`) : pas des réussites. */
  suspect: number;
  errors: number;
  cancelled: number;
  skipped: number;
  gain: string | null;
  savedMb: number;
  dur: string;
  logMsg: string;
  logLevel: Level;
}

const plural = (n: number, s = "s") => (n > 1 ? s : "");

/** Bilan d'un lot terminé : compteurs et ligne de journal. */
export function summarizeBatch(summary: EncodeSummary, jobCount: number): BatchOutcome {
  const count = (st: string) => summary.files.filter((f) => f.status === st).length;
  const ok = summary.files.filter(isUsable).length;
  const suspect = summary.files.filter(isSuspect).length;
  const errors = count("error");
  const cancelled = count("cancelled");
  const skipped = count("skipped");
  const gain = gainPercent(summary.total_original_mb, summary.total_encoded_mb);
  const savedMb = summary.total_original_mb - summary.total_encoded_mb;
  const dur = formatDuration(summary.total_secs);

  const logMsg =
    `── ${cancelled > 0 ? "Encodage annulé" : "Encodage terminé"} — ${ok}/${jobCount} réussi${plural(ok)}` +
    (suspect   > 0 ? `, ${suspect} à vérifier`                       : "") +
    (errors    > 0 ? `, ${errors} erreur${plural(errors)}`          : "") +
    (cancelled > 0 ? `, ${cancelled} annulé${plural(cancelled)}`    : "") +
    (skipped   > 0 ? `, ${skipped} ignoré${plural(skipped)}`        : "") +
    (gain ? ` — gain global ${frPercent(gain)}` : "") +
    (dur  ? ` — durée ${dur}` : "") +
    ` ──`;
  const logLevel: Level =
    errors > 0 && ok === 0 ? "error" : suspect > 0 || (ok === 0 && skipped > 0) ? "warn" : cancelled > 0 ? "info" : "success";

  return { ok, suspect, errors, cancelled, skipped, gain, savedMb, dur, logMsg, logLevel };
}
