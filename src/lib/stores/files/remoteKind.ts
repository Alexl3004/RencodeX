/**
 * Verdict de la base de métadonnées (phase 2) : constantes et garde de type, sans logique de décision.
 *
 * Les listes ci-dessous sont comparées à `shared/remote_kind_contract.json`, lu aussi par
 * `src-tauri/tests/tests_remote_kind_contract.rs` : ajouter une valeur d'un seul côté fait échouer
 * les deux suites. Aucune dépendance Svelte / Tauri.
 */
import type {
  DetectionSource, LookupState, RemoteConfidence, RemoteKindResult, RemoteMediaType, KindLookup,
} from "../types";

export const DETECTION_SOURCES: readonly DetectionSource[] = ["override", "remote", "heuristic"];
export const LOOKUP_STATES: readonly LookupState[] = ["disabled", "pending", "resolved", "unreachable"];
export const REMOTE_CONFIDENCES: readonly RemoteConfidence[] = ["exact", "close", "ambiguous", "none"];
export const REMOTE_MEDIA_TYPES: readonly RemoteMediaType[] = ["movie", "tv"];

/** Clés EXACTES d'un `RemoteKindResult` (ordre = ordre de `models.rs`). */
export const REMOTE_KIND_KEYS = [
  "provider", "provider_id", "media_type", "title", "year", "is_animation", "original_language",
  "origin_country", "confidence", "from_cache", "fetched_at", "stale",
] as const;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const orNull = (v: unknown, ok: (x: unknown) => boolean): boolean => v === null || ok(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const oneOf = (list: readonly string[]) => (v: unknown): boolean => isStr(v) && list.includes(v);

/**
 * Valide un objet reçu du backend (événement, session reprise). Strict : clés exactes, types exacts.
 * Un verdict invalide doit être ignoré (heuristique conservée) plutôt que corrompre un fichier.
 */
export function isRemoteKindResult(v: unknown): v is RemoteKindResult {
  if (!isObj(v)) return false;
  const keys = Object.keys(v);
  if (keys.length !== REMOTE_KIND_KEYS.length || !REMOTE_KIND_KEYS.every((k) => k in v)) return false;
  return (
    isStr(v.provider) &&
    orNull(v.provider_id, isNum) &&
    orNull(v.media_type, oneOf(REMOTE_MEDIA_TYPES)) &&
    isStr(v.title) &&
    orNull(v.year, isNum) &&
    isBool(v.is_animation) &&
    orNull(v.original_language, isStr) &&
    Array.isArray(v.origin_country) && v.origin_country.every(isStr) &&
    oneOf(REMOTE_CONFIDENCES)(v.confidence) &&
    isBool(v.from_cache) &&
    orNull(v.fetched_at, isStr) &&
    isBool(v.stale)
  );
}

export function isKindLookup(v: unknown): v is KindLookup {
  if (!isObj(v) || Object.keys(v).length !== 2) return false;
  return oneOf(LOOKUP_STATES)(v.state) && (v.remote === null || isRemoteKindResult(v.remote));
}

/**
 * Aperçu d'une fiche TMDB (commandes `preview_tmdb_id` et `search_tmdb`), montré avant de valider
 * l'œuvre. `remote` est le verdict « exact » à ranger sur les fichiers après confirmation.
 * Miroir de `TmdbPreview` (commands/metadata_lookup.rs). Hors contrat partagé : jamais stocké sur un fichier.
 */
export interface TmdbPreview {
  remote: RemoteKindResult;
  original_title: string;
  overview: string;
  /** Adresse de l'affiche (CDN d'images TMDB) ; `null` si la fiche n'en a pas. */
  poster_url: string | null;
  /** Genres en français ; vide dans les résultats d'une recherche. */
  genres?: string[];
  /** Saisons / épisodes (séries seulement ; absents des résultats d'une recherche). */
  seasons: number | null;
  episodes: number | null;
}

const TMDB_POSTER_PREFIX = "https://image.tmdb.org/";

export function isTmdbPreview(v: unknown): v is TmdbPreview {
  if (!isObj(v)) return false;
  return (
    isRemoteKindResult(v.remote) &&
    isStr(v.original_title) &&
    isStr(v.overview) &&
    orNull(v.poster_url, (u) => isStr(u) && u.startsWith(TMDB_POSTER_PREFIX)) &&
    (v.genres === undefined || (Array.isArray(v.genres) && v.genres.every(isStr))) &&
    orNull(v.seasons, isNum) &&
    orNull(v.episodes, isNum)
  );
}
