// queueViewsModel.ts — contenu de la colonne de vues de la file (QueueViews.svelte), logique pure.
//  - Vues : les filtres de statut existants (`StatusFilter`), avec leur compteur ; une vue vide est masquée, sauf « Tous »
//    et la vue active (on doit toujours pouvoir la voir et en sortir).
//  - Œuvres : les séries détectées dans les noms (`seriesInfo`), dans l'ordre de première apparition.

import type { AppFile } from "#lib/stores/types";
import { seriesInfo, type StatusCounts, type StatusFilter } from "./sortFilter";

export type ViewTone = "neutral" | "accent" | "success" | "warning" | "danger";

export interface StatusView {
  key: StatusFilter;
  label: string;
  count: number;
  tone: ViewTone;
}

const VIEWS: readonly { key: StatusFilter; label: string; tone: ViewTone }[] = [
  { key: "all", label: "Tous les fichiers", tone: "neutral" },
  { key: "ready", label: "Prêts", tone: "neutral" },
  { key: "queued", label: "En file", tone: "neutral" },
  { key: "encoding", label: "En cours", tone: "accent" },
  { key: "done", label: "Terminés", tone: "success" },
  { key: "skipped", label: "Ignorés", tone: "warning" },
  { key: "cancelled", label: "Annulés", tone: "warning" },
  { key: "error", label: "Erreurs", tone: "danger" },
];

export function statusViews(counts: StatusCounts, active: StatusFilter): StatusView[] {
  return VIEWS
    .map((v) => ({ ...v, count: counts[v.key] }))
    .filter((v) => v.key === "all" || v.key === active || v.count > 0);
}

export interface SeriesView {
  /** Titre normalisé : clé des groupes « series:<norm>:… » / « season:<norm>:… ». */
  norm: string;
  title: string;
  count: number;
}

export function seriesViews(files: readonly AppFile[]): SeriesView[] {
  const out = new Map<string, SeriesView>();
  for (const f of files) {
    const s = seriesInfo(f);
    if (!s) continue;
    const v = out.get(s.norm);
    if (v) v.count++;
    else out.set(s.norm, { norm: s.norm, title: s.title, count: 1 });
  }
  return [...out.values()];
}
