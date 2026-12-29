// animeReleases.ts — animes de l'espace « Sorties », lus directement auprès d'AniList (sans clé ni compte).
//
// L'application les lit elle-même, avec la connexion de l'utilisateur : AniList refuse les adresses partagées de Cloudflare.
// Usage non commercial, 30 lectures par minute au plus : cinq semaines en demandent une dizaine, et la liste est gardée
// plusieurs heures (`ANIME_MAX_AGE_MS`, releases.svelte.ts).

import { ANILIST_URL } from "./releaseSheetModel";
import { dayKey, parseReleases, seasonMark, type Release } from "./releasesModel";

/** En dessous, un anime est trop confidentiel pour le calendrier (nombre de listes AniList). */
const MIN_POPULARITY = 2000;
const MAX_PAGES = 12;
const TIMEOUT_MS = 15_000;
const DAY_SECONDS = 24 * 60 * 60;

/** Noms AniList des plateformes accessibles en France. YouTube est écarté : le lien mène souvent à une bande-annonce. */
const PLATFORMS: Record<string, string> = {
  Crunchyroll: "Crunchyroll", "Animation Digital Network": "ADN", ADN: "ADN", Netflix: "Netflix", "Disney Plus": "Disney+",
  "Prime Video": "Prime Video", "Amazon Prime Video": "Prime Video",
};

const QUERY = `query ($from: Int, $to: Int, $page: Int) { Page(page: $page, perPage: 50) {
  pageInfo { hasNextPage }
  airingSchedules(airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) {
    airingAt episode
    media { id title { romaji english } coverImage { medium } popularity isAdult episodes externalLinks { site type } }
  }
} }`;

export interface Airing {
  airingAt: number;
  episode: number;
  media: {
    id: number;
    title: { romaji: string | null; english: string | null };
    coverImage: { medium: string | null } | null;
    popularity: number;
    isAdult: boolean;
    /** Nombre d'épisodes prévus ; souvent inconnu avant la fin. */
    episodes: number | null;
    externalLinks: { site: string; type: string }[] | null;
  };
}

/** Une sortie par anime et par jour : les épisodes diffusés le même jour sont réunis (« Épisodes 1-3 »). */
export function animeReleases(airings: readonly Airing[], days: readonly string[]): Release[] {
  const inside = new Set(days);
  const groups = new Map<string, { a: Airing; day: string; platforms: string[]; first: number; last: number }>();
  for (const a of airings) {
    const { media, episode } = a;
    const day = dayKey(a.airingAt * 1000);
    if (!inside.has(day) || media.isAdult || media.popularity < MIN_POPULARITY) continue;
    const links = (media.externalLinks ?? []).filter((l) => l.type === "STREAMING");
    const platforms = [...new Set(links.flatMap((l) => PLATFORMS[l.site] ?? []))];
    if (platforms.length === 0) continue;

    const key = `${media.id}|${day}`;
    const known = groups.get(key);
    if (known) {
      known.first = Math.min(known.first, episode);
      known.last = Math.max(known.last, episode);
    } else groups.set(key, { a, day, platforms, first: episode, last: episode });
  }
  const list = [...groups.values()].map(({ a: { airingAt, media }, day, platforms, first, last }) => ({
    id: `anime:${media.id}`, day, ts: airingAt, platforms, pop: media.popularity,
    title: media.title.english || media.title.romaji,
    detail: first === last ? `Épisode ${first}` : `Épisodes ${first}-${last}`,
    poster: media.coverImage?.medium,
    // Un épisode unique n'est ni un début ni une fin.
    mark: media.episodes === 1 ? undefined : seasonMark(first === 1, last === media.episodes),
  }));
  // Mêmes contrôles que la liste du Worker : affiche d'un serveur autorisé, titre présent.
  return parseReleases({ entries: list })!.entries;
}

async function readPage(from: number, to: number, page: number): Promise<{ airings: Airing[]; more: boolean }> {
  const res = await fetch(ANILIST_URL, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query: QUERY, variables: { from, to, page } }),
    signal: AbortSignal.timeout(TIMEOUT_MS), credentials: "omit", referrerPolicy: "no-referrer",
  });
  if (!res.ok) throw new Error(`AniList : HTTP ${res.status}`);
  const found = (await res.json() as { data?: { Page?: { pageInfo?: { hasNextPage?: boolean }; airingSchedules?: Airing[] } } }).data?.Page;
  if (!Array.isArray(found?.airingSchedules)) throw new Error("AniList : réponse inattendue");
  return { airings: found.airingSchedules, more: found.pageInfo?.hasNextPage === true };
}

/** Animes diffusés pendant `days` (jours consécutifs, heure de Paris). */
export async function fetchAnime(days: readonly string[]): Promise<Release[]> {
  // Un jour de marge de chaque côté pour le décalage horaire ; `animeReleases` ne garde que les jours demandés.
  const from = Date.parse(days[0]!) / 1000 - DAY_SECONDS;
  const to = Date.parse(days.at(-1)!) / 1000 + 2 * DAY_SECONDS;
  const airings: Airing[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { airings: found, more } = await readPage(from, to, page);
    airings.push(...found);
    if (!more) break;
  }
  return animeReleases(airings, days);
}
