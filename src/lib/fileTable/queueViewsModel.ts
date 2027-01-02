// queueViewsModel.ts — contenu de la colonne de vues de la file (QueueViews.svelte), logique pure.
//  - Vues : les filtres de statut existants (`StatusFilter`), avec leur compteur ; une vue vide est masquée, sauf « Tous »
//    et la vue active (on doit toujours pouvoir la voir et en sortir).
//  - Œuvres : les séries détectées dans les noms (`seriesInfo`), dans l'ordre de première apparition, puis les films
//    (un film = une œuvre, toutes ses versions réunies), triés par titre.
//  - Par œuvre : son avancement (compteur « terminés / total », pastille d'état) et le résumé de son infobulle.

import { mediaTypeName, mediaTypeOf } from "#lib/stores/files/personalVideo";
import type { AppFile } from "#lib/stores/types";
import { isMovieFile, movieKeys, seriesInfo, type StatusCounts, type StatusFilter } from "./sortFilter";
import { detectProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
import { isSuspect } from "#lib/stores/encoding/resultVerdict";
import { workTmdbRef } from "./posterModel";
import { formatSize } from "#lib/utils";

export type ViewTone = "neutral" | "accent" | "success" | "warning" | "danger";

export interface StatusView {
  key: StatusFilter;
  label: string;
  count: number;
  tone: ViewTone;
}

const VIEWS: readonly { key: StatusFilter; label: string; tone: ViewTone }[] = [
  { key: "all", label: "Tous", tone: "neutral" },
  { key: "ready", label: "Prêts", tone: "neutral" },
  { key: "queued", label: "En file", tone: "neutral" },
  { key: "encoding", label: "En cours", tone: "accent" },
  { key: "done", label: "Terminés", tone: "success" },
  { key: "check", label: "À vérifier", tone: "warning" },
  { key: "skipped", label: "Ignorés", tone: "warning" },
  { key: "cancelled", label: "Annulés", tone: "warning" },
  { key: "error", label: "Échecs", tone: "danger" },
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

/** Une œuvre de la colonne de vues : une série (ses épisodes) ou un film (ses versions). `path` : premier fichier du film. */
export type WorkView =
  | { kind: "series"; key: string; norm: string; title: string; count: number }
  | { kind: "movie"; key: string; path: string; title: string; count: number };

/** Séries (ordre d'apparition) puis films sans série (par titre). */
export function workViews(files: readonly AppFile[]): WorkView[] {
  const series: WorkView[] = seriesViews(files).map((s) => ({ kind: "series", key: `series:${s.norm}`, ...s }));
  const keyOf = workKeys(files);
  const movies = new Map<string, WorkView>();
  for (const f of files) {
    if (!isMovieFile(f)) continue;
    const key = keyOf(f)!;
    const w = movies.get(key);
    if (w) w.count++;
    else movies.set(key, { kind: "movie", key, path: f.path, title: f.cleaned?.title?.trim() || f.output_name, count: 1 });
  }
  return [...series, ...[...movies.values()].sort((a, b) => a.title.localeCompare(b.title, "fr", { sensitivity: "base", numeric: true }))];
}

/**
 * Clé d'œuvre des fichiers de `files` (même clé que `WorkView.key`), ou null s'il n'appartient à aucune œuvre. La file
 * entière est nécessaire : une version sans identifiant TMDB rejoint le film identifié de même titre (`movieKeys`).
 */
export function workKeys(files: readonly AppFile[]): (f: AppFile) => string | null {
  const movies = movieKeys(files);
  return (f) => {
    const s = seriesInfo(f);
    if (s) return `series:${s.norm}`;
    const key = movies.get(f.path);
    return key === undefined ? null : `movie:${key}`;
  };
}

/** Fichiers d'une œuvre, dans l'ordre de la liste. */
export function filesOfWork(files: readonly AppFile[], w: WorkView): AppFile[] {
  const keyOf = workKeys(files);
  return files.filter((f) => keyOf(f) === w.key);
}

export interface WorkProgress {
  total: number;
  done: number;
  encoding: number;
  errors: number;
  /** Pastille : un fichier en cours (accent) prime sur une erreur (danger) ; tout terminé : succès ; sinon aucune. */
  tone: "accent" | "danger" | "success" | null;
  /** « 3/8 » dès qu'un fichier est terminé (et tant que tout ne l'est pas), sinon le total. */
  countLabel: string;
}

/** Avancement d'une œuvre. `pending` : fichiers en attente du lot (marqués « encoding » mais pas encore commencés). */
export function workProgress(files: readonly AppFile[], pending: ReadonlySet<string> = new Set()): WorkProgress {
  let done = 0, encoding = 0, errors = 0;
  for (const f of files) {
    if (f.status === "done") { if (!isSuspect(f.result)) done++; }
    else if (f.status === "encoding" && !pending.has(f.path)) encoding++;
    else if (f.status === "error") errors++;
  }
  const total = files.length;
  const tone = encoding > 0 ? "accent" : errors > 0 ? "danger" : total > 0 && done === total ? "success" : null;
  const countLabel = done > 0 && done < total ? `${done}/${total}` : `${total}`;
  return { total, done, encoding, errors, tone, countLabel };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

/** Résumé d'une œuvre pour son infobulle : lignes déjà formatées, valeurs inconnues omises. */
export interface WorkSummary {
  title: string;
  /** « Série · 2019 · TMDB » */
  meta: string;
  /** « Saisons 1 à 3 · 24 épisodes · 18,2 Go » */
  content: string;
  /** « Saison 1 », « Saisons 1 à 3 » ; vide pour un film ou une saison inconnue. */
  season: string;
  year: string;
  /** « 3 terminés · 1 en cours · 1 erreur » (vide si rien n'a commencé). */
  progress: string;
}

export function workSummary(w: WorkView, files: readonly AppFile[], pending: ReadonlySet<string> = new Set()): WorkSummary {
  // Verdict TMDB retenu pour l'affiche : titre et année de la base s'il y en a un.
  const ref = workTmdbRef(files);
  const remote = ref
    ? files.find((f) => f.remote_kind?.provider_id === ref.id && f.remote_kind?.media_type === ref.mediaType)?.remote_kind ?? null
    : null;
  const kinds = new Set(files.map((f) => mediaTypeOf(f)));
  const kind = kinds.size === 1 ? mediaTypeName([...kinds][0]) : kinds.size > 1 ? "Types mixtes" : "";
  const year = remote?.year ? String(remote.year) : (files.find((f) => f.cleaned?.year)?.cleaned?.year ?? "");
  const meta = [kind, year, remote ? "TMDB" : "Non identifié"].filter(Boolean).join(" · ");

  const parts: string[] = [];
  let season = "";
  if (w.kind === "series") {
    const seasons = [...new Set(files.map((f) => seriesInfo(f)?.season).filter((n): n is number => typeof n === "number"))].sort((a, b) => a - b);
    if (seasons.length === 1) season = `Saison ${seasons[0]}`;
    else if (seasons.length > 1) season = `Saisons ${seasons[0]} à ${seasons[seasons.length - 1]}`;
    if (season) parts.push(season);
    parts.push(plural(files.length, "épisode"));
  } else if (files.length > 1) parts.push(plural(files.length, "version"));
  const size = files.reduce((n, f) => n + (f.size_mb || 0), 0);
  if (size > 0) parts.push(formatSize(size));

  const p = workProgress(files, pending);
  const progress = [
    p.done > 0 ? plural(p.done, "terminé") : "",
    p.encoding > 0 ? `${p.encoding} en cours` : "",
    p.errors > 0 ? plural(p.errors, "erreur") : "",
  ].filter(Boolean).join(" · ");

  return { title: remote?.title?.trim() || w.title, meta, content: parts.join(" · "), season, year, progress };
}
