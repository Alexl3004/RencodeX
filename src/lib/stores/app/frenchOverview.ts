// frenchOverview.ts — résumé français d'un anime du calendrier, lu chez TMDB (AniList n'en a qu'en anglais).
//
// L'œuvre est cherchée par son titre japonais d'origine, avec la commande de « Choisir l'œuvre » (clé TMDB de
// l'utilisateur). Un résumé n'est gardé que si l'œuvre est la bonne à coup sûr : même titre d'origine, animation, et
// année cohérente. Dans le doute, `null` : la fiche garde le résumé d'AniList.

import { invoke } from "@tauri-apps/api/core";
import { isTmdbPreview, type TmdbPreview } from "#lib/stores/files/remoteKind";
import type { RemoteMediaType } from "#lib/stores/types";

/** Au-delà, la fiche s'affiche avec le résumé d'AniList. */
const TIMEOUT_MS = 5_000;

/** Ce qu'AniList sait de l'œuvre, pour la retrouver chez TMDB. */
export interface AnimeWork {
  /** Titre dans la langue d'origine. */
  native: string;
  /** Année de la première diffusion de CETTE saison. */
  year: number | null;
  movie: boolean;
}

export type TmdbSearch = (title: string, mediaType: RemoteMediaType) => Promise<readonly TmdbPreview[]>;

/** Marques de saison en fin de titre : « 第2期 », « シーズン2 », « 2クール », « Season2 », « -Second Season- », « II ». */
const SEASON = new RegExp(
  String.raw`\s*(?:第?\s*(?:\d+|[一二三四五六七八九十]+)\s*(?:期|クール|シーズン)|シーズン\s*\d+|season\s*\d+|-?\s*(?:\d+(?:st|nd|rd|th)|second|third|fourth|fifth|final)\s+season\s*-?|(?<![A-Za-z])(?:II|III|IV|V))\s*(?:「[^」]*」)?$`,
  "i",
);

/** Titre de l'œuvre entière, sans saison ni année entre parenthèses. TMDB range toutes les saisons sous la même œuvre. */
export function wholeWork(native: string): { title: string; laterSeason: boolean } {
  let title = native.normalize("NFKC").trim().replace(/\s*\(\d{4}\)$/, "");
  let laterSeason = false;
  for (let cut = title.replace(SEASON, "").trim(); cut && cut !== title; cut = title.replace(SEASON, "").trim()) {
    title = cut;
    laterSeason = true;
  }
  return { title, laterSeason };
}

const bare = (s: string): string => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** L'œuvre de TMDB qui est sûrement celle-ci ; `null` si aucune, ou si plusieurs conviennent. */
export function sameWork(work: AnimeWork, found: readonly TmdbPreview[]): TmdbPreview | null {
  const { title, laterSeason } = wholeWork(work.native);
  const wanted = [bare(title), bare(work.native)].filter(Boolean);
  const { year } = work;
  if (year === null) return null;
  const same = found.filter(({ remote, original_title }) => {
    if (!remote.is_animation || remote.year === null || !wanted.includes(bare(original_title))) return false;
    // Une suite est forcément plus récente que l'œuvre ; sinon, un an d'écart au plus (avant-première, fuseau) : un
    // remake porte souvent le même titre que l'original.
    return laterSeason ? remote.year <= year : Math.abs(remote.year - year) <= 1;
  });
  return same.length === 1 ? same[0]! : null;
}

const tauriSearch: TmdbSearch = async (title, mediaType) => {
  const found: unknown = await invoke("search_tmdb", { title, year: null, mediaType });
  return Array.isArray(found) ? found.filter(isTmdbPreview) : [];
};

/** Résumé français de l'œuvre, ou `null` : pas de clé, TMDB muet, œuvre incertaine ou non traduite. */
export async function frenchOverview(work: AnimeWork, search: TmdbSearch = tauriSearch, timeoutMs = TIMEOUT_MS): Promise<string | null> {
  const { title } = wholeWork(work.native);
  if (!title || work.year === null) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<readonly TmdbPreview[]>((done) => { timer = setTimeout(() => done([]), timeoutMs); });
  try {
    return sameWork(work, await Promise.race([search(title, work.movie ? "movie" : "tv"), late]))?.overview.trim() || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
