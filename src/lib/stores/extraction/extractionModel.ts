// Logique pure de l'extraction (sans Tauri ni runes) — testable avec Vitest.

import type { PlanFile, PlanTrack, ExtractSummary, ExtractPhase, ExistsPolicy, ImageMode } from "./extraction.types";
import { trackId } from "./extraction.types";
import { frNum } from "#lib/utils";

/** Nom de base voulu pour les fichiers extraits. */
export function baseNameFor(
  file: { path: string; cleaned?: { title: string; season_episode: string; source: string } },
  naming: "source" | "cleaned",
): string {
  const stem = file.path.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "") ?? "subtitles";
  if (naming === "cleaned" && file.cleaned?.title) {
    const n = `${file.cleaned.title} ${file.cleaned.season_episode} ${file.cleaned.source}`
      .replace(/\s+/g, " ")
      .trim();
    return n || stem;
  }
  return stem;
}

/**
 * Sélection par défaut d'une piste :
 * - jamais si non extractible ou si le fichier existe déjà (politique « skip ») ;
 * - `und` seulement si demandé ;
 * - sinon langue dans l'ensemble actif (vide = toutes).
 */
export function defaultSelected(
  t: PlanTrack,
  activeLangs: Set<string>,
  includeUnd: boolean,
): boolean {
  if (!t.extractable || t.collision === "exists_skip") return false;
  if (t.language === "und" && !includeUnd) return false;
  return activeLangs.size === 0 || activeLangs.has(t.language);
}

export function isTrackSelected(
  path: string,
  t: PlanTrack,
  overrides: Map<string, boolean>,
  activeLangs: Set<string>,
  includeUnd: boolean,
): boolean {
  if (!t.extractable || t.collision === "exists_skip") return false;
  return overrides.get(trackId(path, t.key)) ?? defaultSelected(t, activeLangs, includeUnd);
}

export interface PlanCounts {
  files: number;
  selected: number;
  skippedImage: number;
  exists: number;
}

export function countPlan(
  plan: PlanFile[],
  isSel: (path: string, t: PlanTrack) => boolean,
): PlanCounts {
  let selected = 0, skippedImage = 0, exists = 0;
  const filesWith = new Set<string>();
  for (const f of plan) {
    for (const t of f.tracks) {
      if (isSel(f.path, t)) { selected++; filesWith.add(f.path); }
      if (t.is_image && !t.extractable) skippedImage++;
      if (t.collision === "exists_skip") exists++;
    }
  }
  return { files: filesWith.size, selected, skippedImage, exists };
}

export interface LangGroup {
  lang: string;
  /** Pistes de cette langue cochées. */
  sel: number;
  /** Pistes extractibles de cette langue (hors « existe déjà, ignoré »). */
  total: number;
}

/** Pistes extractibles regroupées par langue, la plus fréquente d'abord (puces « tout cocher par langue »). */
export function langGroups(
  plan: PlanFile[],
  isSel: (path: string, t: PlanTrack) => boolean,
): LangGroup[] {
  const m = new Map<string, LangGroup>();
  for (const f of plan) {
    for (const t of f.tracks) {
      if (!t.extractable || t.collision === "exists_skip") continue;
      const g = m.get(t.language) ?? { lang: t.language, sel: 0, total: 0 };
      g.total++;
      if (isSel(f.path, t)) g.sel++;
      m.set(t.language, g);
    }
  }
  return [...m.values()].sort((a, b) => b.total - a.total || a.lang.localeCompare(b.lang));
}

/** Libellé court d'une piste : « fre · SRT · forced · SDH ». */
export function trackBadges(t: PlanTrack): string[] {
  const out = [t.language.toUpperCase(), t.codec];
  if (t.forced) out.push("forced");
  if (t.sdh) out.push("SDH");
  if (t.default) out.push("défaut");
  return out;
}

/** Phrase de résumé final (journal / en-tête du résultat). */
export function summaryText(s: ExtractSummary): string {
  if (s.cancelled) return `Annulé — ${s.ok} sous-titre${s.ok > 1 ? "s" : ""} déjà extrait${s.ok > 1 ? "s" : ""}`;
  const parts = [`${s.ok} extrait${s.ok > 1 ? "s" : ""}`];
  if (s.skipped) parts.push(`${s.skipped} ignoré${s.skipped > 1 ? "s" : ""}`);
  if (s.errors) parts.push(`${s.errors} erreur${s.errors > 1 ? "s" : ""}`);
  return parts.join(" · ");
}

export function formatElapsed(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${frNum(ms / 1000, 1)} s`;
}

export function fileName(p: string): string {
  return p.split(/[\\/]/).pop() ?? p;
}

/** Une extraction est « active » tant qu'elle tourne ou qu'elle est en pause. */
export function isActivePhase(phase: ExtractPhase): boolean {
  return phase === "running" || phase === "paused";
}

/** Statut de ligne fichier à la fin d'un fichier : erreur > tout ignoré (rien) > terminé. */
export function fileEndStatus(statuses: string[]): "error" | "none" | "done" {
  if (statuses.includes("error")) return "error";
  if (statuses.length > 0 && statuses.every((s) => s === "skipped")) return "none";
  return "done";
}

/** Options d'extraction propres à l'interface (persistées en localStorage, exportées avec la config). */
export interface ExtractionOptions {
  existsPolicy: ExistsPolicy;
  includeTitle: boolean;
  includeUnd: boolean;
  imageMode: ImageMode;
  /** Regrouper en .zip quand plusieurs pistes sont extraites. */
  zip: boolean;
}

export const EXTRACTION_OPTION_DEFAULTS: ExtractionOptions = {
  existsPolicy: "skip",
  includeTitle: false,
  includeUnd: false,
  imageMode: "skip",
  zip: false,
};

/** Normalise des options lues du disque ou d'un fichier importé : valeur inconnue → défaut. */
export function sanitizeExtractionOpts(raw: unknown): ExtractionOptions {
  const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    existsPolicy: p.existsPolicy === "skip" || p.existsPolicy === "overwrite" || p.existsPolicy === "number"
      ? p.existsPolicy : EXTRACTION_OPTION_DEFAULTS.existsPolicy,
    includeTitle: p.includeTitle === true,
    includeUnd: p.includeUnd === true,
    imageMode: p.imageMode === "copy" ? "copy" : "skip",
    zip: p.zip === true,
  };
}
