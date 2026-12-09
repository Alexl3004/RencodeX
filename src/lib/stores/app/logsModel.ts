// logsModel.ts — bouton « Logs » de la barre de titre : compteur du badge et libellé d'accessibilité.
// Pur (aucune dépendance Svelte) → testable seul. Le badge compte les erreurs ET les avertissements.

import { plural } from "#lib/utils";

export interface LogLike { level: string }

/** Nombre d'entrées de niveau `error` ou `warn`. */
export function alertCount(logs: readonly LogLike[]): number {
  let n = 0;
  for (const e of logs) if (e.level === "error" || e.level === "warn") n++;
  return n;
}

export interface LogsButtonView {
  /** Pastille visible seulement si le compteur est > 0. */
  showBadge: boolean;
  count: number;
  ariaLabel: string;
}

export function logsButtonView(logs: readonly LogLike[]): LogsButtonView {
  const count = alertCount(logs);
  return { showBadge: count > 0, count, ariaLabel: count > 0 ? `Logs, ${plural(count, "alerte")}` : "Logs" };
}
