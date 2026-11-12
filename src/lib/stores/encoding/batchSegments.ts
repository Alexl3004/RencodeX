// ─────────────────────────────────────────────────────────────────────────────
// batchSegments.ts — vue pure de la barre segmentée du lot (barre de rendu, ProgressStrip).
//
// Un segment par fichier, dans l'ordre de la liste, coloré par état. Au-delà de `maxSegments`, les segments seraient
// trop fins pour se lire : on regroupe alors par état (terminés, en cours, erreurs, interrompus, en attente), chaque
// groupe ayant une largeur proportionnelle à son nombre de fichiers. Lecture seule : aucun état n'est modifié.
// ─────────────────────────────────────────────────────────────────────────────

import type { AppFile } from "#lib/stores/types";

/** État affiché d'un segment : « wait » = pas encore traité (analyse, prêt, en file). */
export type SegmentKind = "done" | "run" | "error" | "stopped" | "wait";

export interface Segment {
  kind: SegmentKind;
  /** Nombre de fichiers représentés (1 en mode « un par fichier »). Sert de poids (flex-grow). */
  weight: number;
}

/** Libellé accordé : « 1 terminé », « 3 terminés ». */
export function segmentLabel(kind: SegmentKind, n: number): string {
  const s = n > 1 ? "s" : "";
  switch (kind) {
    case "done": return `${n} terminé${s}`;
    case "run": return `${n} en cours`;
    case "error": return `${n} en erreur`;
    case "stopped": return `${n} ignoré${s} ou annulé${s}`;
    case "wait": return `${n} en attente`;
  }
}

/** Ordre des groupes agrégés : le chemin parcouru d'abord, le reste ensuite. */
const GROUP_ORDER: readonly SegmentKind[] = ["done", "run", "error", "stopped", "wait"];

export function segmentKind(status: AppFile["status"]): SegmentKind {
  switch (status) {
    case "done": return "done";
    case "encoding": return "run";
    case "error": return "error";
    case "skipped":
    case "cancelled": return "stopped";
    default: return "wait";
  }
}

export function batchSegments(files: readonly Pick<AppFile, "status">[], maxSegments = 160): Segment[] {
  if (files.length <= maxSegments) return files.map((f) => ({ kind: segmentKind(f.status), weight: 1 }));
  const counts = new Map<SegmentKind, number>();
  for (const f of files) {
    const k = segmentKind(f.status);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return GROUP_ORDER.filter((k) => counts.has(k)).map((k) => ({ kind: k, weight: counts.get(k)! }));
}

/** Résumé pour l'infobulle et les lecteurs d'écran : « 3 terminés · 1 en cours · 27 en attente ». */
export function segmentsSummary(files: readonly Pick<AppFile, "status">[]): string {
  const counts = new Map<SegmentKind, number>();
  for (const f of files) {
    const k = segmentKind(f.status);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return GROUP_ORDER.filter((k) => counts.has(k)).map((k) => segmentLabel(k, counts.get(k)!)).join(" · ");
}
