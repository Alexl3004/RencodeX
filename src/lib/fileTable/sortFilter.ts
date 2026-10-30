// Tri / filtre / compteurs du tableau de fichiers — logique pure, sans UI ni store.
import type { AppFile } from "#lib/stores/types";
import { sourceVideoInfo, RESOLUTION_BUCKETS } from "#lib/stores/encoding/autoPreset";
import { PROFILE_KEYS, detectProfileKey, type ProfileKey } from "#lib/stores/encoding/contentProfiles";
/** Clés de tri (anciennes colonnes du tableau, conservées pour le tri de la liste). */
export const SORT_KEYS = ["name", "status", "size", "mediaKind", "codec", "audio", "subs"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export function isSortKey(v: unknown): v is SortKey {
  return typeof v === "string" && (SORT_KEYS as readonly string[]).includes(v);
}
export type SortDir = "asc" | "desc";
export type StatusFilter =
  | "all" | "ready" | "queued" | "encoding" | "done" | "skipped" | "cancelled" | "error";

export interface SortState {
  key: SortKey | null;
  dir: SortDir;
}

export const STATUS_ORDER: Record<string, number> = {
  encoding: 0, analysing: 1, queued: 2, ready: 3, done: 4, skipped: 5, cancelled: 6, error: 7,
};

/** Cycle d'un clic sur un en-tête : asc → desc → pas de tri. Une autre colonne repart en asc. */
export function nextSort(current: SortState, key: SortKey): SortState {
  if (current.key === key) {
    return current.dir === "asc" ? { key, dir: "desc" } : { key: null, dir: "asc" };
  }
  return { key, dir: "asc" };
}

/** Fichiers « prêts » situés après le fichier en cours : ils sont déjà dans la file. */
export function computePendingPaths(files: AppFile[], currentIdx: number): Set<string> {
  const out = new Set<string>();
  files.forEach((f, i) => {
    if (f.status === "ready" && i > currentIdx) out.add(f.path);
  });
  return out;
}

/** Évite de produire un nouveau Set (donc de relancer filtre/tri) quand le contenu est identique. */
export function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

export type StatusCounts = Record<StatusFilter, number>;

export function computeStatusCounts(files: AppFile[], pending: ReadonlySet<string>): StatusCounts {
  const counts: StatusCounts = {
    all: files.length, ready: 0, queued: 0, encoding: 0,
    done: 0, skipped: 0, cancelled: 0, error: 0,
  };
  for (const f of files) {
    if (f.status === "queued" || (f.status === "ready" && pending.has(f.path))) counts.queued++;
    else if (f.status === "encoding" && !pending.has(f.path)) counts.encoding++;
    else if (f.status === "ready") counts.ready++;
    else if (f.status === "done") counts.done++;
    else if (f.status === "skipped") counts.skipped++;
    else if (f.status === "cancelled") counts.cancelled++;
    else if (f.status === "error") counts.error++;
  }
  return counts;
}

/** Valeur « pas de filtre » des listes déroulantes codec / résolution / préréglage. */
export const FACET_ALL = "all";
/** Filtre préréglage : fichiers sans préréglage propre (réglages globaux). */
export const PRESET_GLOBAL = "__global__";

export interface FilterOptions {
  status: StatusFilter;
  text: string;
  sort: SortState;
  pending: ReadonlySet<string>;
  /** Codec vidéo normalisé (« hevc », « h264 »…) ou `FACET_ALL`. */
  codec?: string;
  /** Famille de résolution (« 1080p »…) ou `FACET_ALL`. */
  resolution?: string;
  /** Id de préréglage, `PRESET_GLOBAL` ou `FACET_ALL`. */
  preset?: string;
  /**
   * Libellé du préréglage effectif d'un fichier : sert à la recherche texte
   * (la colonne Préréglage et son tri n'existent plus ; le filtre `preset` reste).
   */
  presetLabel?: (f: AppFile) => string;
  /** Ids de préréglages existants — un id supprimé compte comme « global ». */
  knownPresetIds?: ReadonlySet<string>;
}

/** Codec vidéo normalisé de la source (null tant que le fichier n'est pas analysé). */
export function fileCodec(f: AppFile): string | null {
  return sourceVideoInfo(f.streams).codec;
}

/** Type de média du fichier (5 clés de profil) : détection automatique ou correction manuelle. */
export function fileMediaKind(f: AppFile): ProfileKey {
  return detectProfileKey(f);
}

/** Rang d'un type de média : ordre de `PROFILE_LABELS` (Film, Série, Animé, Film d'animation, Série d'animation). */
export function mediaKindRank(k: ProfileKey): number {
  return PROFILE_KEYS.indexOf(k);
}

/** Famille de résolution de la source (null tant que le fichier n'est pas analysé). */
export function fileResolution(f: AppFile): string | null {
  return sourceVideoInfo(f.streams).resolution;
}

/** Valeurs réellement présentes dans la liste : alimentent les listes déroulantes de filtre. */
export interface FacetOptions {
  codecs: string[];
  resolutions: string[];
  presetIds: string[];
  hasGlobal: boolean;
}

export function computeFacets(files: AppFile[], knownPresetIds?: ReadonlySet<string>): FacetOptions {
  const codecs = new Set<string>();
  const resolutions = new Set<string>();
  const presetIds = new Set<string>();
  let hasGlobal = false;
  for (const f of files) {
    const info = sourceVideoInfo(f.streams);
    if (info.codec) codecs.add(info.codec);
    if (info.resolution) resolutions.add(info.resolution);
    if (f.preset_id && (!knownPresetIds || knownPresetIds.has(f.preset_id))) presetIds.add(f.preset_id);
    else hasGlobal = true;
  }
  const resOrder = new Map<string, number>(RESOLUTION_BUCKETS.map((r, i) => [r, i]));
  return {
    codecs: [...codecs].sort(),
    resolutions: [...resolutions].sort((a, b) => (resOrder.get(a) ?? 99) - (resOrder.get(b) ?? 99)),
    presetIds: [...presetIds],
    hasGlobal,
  };
}

export function filterAndSortFiles(files: AppFile[], opts: FilterOptions): AppFile[] {
  const { status, text, sort, pending, codec, resolution, preset, presetLabel, knownPresetIds } = opts;
  let result = files;

  if (status !== "all") {
    result = result.filter((f) => {
      if (status === "queued") return f.status === "queued" || pending.has(f.path);
      if (status === "encoding") return f.status === "encoding" && !pending.has(f.path);
      return f.status === status;
    });
  }

  if (codec && codec !== FACET_ALL) result = result.filter((f) => fileCodec(f) === codec);
  if (resolution && resolution !== FACET_ALL) result = result.filter((f) => fileResolution(f) === resolution);
  if (preset && preset !== FACET_ALL) {
    result = result.filter((f) => {
      const own = !!f.preset_id && (!knownPresetIds || knownPresetIds.has(f.preset_id));
      return preset === PRESET_GLOBAL ? !own : own && f.preset_id === preset;
    });
  }

  const q = text.trim().toLowerCase();
  if (q) {
    result = result.filter(
      (f) =>
        f.output_name.toLowerCase().includes(q) ||
        f.filename.toLowerCase().includes(q) ||
        (presetLabel?.(f) ?? "").toLowerCase().includes(q),
    );
  }

  if (sort.key) result = sortFiles(result, sort, pending);
  return result;
}

type SortValue = number | string | null;

/** Valeur de tri d'un fichier pour une colonne ; `null` = inconnue (toujours en fin de liste). */
function sortValue(f: AppFile, key: SortKey, pending: ReadonlySet<string>): SortValue {
  switch (key) {
    case "name": return f.output_name + f.output_ext;
    case "status": return STATUS_ORDER[pending.has(f.path) ? "queued" : f.status] ?? 99;
    case "size": return f.size_mb;
    case "mediaKind": return mediaKindRank(fileMediaKind(f));
    case "codec": return fileCodec(f);
    case "audio": return f.audio_langs.length;
    case "subs": return f.sub_langs.length;
  }
}

function compareValues(key: SortKey, a: number | string, b: number | string): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  // Nom : comparaison historique (sensibilité par défaut). Codec : insensible à la casse.
  return key === "name"
    ? String(a).localeCompare(String(b))
    : String(a).localeCompare(String(b), undefined, { sensitivity: "base" });
}

/**
 * Tri d'une colonne, stable. Valeurs calculées une seule fois par fichier (la détection du type de
 * média n'est pas gratuite). Les valeurs inconnues (codec d'un fichier non analysé) restent en fin
 * de liste dans les deux sens.
 */
export function sortFiles(files: AppFile[], sort: SortState, pending: ReadonlySet<string>): AppFile[] {
  if (!sort.key) return files;
  const key = sort.key;
  const dir = sort.dir === "asc" ? 1 : -1;
  const values = new Map<AppFile, SortValue>();
  for (const f of files) values.set(f, sortValue(f, key, pending));
  return [...files].sort((a, b) => {
    const va = values.get(a) ?? null;
    const vb = values.get(b) ?? null;
    if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
    return dir * compareValues(key, va, vb);
  });
}
