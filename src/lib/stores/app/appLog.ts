// appLog.ts — écrit une ligne dans le journal de l'application depuis un module qui n'a pas accès
// au store d'encodage (stores annexes, composants). Les retours à l'utilisateur ne passent plus par
// des bulles : tout va dans le journal (onglet « Journal »).
// Le puits est branché au démarrage par encoder.svelte.ts (comme `filesStore.setLogger`) : ce module
// reste ainsi sans dépendance vers les stores d'encodage (pas de cycle d'imports) et testable seul.
import { explainError, formatExplained } from "../encoding/errorExplain";

export type AppLogLevel = "info" | "warn" | "error" | "success";
export type AppLogSink = (msg: string, level: AppLogLevel, detail?: string) => void;

let sink: AppLogSink | null = null;

/** Branche (ou débranche, avec `null`) le journal de l'application. */
export function setAppLogSink(next: AppLogSink | null): void {
  sink = next;
}

/** Ajoute une ligne au journal. Sans puits branché (tests, démarrage), seuls warn/error vont à la console. */
export function appLog(msg: string, level: AppLogLevel = "info", detail?: string): void {
  if (sink) {
    sink(msg, level, detail);
    return;
  }
  if (level === "error") console.error(`[appLog] ${msg}`, detail ?? "");
  else if (level === "warn") console.warn(`[appLog] ${msg}`, detail ?? "");
}

/**
 * Journalise une erreur brute : « titre : cause → action », le texte d'origine en détail.
 * Renvoie le texte d'origine.
 */
export function appLogFail(err: unknown, title: string): string {
  const x = explainError(err);
  appLog(`${title} : ${formatExplained(x).replace("\n→ ", " → ")}`, "error", x.raw !== x.message ? x.raw : undefined);
  return x.raw;
}
