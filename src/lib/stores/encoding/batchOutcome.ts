// batchOutcome.ts — textes et niveaux du journal / des toasts d'un encodage : ligne d'un
// fichier terminé, bilan d'un lot. Fonctions pures (aucun store, aucune horloge).

import type { EncodeSummary } from "../types";
import { formatDuration, formatMb } from "../naming";
import { sizeGuardSkipReason } from "./sizeGuard";
import { formatFailureLog } from "./errorExplain";

export type Level = "info" | "warn" | "error" | "success";

/** Gain en % (1 décimale) entre taille d'origine et finale ; null si l'origine est nulle. */
export function gainPercent(originalMb: number, encodedMb: number): string | null {
  return originalMb > 0 ? (((originalMb - encodedMb) / originalMb) * 100).toFixed(1) : null;
}

/** Événement `encode-file-done` (champs utilisés). */
export interface FileDonePayload {
  job_id: string;
  status: "ok" | "skipped" | "cancelled" | "error" | string;
  name: string;
  error_msg?: string;
  size_guard?: { discarded?: boolean } & Record<string, any>;
  original_mb: number;
  encoded_mb: number;
  duration_secs: number;
  source_action?: any;
  [k: string]: any;
}

/** Ligne de journal d'un fichier terminé (réussi, ignoré ou en échec). */
export function fileDoneLog(
  p: FileDonePayload,
  isCopy: boolean,
): { msg: string; level: Level; detail?: string } {
  if (p.status === "ok") {
    const gain = gainPercent(p.original_mb, p.encoded_mb);
    const dur = formatDuration(p.duration_secs);
    // Copie vidéo : on le dit, et on n'affiche le gain que s'il est réel
    // (pistes audio/sous-titres retirées…) plutôt qu'un « gain 0.0% » trompeur.
    const gainTxt = isCopy
      ? " — copie vidéo, pas de réencodage" +
        (gain && Math.abs(Number(gain)) >= 0.05 ? `, gain ${gain}%` : "")
      : gain ? ` — gain ${gain}%` : "";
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
  // Une ligne de résumé ; le stderr complet reste consultable en le dépliant.
  const failure = formatFailureLog(p.name, p.error_msg);
  return { msg: failure.msg, level: "error", detail: failure.detail };
}

export interface BatchOutcome {
  ok: number;
  errors: number;
  cancelled: number;
  skipped: number;
  gain: string | null;
  savedMb: number;
  dur: string;
  logMsg: string;
  logLevel: Level;
  toast: { kind: "error" | "warn" | "success"; msg: string };
}

const plural = (n: number, s = "s") => (n > 1 ? s : "");

/** Bilan d'un lot terminé : compteurs, ligne de journal et toast. */
export function summarizeBatch(summary: EncodeSummary, jobCount: number): BatchOutcome {
  const count = (st: string) => summary.files.filter((f) => f.status === st).length;
  const ok = count("ok");
  const errors = count("error");
  const cancelled = count("cancelled");
  const skipped = count("skipped");
  const gain = gainPercent(summary.total_original_mb, summary.total_encoded_mb);
  const savedMb = summary.total_original_mb - summary.total_encoded_mb;
  const dur = formatDuration(summary.total_secs);

  const logMsg =
    `── Encodage terminé — ${ok}/${jobCount} réussi${plural(ok)}` +
    (errors    > 0 ? `, ${errors} erreur${plural(errors)}`          : "") +
    (cancelled > 0 ? `, ${cancelled} annulé${plural(cancelled)}`    : "") +
    (skipped   > 0 ? `, ${skipped} ignoré${plural(skipped)}`        : "") +
    (gain ? ` — gain global ${gain}%` : "") +
    (dur  ? ` — durée ${dur}` : "") +
    ` ──`;
  const logLevel: Level =
    errors > 0 && ok === 0 ? "error" : ok === 0 && skipped > 0 ? "warn" : "success";

  let toast: BatchOutcome["toast"];
  if (errors > 0 && ok === 0)
    toast = { kind: "error", msg: `Batch échoué — ${errors}/${jobCount} erreurs` };
  else if (errors > 0 || cancelled > 0 || skipped > 0)
    toast = {
      kind: "warn",
      msg:
        `${ok}/${jobCount} réussis` +
        (gain ? ` · −${gain}%` : "") +
        (errors > 0 ? ` · ${errors} erreur${plural(errors)}` : "") +
        (skipped > 0 ? ` · ${skipped} ignoré${plural(skipped)}` : ""),
    };
  else
    toast = {
      kind: "success",
      msg:
        `${ok} fichier${plural(ok)} encodé${plural(ok)}` +
        (gain ? ` · −${gain}% (${formatMb(savedMb)})` : "") +
        (dur ? ` · ${dur}` : ""),
    };

  return { ok, errors, cancelled, skipped, gain, savedMb, dur, logMsg, logLevel, toast };
}
