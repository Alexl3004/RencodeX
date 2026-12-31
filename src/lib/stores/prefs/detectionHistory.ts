// detectionHistory.ts — historique des requêtes TMDB de la session (Paramètres › Détection › Historique).
//
// Pur (aucune dépendance Svelte / Tauri). Mémoire seulement : rien n'est écrit sur disque et l'historique
// disparaît à la fermeture. Aucun chemin : seulement le titre envoyé (normalisé côté Rust) et l'année.

import type { KindLookup, RemoteConfidence } from "../types";

export const HISTORY_MAX = 100;

export type HistoryOutcome = "found" | "close" | "ambiguous" | "notfound" | "unreachable" | "error";
export type HistoryOrigin = "network" | "cache" | "stale";
export type HistoryCommand = "lookup" | "refresh" | "identify";

export interface HistoryEntry {
  id: number;
  /** Date d'enregistrement (ms epoch). */
  at: number;
  command: HistoryCommand;
  /** Titre envoyé à TMDB (jamais un chemin). */
  title: string;
  year: number | null;
  outcome: HistoryOutcome;
  /** D'où vient la réponse ; `null` sans réponse (injoignable, erreur). */
  origin: HistoryOrigin | null;
  confidence: RemoteConfidence | null;
  /** Œuvre trouvée (« Bluey (2018) ») ; `null` sinon. */
  matched: string | null;
  /** Détail d'une erreur ; `null` sinon. Jamais la clé API. */
  message: string | null;
  /** Nombre de fichiers couverts par cette recherche. */
  files: number;
}

export type NewHistoryEntry = Omit<HistoryEntry, "id" | "at">;

export const OUTCOME_LABELS: Record<HistoryOutcome, string> = {
  found: "Trouvé",
  close: "Proche",
  ambiguous: "Ambigu",
  notfound: "Introuvable",
  unreachable: "Injoignable",
  error: "Erreur",
};

export const ORIGIN_LABELS: Record<HistoryOrigin, string> = {
  network: "TMDB",
  cache: "Cache",
  stale: "Cache périmé",
};

export const COMMAND_LABELS: Record<HistoryCommand, string> = {
  lookup: "Recherche",
  refresh: "Actualisation",
  identify: "Identification par ID",
};

/** Ajoute en tête (le plus récent d'abord), plafonné à `max`. Ne modifie pas la liste reçue. */
export function pushEntries(list: readonly HistoryEntry[], added: readonly HistoryEntry[], max = HISTORY_MAX): HistoryEntry[] {
  return [...added].reverse().concat(list).slice(0, max);
}

/** Résultat d'un événement `kind-lookup-result` → issue, origine, confiance, œuvre. `null` = rien à journaliser (désactivé / en attente). */
export function describeLookup(
  lookup: KindLookup,
): Pick<NewHistoryEntry, "outcome" | "origin" | "confidence" | "matched" | "message"> | null {
  if (lookup.state === "unreachable") return { outcome: "unreachable", origin: null, confidence: null, matched: null, message: null };
  if (lookup.state !== "resolved" || !lookup.remote) return null;
  const r = lookup.remote;
  const origin: HistoryOrigin = r.stale ? "stale" : r.from_cache ? "cache" : "network";
  const matched = r.title ? `${r.title}${r.year ? ` (${r.year})` : ""}` : null;
  const outcome: HistoryOutcome =
    r.confidence === "exact" ? "found" : r.confidence === "close" ? "close" : r.confidence === "ambiguous" ? "ambiguous" : "notfound";
  return { outcome, origin, confidence: r.confidence, matched: outcome === "found" || outcome === "close" ? matched : null, message: null };
}

export function errorEntry(base: Pick<NewHistoryEntry, "command" | "title" | "year" | "files">, message: string): NewHistoryEntry {
  return { ...base, outcome: "error", origin: null, confidence: null, matched: null, message };
}

export function formatHistoryTime(at: number): string {
  return new Date(at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function formatTitle(e: Pick<HistoryEntry, "title" | "year">): string {
  return e.year ? `${e.title} · ${e.year}` : e.title;
}

/** Résumé de la liste : « 12 requêtes · 9 trouvées · 2 injoignables · 1 erreur ». */
/** Ce que TMDB a répondu : l'œuvre, ou pourquoi il n'y en a pas. */
export const foundLabel = (e: Pick<HistoryEntry, "matched" | "outcome" | "message">): string =>
  e.matched ? (e.outcome === "close" ? `${e.matched}, proche` : e.matched) : e.message ? `${OUTCOME_LABELS[e.outcome]} : ${e.message}` : OUTCOME_LABELS[e.outcome];

export const historyCounts = (list: readonly HistoryEntry[]): { found: number } =>
  ({ found: list.filter((e) => e.outcome === "found" || e.outcome === "close").length });

export function summarizeHistory(list: readonly HistoryEntry[]): string {
  if (list.length === 0) return "Aucune requête dans cette session";
  const n = (o: HistoryOutcome) => list.filter((e) => e.outcome === o).length;
  const parts = [`${list.length} requête${list.length > 1 ? "s" : ""}`];
  const found = n("found") + n("close");
  if (found) parts.push(`${found} trouvée${found > 1 ? "s" : ""}`);
  if (n("notfound") + n("ambiguous")) parts.push(`${n("notfound") + n("ambiguous")} sans correspondance`);
  if (n("unreachable")) parts.push(`${n("unreachable")} injoignable${n("unreachable") > 1 ? "s" : ""}`);
  if (n("error")) parts.push(`${n("error")} erreur${n("error") > 1 ? "s" : ""}`);
  return parts.join(" · ");
}
