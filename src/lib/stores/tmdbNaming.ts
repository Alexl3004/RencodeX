// tmdbNaming.ts — utilisation du verdict TMDB (`remote_kind`) dans le nom de sortie.
//
// Fonctions pures, sans store : le verdict stocké sur le fichier et les réglages arrivent en paramètres.
// Règles :
//  - réglage « Nom du fichier » : le titre / l'année viennent du nom source (comportement historique) ;
//    l'identifiant TMDB reste disponible pour `{tmdbid}` mais seulement si la confiance est « exacte » ;
//  - « TMDB (exacte) » : titre et année TMDB si la confiance est exacte ;
//  - « TMDB (exacte + proche) » : idem, la confiance « proche » est acceptée ;
//  - une confiance « ambiguë » / « aucun résultat », une base injoignable ou un verdict absent : AUCUN effet.

import type { CleanedName, LookupState, RemoteKindResult, TitleSource, TmdbNaming } from "./types";

export const TITLE_SOURCE_CHOICES: { value: TitleSource; label: string; hint: string }[] = [
  { value: "file", label: "Nom du fichier", hint: "Titre et année tirés du nom source (défaut)" },
  { value: "tmdb_exact", label: "TMDB · exacte", hint: "Titre et année TMDB si la correspondance est exacte" },
  { value: "tmdb_close", label: "TMDB · exacte + proche", hint: "Accepte aussi les correspondances proches" },
];

export const TITLE_SOURCES: readonly TitleSource[] = TITLE_SOURCE_CHOICES.map((c) => c.value);

export const isTitleSource = (v: unknown): v is TitleSource => TITLE_SOURCES.includes(v as TitleSource);

/**
 * Titre TMDB rendu compatible avec un nom de fichier : « Mission: Impossible » → « Mission - Impossible »,
 * `/` et `\` → espace, `< > " | ? *` retirés, espaces fusionnés, points / espaces de fin retirés.
 */
export function sanitizeTmdbTitle(raw: string): string {
  return raw
    .replace(/\s*:\s*/g, " - ")
    .replace(/[\\/]/g, " ")
    .replace(/[<>"|?*]/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/[\s.]+$/, "")
    .trim();
}

function validId(id: number | null | undefined): number | null {
  return typeof id === "number" && Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Ce que le verdict TMDB apporte au nom. `null` = rien (réglage « Nom du fichier » sans identifiant exploitable,
 * verdict absent, base injoignable, confiance insuffisante).
 */
export function tmdbNamingOf(
  remote: RemoteKindResult | null | undefined,
  state: LookupState | null | undefined,
  source: TitleSource,
): TmdbNaming | null {
  if (!remote || state === "unreachable") return null;
  const accepted = remote.confidence === "exact" || (source === "tmdb_close" && remote.confidence === "close");
  if (!accepted) return null;
  const id = validId(remote.provider_id);
  const mediaType = remote.media_type === "movie" || remote.media_type === "tv" ? remote.media_type : null;
  if (source === "file") return id === null ? null : { title: null, year: null, id, mediaType };
  const title = sanitizeTmdbTitle(remote.title ?? "");
  if (!title && id === null) return null;
  return { title: title || null, year: remote.year ?? null, id, mediaType };
}

/**
 * `cleaned` dont l'année VIDE est complétée par celle de TMDB, quel que soit le réglage « Source du titre » (le titre
 * reste celui du fichier). Fiche exacte ou proche seulement : une fiche ambiguë peut désigner une autre œuvre du même
 * nom. Une année déjà tirée du nom source n'est jamais remplacée. Même objet rendu sinon.
 */
export function withTmdbYear(
  cleaned: CleanedName,
  remote: RemoteKindResult | null | undefined,
  state: LookupState | null | undefined,
): CleanedName {
  if (cleaned.year.trim() || !remote || state === "unreachable") return cleaned;
  if (remote.confidence !== "exact" && remote.confidence !== "close") return cleaned;
  const y = remote.year;
  if (typeof y !== "number" || !Number.isInteger(y) || y < 1800 || y > 2200) return cleaned;
  return { ...cleaned, year: String(y) };
}

/** `cleaned` dont le titre (et l'année) sont remplacés par ceux de TMDB quand ils existent ; sinon le même objet. */
export function applyTmdbToCleaned(cleaned: CleanedName, tmdb: TmdbNaming | null | undefined): CleanedName {
  if (!tmdb || !tmdb.title) return cleaned;
  return { ...cleaned, title: tmdb.title, year: tmdb.year ? String(tmdb.year) : cleaned.year };
}

/** Valeur du tag `{tmdbid}` : « {tmdb-129} » (convention Jellyfin / Plex), vide sans identifiant. */
export function tmdbIdTag(tmdb: TmdbNaming | null | undefined): string {
  return tmdb && tmdb.id !== null ? `{tmdb-${tmdb.id}}` : "";
}
