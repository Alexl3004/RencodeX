// lastBatch.ts — dernier lot TERMINÉ, gardé d'une session à l'autre pour que son bilan (panneau Lot, bandeau du bas)
// survive à un rechargement ou à un redémarrage. Lu une fois au chargement des stores (batchRun, encodingStore),
// écrit à la fin d'un lot, oublié au lot suivant ou quand la session est réinitialisée.
// Affichage seul : l'encodage ne lit rien d'ici.

import type { EncodeSummary } from "../types";

export const LAST_BATCH_KEY = "rencodex.lastBatch.v1";

export interface LastBatch {
  /** Chemins des fichiers du lot (sources). */
  paths: string[];
  startedAt: number;
  endedAt: number;
  summary: EncodeSummary;
}

/** Valide un enregistrement lu ; `null` s'il est absent, illisible ou d'une autre forme. Pure. */
export function parseLastBatch(raw: string | null): LastBatch | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<LastBatch>;
    if (!Array.isArray(v.paths) || !v.paths.every((p) => typeof p === "string")) return null;
    if (typeof v.startedAt !== "number" || typeof v.endedAt !== "number") return null;
    if (!v.summary || !Array.isArray(v.summary.files)) return null;
    return { paths: v.paths, startedAt: v.startedAt, endedAt: v.endedAt, summary: v.summary };
  } catch {
    return null;
  }
}

export function loadLastBatch(): LastBatch | null {
  try { return typeof localStorage === "undefined" ? null : parseLastBatch(localStorage.getItem(LAST_BATCH_KEY)); }
  catch { return null; }
}

export function saveLastBatch(b: LastBatch): void {
  try { localStorage.setItem(LAST_BATCH_KEY, JSON.stringify(b)); } catch { /* stockage indisponible ou plein : le bilan reste en mémoire */ }
}

export function clearLastBatch(): void {
  try { localStorage.removeItem(LAST_BATCH_KEY); } catch { /* rien à oublier */ }
}
