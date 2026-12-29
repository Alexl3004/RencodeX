// Lecture des sorties du calendrier : AniList (animes) et TMDB (séries, films).
// Chaque lecteur renvoie une liste de sorties (forme décrite dans calendar.js) ou lève une erreur : l'appelant
// garde alors les données du passage précédent.

import { addDays, dayKey } from "./calendar.js";

const REGION = "FR";
const USER_AGENT = "release-calendar-worker";

// L'offre gratuite de Cloudflare autorise 50 requêtes par passage.
const SERIES_PER_RUN = 26;
/** Les séries sont lues en deux moitiés, une heure sur deux : une seule ne remplit pas 5 semaines. */
const SERIES_PARTS = 2;
const MAX_MOVIES = 28;
/** Une saison détaillée pèse lourd (équipe, invités) : quelques-unes par passage, à tour de rôle. */
const SEASONS_PER_RUN = 12;
const MAX_ANILIST_PAGES = 12;
const MAX_TITLE_LOOKUPS = 8;
/** En dessous, un anime est trop confidentiel pour le planning (nombre de listes AniList). */
const MIN_ANIME_POPULARITY = 2000;

// ── AniList ─────────────────────────────────────────────────────────────────

/** Noms AniList des plateformes accessibles en France. YouTube est écarté : le lien mène souvent à une bande-annonce. */
const ANIME_PLATFORMS = new Map([
  ["Crunchyroll", "Crunchyroll"],
  ["Animation Digital Network", "ADN"],
  ["ADN", "ADN"],
  ["Netflix", "Netflix"],
  ["Disney Plus", "Disney+"],
  ["Prime Video", "Prime Video"],
  ["Amazon Prime Video", "Prime Video"],
]);

const ANILIST_QUERY = `query ($from: Int, $to: Int, $page: Int) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    airingSchedules(airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) {
      airingAt episode
      media { id title { romaji english } coverImage { medium } popularity isAdult externalLinks { site type } }
    }
  }
}`;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function readAnilistPage(from, to, page, attempts = 3) {
  const res = await fetch("https://graphql.anilist.co", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": USER_AGENT },
    body: JSON.stringify({ query: ANILIST_QUERY, variables: { from, to, page } }),
  });
  // AniList limite à 30 requêtes par minute et par adresse, or celles de Cloudflare sont partagées. Attendre ne coûte
  // pas de temps de calcul.
  if (res.status === 429 && attempts > 1) {
    await pause(Math.min(Number(res.headers.get("Retry-After")) || 30, 65) * 1000);
    return readAnilistPage(from, to, page, attempts - 1);
  }
  if (!res.ok) {
    // La raison est dans la réponse : API suspendue, ou page de blocage de l'hébergeur (HTML).
    const reason = (await res.text().catch(() => "")).replace(/<[^>]*>|\s+/g, " ").replace(/ +/g, " ").trim().slice(0, 200);
    throw new Error(`AniList : HTTP ${res.status} ${reason}`.trim());
  }
  const body = await res.json();
  if (!body.data?.Page) throw new Error(`AniList : ${body.errors?.[0]?.message ?? "réponse illisible"}`);
  return body.data.Page;
}

/** Regroupe les épisodes d'un même anime diffusés le même jour (« Ép. 1 à 3 »). */
export function animeEntries(schedules, days) {
  const byShowAndDay = new Map();
  for (const { airingAt, episode, media } of schedules) {
    const day = dayKey(airingAt * 1000);
    if (!days.includes(day) || media.isAdult || media.popularity < MIN_ANIME_POPULARITY) continue;
    const platforms = [...new Set(
      media.externalLinks.filter((l) => l.type === "STREAMING" && ANIME_PLATFORMS.has(l.site)).map((l) => ANIME_PLATFORMS.get(l.site)),
    )];
    if (!platforms.length) continue;

    const key = `${media.id}|${day}`;
    const known = byShowAndDay.get(key);
    if (known) {
      known.first = Math.min(known.first, episode);
      known.last = Math.max(known.last, episode);
      continue;
    }
    byShowAndDay.set(key, { media, day, platforms, ts: airingAt, first: episode, last: episode });
  }
  return [...byShowAndDay.values()].map(({ media, day, platforms, ts, first, last }) => ({
    id: `anime:${media.id}`,
    source: "anime",
    day,
    ts,
    title: media.title.english || media.title.romaji,
    detail: first === last ? `Épisode ${first}` : `Épisodes ${first}-${last}`,
    platforms,
    pop: media.popularity,
    poster: media.coverImage?.medium,
  }));
}

export async function readAnime(days) {
  // Marge d'un jour de chaque côté pour le décalage horaire ; `animeEntries` ne garde que les jours demandés, à l'heure de Paris.
  const from = Date.parse(addDays(days[0], -1)) / 1000;
  const to = Date.parse(addDays(days.at(-1), 2)) / 1000;
  const schedules = [];
  for (let page = 1; page <= MAX_ANILIST_PAGES; page++) {
    const result = await readAnilistPage(from, to, page);
    schedules.push(...result.airingSchedules);
    if (!result.pageInfo.hasNextPage) break;
  }
  return animeEntries(schedules, days);
}

// ── TMDB ────────────────────────────────────────────────────────────────────

/** `provider` : identifiant du catalogue français ; `networks` : chaînes d'origine de la même plateforme. */
export const PLATFORMS = [
  { name: "Netflix", provider: 8, networks: [213] },
  { name: "Prime Video", provider: 119, networks: [1024] },
  { name: "Disney+", provider: 337, networks: [2739] },
  { name: "Apple TV+", provider: 350, networks: [2552] },
  { name: "HBO Max", provider: 1899, networks: [3186] },
  { name: "Canal+", provider: 381, networks: [285] },
  { name: "Paramount+", provider: 531, networks: [4330] },
];

const ANIMATION = 16;
/** Programmes quotidiens : jeunesse, informations, téléréalité, feuilletons, débats. */
const SKIPPED_GENRES = [10762, 10763, 10764, 10766, 10767];
/** En dessous, une série installée est trop confidentielle (feuilleton quotidien mal classé, le plus souvent). */
const MIN_SERIES_VOTES = 10;
/** Une nouveauté n'a pas encore de votes : elle échappe au seuil pendant ce délai. */
const NEW_SERIES_DAYS = 90;
/** Un film sans plateforme connue n'est annoncé que s'il a déjà un public (sortie en salle, le plus souvent). */
const MIN_VOD_VOTES = 20;

/** Affiche affichée par l'application (onglet Sorties) ; `undefined` quand la fiche n'en a pas. */
const posterUrl = (item) => (item.poster_path ? `https://image.tmdb.org/t/p/w92${item.poster_path}` : undefined);

/** Les messages d'erreur ne contiennent jamais l'URL : elle porte la clé. */
export async function tmdb(key, path, params = {}) {
  const clean = (key ?? "").trim();
  if (!clean) throw new Error("TMDB : le secret TMDB_API_KEY est vide");
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, String(value));
  const headers = { Accept: "application/json", "User-Agent": USER_AGENT };
  // TMDB fournit une clé courte et un jeton long (« eyJ… ») : les deux sont acceptés.
  if (clean.startsWith("eyJ")) headers.Authorization = `Bearer ${clean}`;
  else url.searchParams.set("api_key", clean);

  const res = await fetch(url, { headers });
  if (res.status === 404) return null;
  if (res.status === 401) throw new Error("TMDB : clé refusée");
  if (!res.ok) throw new Error(`TMDB : HTTP ${res.status} sur ${path}`);
  return res.json();
}

/** Anime japonais : déjà couvert par AniList, avec l'heure exacte. */
const isAnime = (r) => r.original_language === "ja" && r.genre_ids.includes(ANIMATION);

/** Interroge le catalogue de chaque plateforme, puis `extra`, et réunit les résultats par identifiant. */
async function discover(key, kind, params, extra) {
  const base = { language: "fr-FR", sort_by: "popularity.desc", include_adult: false, ...params };
  const pages = await Promise.all([
    ...PLATFORMS.map(async (p) => ({
      platform: p.name,
      page: await tmdb(key, `/discover/${kind}`, {
        ...base, watch_region: REGION, with_watch_providers: p.provider, with_watch_monetization_types: "flatrate|free|ads",
      }),
    })),
    tmdb(key, `/discover/${kind}`, { ...base, ...extra }).then((page) => ({ platform: null, page })),
  ]);

  const found = new Map();
  for (const { platform, page } of pages) {
    for (const r of page?.results ?? []) {
      if (isAnime(r) || r.genre_ids.some((g) => SKIPPED_GENRES.includes(g))) continue;
      const item = found.get(r.id) ?? { ...r, platforms: [] };
      if (platform) item.platforms.push(platform);
      found.set(r.id, item);
    }
  }
  return [...found.values()].sort((a, b) => b.popularity - a.popularity);
}

const isReadable = (title) => /\p{Script=Latin}/u.test(title) || !/\p{L}/u.test(title);

/** Sans traduction française, TMDB renvoie le titre d'origine (« 캐치! 티니핑 ») : on prend alors le titre anglais. */
async function withReadableTitles(key, kind, items) {
  const field = kind === "tv" ? "name" : "title";
  let lookups = 0;
  const titled = await Promise.all(items.map(async (item) => {
    if (isReadable(item[field])) return item;
    if (lookups++ >= MAX_TITLE_LOOKUPS) return null;
    const english = await tmdb(key, `/${kind}/${item.id}`, { language: "en-US" });
    return english && isReadable(english[field]) ? { ...item, [field]: english[field] } : null;
  }));
  return titled.filter(Boolean);
}

const isKnownSeries = (item, days) =>
  item.vote_count >= MIN_SERIES_VOTES || item.first_air_date >= addDays(days[0], -NEW_SERIES_DAYS);

/** Fiche d'une série : de quoi reconstruire ses sorties sans relire TMDB. `null` sans plateforme connue. */
export function seriesShow(item, details) {
  const own = PLATFORMS.filter((p) => details.networks?.some((n) => p.networks.includes(n.id))).map((p) => p.name);
  const platforms = item.platforms.length ? item.platforms : own;
  if (!platforms.length) return null;
  const episodes = [details.last_episode_to_air, details.next_episode_to_air]
    .filter((e) => e?.air_date)
    .map((e) => [e.air_date, e.season_number, e.episode_number]);
  if (!episodes.length) return null;
  return { id: item.id, title: item.name, platforms, pop: item.popularity, poster: posterUrl(item), season: episodes.at(-1)[1], episodes };
}

/** `seasons` : { idSérie: { season, count, episodes } }, lues à tour de rôle par `readSeasons`. */
export function seriesEntries(shows, seasons, days) {
  const inside = new Set(days);
  return shows.flatMap((show) => {
    const detail = seasons[show.id];
    const byDay = new Map();
    const seen = new Set();
    for (const [day, season, episode] of [...(detail?.episodes ?? []), ...show.episodes]) {
      const code = `${season}x${episode}`;
      if (seen.has(code) || !inside.has(day)) continue;
      seen.add(code);
      const group = byDay.get(day);
      if (!group) byDay.set(day, { season, first: episode, last: episode });
      else if (group.season === season) {
        group.first = Math.min(group.first, episode);
        group.last = Math.max(group.last, episode);
      }
    }
    return [...byDay].map(([day, { season, first, last }]) => {
      const whole = first === 1 && last > 1 && detail?.season === season && detail.count === last;
      const label = whole ? "intégrale" : first === last ? `Épisode ${first}` : `Épisodes ${first}-${last}`;
      return { id: `series:${show.id}`, source: "series", day, title: show.title, detail: `Saison ${season} · ${label}`, platforms: show.platforms, pop: show.pop, poster: show.poster };
    });
  });
}

/** Séries populaires du calendrier, avec leur dernier et leur prochain épisode. `known` : fiches déjà lues, dont l'autre moitié est gardée. */
export async function readShows(days, key, known, hour) {
  const part = hour % SERIES_PARTS;
  const found = await discover(key, "tv",
    { "air_date.gte": days[0], "air_date.lte": days.at(-1) },
    // Les nouveautés ne sont dans aucun catalogue avant leur sortie : on les trouve par leur chaîne d'origine.
    { with_networks: PLATFORMS.flatMap((p) => p.networks).join("|") });
  const top = await withReadableTitles(key, "tv", found.filter((item) => isKnownSeries(item, days)).slice(part * SERIES_PER_RUN, (part + 1) * SERIES_PER_RUN));
  const details = await Promise.all(
    top.map(async (item) => ({ item, details: await tmdb(key, `/tv/${item.id}`, { language: "fr-FR" }) })),
  );
  const fresh = details.map((d) => d.details && seriesShow(d.item, d.details)).filter(Boolean).map((show) => ({ ...show, part }));
  const ids = new Set(fresh.map((show) => show.id));
  return [...known.filter((show) => show.part !== part && !ids.has(show.id)), ...fresh];
}

/**
 * Complète `seasons` avec les dates de quelques saisons : d'abord celles qui manquent, puis les plus anciennes.
 * TMDB ne donne sinon que le prochain épisode, et le calendrier resterait vide au-delà.
 */
export async function readSeasons(shows, seasons, key, now) {
  const kept = Object.fromEntries(shows.filter((s) => seasons[s.id]?.season === s.season).map((s) => [s.id, seasons[s.id]]));
  const next = [...shows].sort((a, b) => (kept[a.id]?.at ?? 0) - (kept[b.id]?.at ?? 0)).slice(0, SEASONS_PER_RUN);
  await Promise.all(next.map(async (show) => {
    const body = await tmdb(key, `/tv/${show.id}/season/${show.season}`);
    const episodes = (body?.episodes ?? []).filter((e) => e.air_date).map((e) => [e.air_date, e.season_number, e.episode_number]);
    kept[show.id] = { season: show.season, count: body?.episodes?.length ?? 0, episodes, at: now };
  }));
  return kept;
}

const DIGITAL = 4;

export function movieEntries(item, releaseDates, days) {
  const french = releaseDates.results?.find((r) => r.iso_3166_1 === REGION)?.release_dates ?? [];
  const release = french.find((r) => r.type === DIGITAL && days.includes(r.release_date.slice(0, 10)));
  if (!release) return [];
  // La note nomme souvent la plateforme de CETTE sortie. Elle passe avant le catalogue, qui donne les plateformes
  // où le film est déjà : « Soul », sur Disney+ depuis 2020, arrive sur Netflix en 2027.
  const noted = PLATFORMS.filter((p) => release.note?.toLowerCase().includes(p.name.toLowerCase())).map((p) => p.name);
  const platforms = noted.length ? noted : item.platforms;
  if (!platforms.length && item.vote_count < MIN_VOD_VOTES) return [];
  return [{
    id: `movies:${item.id}`,
    source: "movies",
    day: release.release_date.slice(0, 10),
    title: item.title,
    detail: platforms.length ? "Film" : "Film · sortie numérique (VOD)",
    platforms,
    pop: item.popularity,
    poster: posterUrl(item),
  }];
}

export async function readMovies(days, key) {
  const found = await discover(key, "movie", {
    region: REGION, with_release_type: DIGITAL, "release_date.gte": days[0], "release_date.lte": days.at(-1),
  });
  const top = await withReadableTitles(key, "movie", found.slice(0, MAX_MOVIES));
  const dates = await Promise.all(
    top.map(async (item) => ({ item, dates: await tmdb(key, `/movie/${item.id}/release_dates`) })),
  );
  return dates.flatMap((d) => (d.dates ? movieEntries(d.item, d.dates, days) : []));
}

// ── Fiches (séries et films) ─────────────────────────────────────────────────

const image = (path, size) => (path ? `https://image.tmdb.org/t/p/${size}${path}` : null);
const names = (people, max) => (people ?? []).map((p) => p.name).slice(0, max);
const STATUS = {
  "Returning Series": "En cours", Ended: "Terminée", Canceled: "Annulée", "In Production": "En production", Planned: "Prévue", Pilot: "Pilote",
};
/** « Épisode 5 » n'est pas un titre : TMDB le met quand il n'en connaît pas. */
const realName = (name) => (name && !/^(épisode|episode|saison|season) \d+$/i.test(name) ? name : "");

/** Saison et épisode d'une sortie, lus dans « Saison 2 · Épisode 10 ». Plusieurs épisodes le même jour : la saison seule. */
export function episodeOf(detail) {
  const season = /Saison (\d+)/.exec(detail)?.[1];
  const episode = /Épisode (\d+)/.exec(detail)?.[1];
  return season ? { season, episode, path: `season/${season}${episode ? `/episode/${episode}` : ""}` } : null;
}

/** Réponse de TMDB, réduite à ce que la fiche de l'application affiche. */
export function titleDetails(item, kind, episode) {
  const movie = kind === "movies";
  const ep = episode && item[episode.path];
  const trailer = item.videos?.results?.find((v) => v.site === "YouTube" && v.type === "Trailer");
  return {
    overview: item.overview ?? "",
    year: (item.release_date || item.first_air_date || "").slice(0, 4),
    seasons: item.number_of_seasons ?? null,
    minutes: ep?.runtime || item.runtime || item.episode_run_time?.[0] || item.last_episode_to_air?.runtime || null,
    // Trop peu de votes : une note ne voudrait rien dire.
    score: item.vote_count >= 10 ? Math.round(item.vote_average * 10) / 10 : null,
    genres: (item.genres ?? []).map((g) => g.name),
    by: movie ? names(item.credits?.crew?.filter((c) => c.job === "Director"), 2) : names(item.created_by, 2),
    cast: names(item.credits?.cast, 4),
    status: STATUS[item.status] ?? "",
    trailer: trailer?.key ?? null,
    banner: image(item.backdrop_path, "w1280"),
    poster: image(item.poster_path, "w342"),
    episode: ep ? { name: realName(ep.name), overview: ep.overview ?? "", still: image(ep.still_path, "w300") } : null,
  };
}

/** Fiche d'une sortie du calendrier. `null` : TMDB ne connaît plus ce titre. */
export async function readTitle(entry, key) {
  const [kind, id] = entry.id.split(":");
  const episode = kind === "series" ? episodeOf(entry.detail) : null;
  const item = await tmdb(key, `/${kind === "movies" ? "movie" : "tv"}/${id}`, {
    language: "fr-FR",
    include_video_language: "fr,en",
    append_to_response: ["videos", "credits", episode?.path].filter(Boolean).join(","),
  });
  return item && titleDetails(item, kind, episode);
}
