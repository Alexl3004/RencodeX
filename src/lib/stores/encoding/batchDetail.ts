// ─────────────────────────────────────────────────────────────────────────────
// batchDetail.ts — détail du lot au clic sur l'avancement de la barre d'état (audit UI C-6, calqué sur 7-Zip).
// Logique pure : fichiers en cours, en attente et en erreur, avec la cause des erreurs. Les terminés ne sont que comptés.
// ─────────────────────────────────────────────────────────────────────────────
import type { AppFile } from "../types";

export type BatchRowState = "encoding" | "queued" | "error";

export interface BatchDetailRow {
  path: string;
  name: string;
  state: BatchRowState;
  /** Cause courte d'une erreur (null si non détaillée ; toujours null pour les autres états). */
  reason: string | null;
}

export interface BatchDetail {
  running: number;
  queued: number;
  errors: number;
  done: number;
  /** En cours, puis en attente (ordre de la liste), puis en erreur ; tronqué à `limit`. */
  rows: BatchDetailRow[];
  /** Lignes non affichées à cause de la limite. */
  hidden: number;
}

type Src = Pick<AppFile, "path" | "status" | "error_msg">;

export function batchDetail<F extends Src>(
  files: readonly F[],
  nameOf: (f: F) => string,
  reasonOf: (f: F) => string | null,
  limit = 50,
): BatchDetail {
  const rows: BatchDetailRow[] = [];
  const order: BatchRowState[] = ["encoding", "queued", "error"];
  let done = 0;
  for (const f of files) if (f.status === "done") done++;
  for (const state of order) {
    for (const f of files) {
      if (f.status !== state) continue;
      rows.push({ path: f.path, name: nameOf(f), state, reason: state === "error" ? reasonOf(f) : null });
    }
  }
  const count = (s: BatchRowState) => rows.filter((r) => r.state === s).length;
  return {
    running: count("encoding"),
    queued: count("queued"),
    errors: count("error"),
    done,
    rows: rows.slice(0, limit),
    hidden: Math.max(0, rows.length - limit),
  };
}

/** Résumé d'une ligne d'en-tête : « 1 en cours · 3 en attente · 2 terminés · 1 erreur » (les zéros sont omis). */
export function batchDetailHeading(d: Pick<BatchDetail, "running" | "queued" | "done" | "errors">): string {
  const plural = (n: number, one: string, many = one + "s") => `${n} ${n > 1 ? many : one}`;
  return [
    d.running > 0 && `${d.running} en cours`,
    d.queued > 0 && `${d.queued} en attente`,
    d.done > 0 && plural(d.done, "terminé"),
    d.errors > 0 && plural(d.errors, "erreur"),
  ].filter(Boolean).join(" · ");
}
