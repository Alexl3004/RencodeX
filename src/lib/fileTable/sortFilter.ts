// Tri / filtre / compteurs du tableau de fichiers — logique pure, sans UI ni store.
import { isPersonal } from "#lib/stores/files/personalVideo";
import type { AppFile } from "#lib/stores/types";
import { CUSTOM_PRESET } from "#lib/stores/encoding/filePreset";
import { isSuspect } from "#lib/stores/encoding/resultVerdict";
import { sourceVideoInfo, RESOLUTION_BUCKETS } from "#lib/stores/encoding/autoPreset";
import { PROFILE_KEYS, PROFILE_LABELS, detectProfileKey, type ProfileKey } from "#lib/stores/encoding/contentProfiles";
/** Clés de tri connues du moteur (les 4 premières sont proposées par le menu « Trier », les autres restent supportées). */
export const SORT_KEYS = ["name", "status", "size", "duration", "mediaKind", "codec", "audio", "subs"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

/** Clés proposées par le menu « Trier » (dans l'ordre d'affichage). Seules celles-ci sont persistées. */
export const MENU_SORT_KEYS = ["name", "size", "duration", "status"] as const satisfies readonly SortKey[];
export type MenuSortKey = (typeof MENU_SORT_KEYS)[number];

export function isMenuSortKey(v: unknown): v is MenuSortKey {
  return typeof v === "string" && (MENU_SORT_KEYS as readonly string[]).includes(v);
}

export function isSortKey(v: unknown): v is SortKey {
  return typeof v === "string" && (SORT_KEYS as readonly string[]).includes(v);
}
export type SortDir = "asc" | "desc";
export type StatusFilter =
  | "all" | "ready" | "queued" | "encoding" | "done" | "check" | "skipped" | "cancelled" | "error";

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
    done: 0, check: 0, skipped: 0, cancelled: 0, error: 0,
  };
  for (const f of files) {
    if (f.status === "queued" || (f.status === "ready" && pending.has(f.path))) counts.queued++;
    else if (f.status === "encoding" && !pending.has(f.path)) counts.encoding++;
    else if (f.status === "ready") counts.ready++;
    else if (f.status === "done" && isSuspect(f.result)) counts.check++;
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
    if (f.encode_settings) presetIds.add(CUSTOM_PRESET);
    else if (f.preset_id && (!knownPresetIds || knownPresetIds.has(f.preset_id))) presetIds.add(f.preset_id);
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
      if (status === "check") return f.status === "done" && isSuspect(f.result);
      if (status === "done") return f.status === "done" && !isSuspect(f.result);
      return f.status === status;
    });
  }

  if (codec && codec !== FACET_ALL) result = result.filter((f) => fileCodec(f) === codec);
  if (resolution && resolution !== FACET_ALL) result = result.filter((f) => fileResolution(f) === resolution);
  if (preset && preset !== FACET_ALL) {
    result = result.filter((f) => {
      if (f.encode_settings || preset === CUSTOM_PRESET) return !!f.encode_settings && preset === CUSTOM_PRESET;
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
    // Durée inconnue (0 tant que le fichier n'est pas analysé) : en fin de liste dans les deux sens.
    case "duration": return f.duration_secs > 0 ? f.duration_secs : null;
    case "mediaKind": return mediaKindRank(fileMediaKind(f));
    case "codec": return fileCodec(f);
    case "audio": return f.audio_langs.length;
    case "subs": return new Set([...f.sub_langs, ...(f.external_subs ?? []).map((e) => e.language)]).size;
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

// ── Groupement ──────────────────────────────────────────────────────────────

export const GROUP_BY_VALUES = ["none", "season", "series", "status"] as const;
export type GroupBy = (typeof GROUP_BY_VALUES)[number];
/** Groupement par défaut (avec repli sur « none » quand aucun fichier n'a de métadonnées de série : `resolveGroupBy`). */
export const DEFAULT_GROUP_BY: GroupBy = "season";

export function isGroupBy(v: unknown): v is GroupBy {
  return typeof v === "string" && (GROUP_BY_VALUES as readonly string[]).includes(v);
}

/** Libellés des groupes « Statut » (même vocabulaire que les pastilles de statut). */
export const STATUS_GROUP_LABELS: Record<string, string> = {
  encoding: "En cours", analysing: "Analyse", queued: "En file", ready: "Prêt",
  done: "Terminé", skipped: "Ignoré", cancelled: "Annulé", error: "Erreur", pending: "En attente",
};

/** Libellé du groupe qui réunit les fichiers sans série (films, noms non reconnus). */
export const NO_SERIES_LABEL = "Sans série";
/** Clé des groupes qui ne sont pas une œuvre (pas d'affiche ni de monogramme d'œuvre) : « Sans série » seulement. */
export const isWorkGroupKey = (key: string) => !key.endsWith(":__none__");
/** Clé du groupe d'un film (`season:movie:…`, `series:movie:…`). */
export const isMovieGroupKey = (key: string) => /^(season|series):movie:/.test(key);

export interface FileGroup {
  /** Identifiant stable, préfixé par le mode (`season:…`, `series:…`, `status:…`) : sert à mémoriser le repli. */
  key: string;
  /** Segments de l'en-tête, dans l'ordre : « Série », « Type », « Saison N » (vide pour « Aucun »). */
  parts: string[];
  /** `parts` joints par « · ». */
  label: string;
  files: AppFile[];
  totalSizeMb: number;
}

/** Série et saison lisibles dans les métadonnées de nom d'un fichier (`cleaned`), `null` si absentes. */
export interface SeriesInfo {
  /** Titre tel qu'affiché. */
  title: string;
  /** Titre normalisé (casse, accents, ponctuation) : clé de regroupement. */
  norm: string;
  /** Numéro de saison ; `null` pour une numérotation absolue (« E1180 ») ou une saison absente. */
  season: number | null;
}

const SEASON_RE = /^S(\d+)/i;

function normalizeTitle(t: string): string {
  return t
    .normalize("NFD").replace(/\p{M}+/gu, "")
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Un film (pas un épisode) : type détecté ou choisi « film », vidéos personnelles exclues. */
export function isMovieFile(f: AppFile): boolean {
  if (seriesInfo(f) || isPersonal(f)) return false;
  const k = fileMediaKind(f);
  return k === "movie" || k === "animation_movie";
}

/** Identifiant TMDB d'un film : la détection d'abord, sinon celui écrit dans le nom source (« tmdb-1003596 », « tmdbid=1003596 »). */
function movieTmdbId(f: AppFile): number | null {
  const r = f.remote_kind;
  if (r?.provider === "tmdb" && r.media_type === "movie" && r.provider_id !== null) return r.provider_id;
  const m = /(?<![a-z0-9])tmdb(?:id)?[-=_ ]?(\d+)/i.exec(f.filename);
  return m ? Number(m[1]) : null;
}

const movieName = (f: AppFile) => normalizeTitle(`${(f.cleaned?.title ?? "").trim() || f.output_name} ${(f.cleaned?.year ?? "").trim()}`);

/**
 * Clé du film de chaque fichier : les versions d'un même film (définition, codec, langue, source) partagent la même.
 *  - L'identifiant TMDB décide : même identifiant = même film ; deux identifiants = deux films, même à titre égal.
 *  - Sans identifiant : titre et année. Un tel fichier rejoint le film identifié du même titre et de la même année,
 *    sauf si plusieurs films identifiés les portent (on ne devine pas).
 */
export function movieKeys(files: readonly AppFile[]): Map<string, string> {
  const movies = files.filter(isMovieFile).map((f) => ({ path: f.path, id: movieTmdbId(f), name: movieName(f) }));
  const idsOfName = new Map<string, Set<number>>();
  for (const m of movies) if (m.id !== null) (idsOfName.get(m.name) ?? idsOfName.set(m.name, new Set()).get(m.name)!).add(m.id);
  return new Map(movies.map((m) => {
    const ids = idsOfName.get(m.name);
    const id = m.id ?? (ids?.size === 1 ? [...ids][0] : null);
    return [m.path, id !== null ? `tmdb-${id}` : m.name || m.path];
  }));
}

/** Métadonnées de série d'un fichier : un titre ET un marqueur d'épisode sont nécessaires (un film n'en a pas). */
export function seriesInfo(f: AppFile): SeriesInfo | null {
  const title = (f.cleaned?.title ?? "").trim();
  const se = (f.cleaned?.season_episode ?? "").trim();
  if (!title || !se) return null;
  const norm = normalizeTitle(title);
  if (!norm) return null;
  const m = SEASON_RE.exec(se);
  return { title, norm, season: m ? parseInt(m[1], 10) : null };
}

/** Vrai si au moins un fichier a des métadonnées de série/saison. */
export function hasSeriesMeta(files: readonly AppFile[]): boolean {
  return files.some((f) => seriesInfo(f) !== null);
}

/** Vrai si au moins deux fichiers sont des versions du même film. */
function hasMovieVersions(files: readonly AppFile[]): boolean {
  const keys = [...movieKeys(files).values()];
  return new Set(keys).size < keys.length;
}

/**
 * Groupement réellement appliqué : « Saison » et « Série » retombent sur « Aucun » tant qu'aucun fichier n'a de
 * métadonnées de série/saison et qu'aucun film n'a plusieurs versions (rien à regrouper). « Statut » s'applique toujours.
 */
export function resolveGroupBy(groupBy: GroupBy, files: readonly AppFile[]): GroupBy {
  if ((groupBy === "season" || groupBy === "series") && !hasSeriesMeta(files) && !hasMovieVersions(files)) return "none";
  return groupBy;
}

const sumSize = (files: readonly AppFile[]) => files.reduce((n, f) => n + (f.size_mb || 0), 0);

function makeGroup(key: string, parts: string[], files: AppFile[]): FileGroup {
  return { key, parts, label: parts.join(" · "), files, totalSizeMb: sumSize(files) };
}

/** Type de média majoritaire d'une série (égalité : le premier rencontré) — évite de scinder une série dont la détection varie. */
function dominantKindLabel(files: readonly AppFile[]): string {
  const counts = new Map<ProfileKey, number>();
  for (const f of files) {
    const k = fileMediaKind(f);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  let best: ProfileKey | null = null;
  let bestN = 0;
  for (const [k, n] of counts) if (n > bestN) { best = k; bestN = n; }
  return best ? PROFILE_LABELS[best] : "";
}

/**
 * Répartit `files` (déjà filtrés et triés : l'ordre d'entrée est conservé DANS chaque groupe) en groupes.
 *  - `none`   : un seul groupe, sans en-tête (liste vide → aucun groupe).
 *  - `series` : un groupe par série (« Série · Type »), dans l'ordre de première apparition ; « Sans série » en dernier.
 *  - `season` : un groupe par série ET saison (« Série · Type · Saison N »). Les saisons d'une même série se suivent,
 *               en ordre croissant (numérotation absolue sans saison en dernier) ; « Sans série » en dernier.
 *  - `status` : un groupe par statut, dans l'ordre de `STATUS_ORDER` (un fichier « prêt » déjà dans la file compte « En file »).
 * Ne remplace pas `resolveGroupBy` : l'appelant décide du repli sur « none ».
 */
export function groupFiles(
  files: readonly AppFile[],
  groupBy: GroupBy,
  pending: ReadonlySet<string> = new Set(),
): FileGroup[] {
  if (files.length === 0) return [];
  if (groupBy === "none") return [makeGroup("none", [], [...files])];

  if (groupBy === "status") {
    const buckets = new Map<string, AppFile[]>();
    for (const f of files) {
      const st = pending.has(f.path) ? "queued" : f.status;
      (buckets.get(st) ?? buckets.set(st, []).get(st)!).push(f);
    }
    return [...buckets.entries()]
      .sort(([a], [b]) => (STATUS_ORDER[a] ?? 99) - (STATUS_ORDER[b] ?? 99))
      .map(([st, fs]) => makeGroup(`status:${st}`, [STATUS_GROUP_LABELS[st] ?? st], fs));
  }

  // series / season
  interface Series { norm: string; title: string; first: number; all: AppFile[]; seasons: Map<number | null, AppFile[]> }
  const bySeries = new Map<string, Series>();
  const loose: AppFile[] = [];
  files.forEach((f, i) => {
    const info = seriesInfo(f);
    if (!info) { loose.push(f); return; }
    let s = bySeries.get(info.norm);
    if (!s) bySeries.set(info.norm, (s = { norm: info.norm, title: info.title, first: i, all: [], seasons: new Map() }));
    s.all.push(f);
    const season = groupBy === "season" ? info.season : null;
    (s.seasons.get(season) ?? s.seasons.set(season, []).get(season)!).push(f);
  });

  const groups: FileGroup[] = [];
  for (const s of [...bySeries.values()].sort((a, b) => a.first - b.first)) {
    // Type commun à toutes les saisons de la série (calculé sur l'ensemble de ses fichiers).
    const kind = dominantKindLabel(s.all);
    const seasons = [...s.seasons.entries()].sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : a - b));
    for (const [season, fs] of seasons) {
      const parts = [s.title, kind];
      if (season !== null) parts.push(`Saison ${season}`);
      groups.push(makeGroup(`${groupBy}:${s.norm}:${season ?? "-"}`, parts.filter(Boolean), fs));
    }
  }
  // Sans métadonnées de série : chaque FILM est une œuvre, titrée comme une série (« Titre · Film · 2024 »), dans
  // l'ordre de première apparition ; les versions d'un même film (`movieKeys`) restent ensemble.
  // Le reste (ni série ni film) va en dernier, dans « Sans série ».
  const keys = movieKeys(files);
  const movies = new Map<string, { title: string; year: string; files: AppFile[] }>();
  const others: AppFile[] = [];
  for (const f of loose) {
    const key = keys.get(f.path);
    if (key === undefined) { others.push(f); continue; }
    const title = (f.cleaned?.title ?? "").trim() || f.output_name;
    const year = (f.cleaned?.year ?? "").trim();
    const m = movies.get(key);
    if (m) { m.files.push(f); m.year ||= year; }
    else movies.set(key, { title, year, files: [f] });
  }
  for (const [key, m] of movies) {
    groups.push(makeGroup(`${groupBy}:movie:${key}`, [m.title, dominantKindLabel(m.files), m.year].filter(Boolean), m.files));
  }
  const personal = others.filter((f) => isPersonal(f));
  const rest = others.filter((f) => !isPersonal(f));
  if (personal.length > 0) groups.push(makeGroup(`${groupBy}:__personal__`, ["Vidéos personnelles"], personal));
  if (rest.length > 0) groups.push(makeGroup(`${groupBy}:__none__`, [NO_SERIES_LABEL], rest));
  return groups;
}
