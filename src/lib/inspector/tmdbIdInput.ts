// tmdbIdInput.ts — saisie d'un identifiant TMDB (« Identifier par ID » de l'onglet Détection). Pur : aucune dépendance.
//
// Formes acceptées : « 1429 », « tv/1429 », « movie/129 », une adresse de fiche TMDB
// (« https://www.themoviedb.org/tv/1429-shingeki-no-kyojin », avec ou sans langue / saison en suffixe).
// L'adresse (ou le préfixe tv/ movie/) donne aussi le type d'œuvre ; un nombre seul le laisse à choisir (`mediaType: null`).

import type { RemoteMediaType } from "#lib/stores/types";

export interface ParsedTmdbId {
  id: number;
  /** Type lu dans l'adresse ; `null` pour un nombre seul. */
  mediaType: RemoteMediaType | null;
}

/** Identifiants TMDB : entiers positifs ; au-delà de 10 chiffres, ce n'est plus un identifiant. */
const MAX_DIGITS = 10;

const BARE_RE = /^#?(\d{1,10})$/;
const PATH_RE = /(?:^|\/)(tv|movie)\/(\d{1,10})(?=$|[-/?#])/i;

export function parseTmdbIdInput(raw: string): ParsedTmdbId | null {
  const s = raw.trim();
  if (s === "") return null;

  const bare = BARE_RE.exec(s);
  if (bare) return toResult(bare[1], null);

  // Adresse : on n'accepte que themoviedb.org ; « tv/123 » et « movie/123 » nus restent permis.
  const url = /^https?:\/\//i.test(s);
  if (url && !/^https?:\/\/(?:www\.)?themoviedb\.org(?:[/?#]|$)/i.test(s)) return null;
  const m = PATH_RE.exec(url ? s.replace(/^https?:\/\/[^/]+/i, "") : s);
  if (!m) return null;
  return toResult(m[2], m[1].toLowerCase() === "tv" ? "tv" : "movie");
}

function toResult(digits: string, mediaType: RemoteMediaType | null): ParsedTmdbId | null {
  if (digits.length > MAX_DIGITS) return null;
  const id = Number(digits);
  return Number.isSafeInteger(id) && id > 0 ? { id, mediaType } : null;
}

export const TMDB_ID_PLACEHOLDER = "ID ou lien TMDB (ex. 1429)";
export const TMDB_ID_INVALID_TEXT = "Saisissez un identifiant (chiffres) ou un lien themoviedb.org";
