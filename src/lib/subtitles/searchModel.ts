/**
 * Recherche de sous-titres OpenSubtitles : logique pure (tri, filtres, dédoublonnage, requête), testable seule.
 *
 * Les types miroirs du Rust (`SearchRequest`, `SearchResult`, `DownloadResult`, événements) suivent
 * `shared/opensubtitles_result_contract.json` (29 champs). Aucun champ n'est inventé : tout ce qui est affiché
 * existe dans ce contrat.
 */
import type { AppFile, RemoteMediaType } from "#lib/stores/types";

export type SearchStatus = "idle" | "searching" | "done" | "error" | "quota_exhausted";

export interface SubtitleSearchResult {
  file_id: number;
  subtitle_id: string;
  language: string;
  release: string;
  file_name: string;
  format: string;
  fps: number;
  hearing_impaired: boolean;
  foreign_parts_only: boolean;
  ai_translated: boolean;
  machine_translated: boolean;
  from_trusted: boolean;
  hd: boolean;
  download_count: number;
  votes: number;
  ratings: number;
  upload_date: string;
  moviehash_match: boolean;
  feature_type: string | null;
  year: number | null;
  title: string | null;
  imdb_id: number | null;
  tmdb_id: number | null;
  season_number: number | null;
  episode_number: number | null;
  parent_imdb_id: number | null;
  parent_tmdb_id: number | null;
  uploader_name: string | null;
  url: string | null;
}

/** Miroir de `SearchRequest` (Rust) : seuls les champs renseignés sont envoyés. */
export interface SubtitleSearchRequest {
  tmdb_id?: number;
  parent_tmdb_id?: number;
  season_number?: number;
  episode_number?: number;
  moviehash?: string;
  filename?: string;
  year?: number;
  type?: "movie" | "episode" | "all";
  languages: string[];
}

export interface SearchEventPayload {
  epoch: number;
  key: string;
  request: SubtitleSearchRequest;
  status: "found" | "not_found" | "error";
  results: SubtitleSearchResult[];
  from_cache: boolean;
  error: string | null;
}

export interface SearchDonePayload {
  epoch: number;
  requests: number;
  found: number;
  not_found: number;
  errors: number;
  skipped: number;
}

export interface SubtitleDownloadResult {
  path: string;
  remaining: number | null;
  reset_at: string | null;
  file_name: string;
  from_cache: boolean;
}

// ── Requête depuis un fichier ───────────────────────────────────────────────

/** « S01E03 » / « S01E03-E04 » → saison et premier épisode ; sinon `null` (« E12 » seul n'a pas de saison). */
export function parseSeasonEpisode(se: string | undefined | null): { season: number; episode: number } | null {
  const m = /^S(\d{1,2})E(\d{1,4})/i.exec((se ?? "").trim());
  return m ? { season: Number(m[1]), episode: Number(m[2]) } : null;
}

const toYear = (s: string | undefined | null): number | undefined => {
  const n = Number((s ?? "").trim());
  return Number.isInteger(n) && n >= 1888 && n <= 2200 ? n : undefined;
};

/** Œuvre recherchée : celle de la détection, ou celle choisie dans la fenêtre de recherche. */
export interface SearchWork {
  type: RemoteMediaType;
  id: number;
  title: string;
  /** « Animé, 2009, VO japonaise », pour une œuvre choisie à la main. */
  facts?: string;
}

/** Ce qui est demandé à OpenSubtitles pour un fichier. */
export interface SearchTarget {
  /** `null` : œuvre inconnue, la recherche se fait avec le nom du fichier. */
  work: SearchWork | null;
  season: number | null;
  episode: number | null;
}

/** Cible lue sur le fichier. L'œuvre ne compte que si le verdict de la base est sûr (`exact` ou `close`). */
export function targetOf(file: Pick<AppFile, "cleaned" | "remote_kind">): SearchTarget {
  const r = file.remote_kind;
  const sure = !!r && r.provider_id !== null && r.media_type !== null && (r.confidence === "exact" || r.confidence === "close");
  const se = parseSeasonEpisode(file.cleaned?.season_episode);
  // « E12 » seul : l'épisode est connu, la saison reste à indiquer.
  const alone = /^E(\d{1,4})/i.exec((file.cleaned?.season_episode ?? "").trim());
  return {
    work: sure ? { type: r.media_type!, id: r.provider_id!, title: r.title ?? "" } : null,
    season: se?.season ?? null,
    episode: se?.episode ?? (alone ? Number(alone[1]) : null),
  };
}

/** La recherche porte sur l'œuvre elle-même (et l'épisode, pour une série), pas sur le nom du fichier. */
export const isPrecise = (t: SearchTarget): boolean =>
  t.work !== null && (t.work.type === "movie" || (t.season !== null && t.episode !== null));

/**
 * Requête OpenSubtitles pour un fichier. Série : `parent_tmdb_id` + saison + épisode, seulement si les deux sont
 * connus. Sinon : nom de fichier + année, ou « titre SxxExx » si l'utilisateur a corrigé la saison ou l'épisode.
 */
export function buildSearchRequest(file: AppFile, languages: readonly string[], moviehash?: string | null, target: SearchTarget = targetOf(file)): SubtitleSearchRequest {
  const req: SubtitleSearchRequest = { languages: [...languages] };
  const { work, season, episode } = target;
  const numbered = season !== null && episode !== null;
  let filename = file.filename;

  if (work?.type === "movie") {
    req.tmdb_id = work.id;
    req.type = "movie";
  } else if (work && numbered) {
    req.parent_tmdb_id = work.id;
    req.season_number = season;
    req.episode_number = episode;
    req.type = "episode";
  } else {
    req.type = numbered ? "episode" : "all";
    const read = targetOf(file);
    const title = file.cleaned?.title?.trim();
    if (numbered && title && (read.season !== season || read.episode !== episode)) filename = `${title} ${episodeCode(season, episode)}`;
  }

  const year = toYear(file.cleaned?.year) ?? file.remote_kind?.year ?? undefined;
  if (year !== undefined) req.year = year;
  if (filename) req.filename = filename;
  if (moviehash && /^[0-9a-f]{16}$/i.test(moviehash)) req.moviehash = moviehash.toLowerCase();
  return req;
}

/** « S01E05 ». */
export const episodeCode = (season: number, episode: number): string =>
  `S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`;

// ── Tri, filtres, dédoublonnage ─────────────────────────────────────────────

/** Un seul résultat par `file_id` (le premier rencontré). */
export function dedupeResults(list: readonly SubtitleSearchResult[]): SubtitleSearchResult[] {
  const seen = new Set<number>();
  return list.filter((r) => (seen.has(r.file_id) ? false : (seen.add(r.file_id), true)));
}

const time = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
};

/**
 * Ordre de pertinence : hash identique, source de confiance, téléchargements (décroissant), date d'envoi
 * (la plus récente d'abord), puis `file_id` croissant (ordre stable et déterministe).
 */
export function compareResults(a: SubtitleSearchResult, b: SubtitleSearchResult): number {
  if (a.moviehash_match !== b.moviehash_match) return a.moviehash_match ? -1 : 1;
  if (a.from_trusted !== b.from_trusted) return a.from_trusted ? -1 : 1;
  if (a.download_count !== b.download_count) return b.download_count - a.download_count;
  const ta = time(a.upload_date), tb = time(b.upload_date);
  if (ta !== tb) return tb - ta;
  return a.file_id - b.file_id;
}

export const sortResults = (list: readonly SubtitleSearchResult[]): SubtitleSearchResult[] => [...list].sort(compareResults);

export interface ResultFilters {
  /** Code de langue, ou `"all"`. */
  language: string;
  hearingImpairedOnly: boolean;
  /** Masque `ai_translated` ET `machine_translated`. */
  hideMachineTranslated: boolean;
}

export const DEFAULT_FILTERS: Readonly<ResultFilters> = { language: "all", hearingImpairedOnly: false, hideMachineTranslated: false };

export function filterResults(list: readonly SubtitleSearchResult[], f: ResultFilters): SubtitleSearchResult[] {
  return list.filter((r) => {
    if (f.language !== "all" && r.language.toLowerCase() !== f.language.toLowerCase()) return false;
    if (f.hearingImpairedOnly && !r.hearing_impaired) return false;
    if (f.hideMachineTranslated && (r.ai_translated || r.machine_translated)) return false;
    return true;
  });
}

/** Dédoublonne, filtre, trie. */
export const prepareResults = (list: readonly SubtitleSearchResult[], f: ResultFilters): SubtitleSearchResult[] =>
  sortResults(filterResults(dedupeResults(list), f));

/** Langues présentes dans les résultats, dans l'ordre de préférence puis alphabétique. */
export function resultLanguages(list: readonly SubtitleSearchResult[], preferred: readonly string[]): string[] {
  const present = [...new Set(list.map((r) => r.language.toLowerCase()))];
  const rank = (l: string) => { const i = preferred.indexOf(l); return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
  return present.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

// ── Affichage ───────────────────────────────────────────────────────────────

export interface ResultFlag { key: string; label: string; tone: "default" | "success" | "warn" | "muted" }

/** Indicateurs du contrat, dans un ordre fixe. Un indicateur faux n'apparaît pas. */
export function flagsOf(r: SubtitleSearchResult): ResultFlag[] {
  const out: ResultFlag[] = [];
  if (r.moviehash_match) out.push({ key: "moviehash_match", label: "Même fichier", tone: "success" });
  if (r.from_trusted) out.push({ key: "from_trusted", label: "Source de confiance", tone: "success" });
  if (r.hd) out.push({ key: "hd", label: "HD", tone: "muted" });
  if (r.hearing_impaired) out.push({ key: "hearing_impaired", label: "Malentendants", tone: "default" });
  if (r.foreign_parts_only) out.push({ key: "foreign_parts_only", label: "Passages étrangers", tone: "default" });
  if (r.ai_translated) out.push({ key: "ai_translated", label: "Traduit par IA", tone: "warn" });
  if (r.machine_translated) out.push({ key: "machine_translated", label: "Traduction auto", tone: "warn" });
  return out;
}

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/** « 2 mai 2025 » ; chaîne d'origine si la date est illisible. */
export function formatUploadDate(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso || "—";
  const d = new Date(t);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

const NBSP = "\u00A0";

/** « 12 345 téléchargements » (espace insécable). */
export function formatDownloads(n: number): string {
  const v = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  return `${String(v).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)}${NBSP}téléchargement${v > 1 ? "s" : ""}`;
}

/** « 8,5 / 10 · 3 votes » ; « — » sans note ni vote. */
export function formatRating(ratings: number, votes: number): string {
  if (!(ratings > 0) && !(votes > 0)) return "—";
  const note = ratings > 0 ? `${ratings.toFixed(1).replace(".", ",")}${NBSP}/${NBSP}10` : "—";
  return votes > 0 ? `${note} · ${votes}${NBSP}vote${votes > 1 ? "s" : ""}` : note;
}

// ── Erreurs ─────────────────────────────────────────────────────────────────

/**
 * Le Rust renvoie une `String` (pas de code d'erreur typé) : le quota épuisé (406) se reconnaît à son libellé
 * (« Quota de téléchargements OpenSubtitles épuisé… »). ⚠ Dépend de ce texte (`OsError::QuotaExceeded`).
 */
export function isQuotaMessage(msg: string): boolean {
  return /quota/i.test(msg) && /épuisé/i.test(msg);
}

/** Instant de remise à zéro, si le message le donne (« … (remise à zéro : <date>). »). */
export function resetAtFromMessage(msg: string): string | null {
  const m = /remise à zéro\s*:\s*([^)]+)\)/i.exec(msg);
  return m ? m[1].trim() : null;
}
