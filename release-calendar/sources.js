// Lecture des séries et des films du calendrier, chez TMDB.
// Les animes ne sont pas lus ici : l'application les lit chez AniList, qui refuse les adresses partagées de
// Cloudflare, puis les envoie au Worker (`receiveAnime`, worker.js).
// Chaque lecteur renvoie une liste de sorties (forme décrite dans calendar.js) ou lève une erreur : l'appelant
// garde alors les données du passage précédent.

import { addDays } from "./calendar.js";

const REGION = "FR";
const USER_AGENT = "release-calendar-worker";

// L'offre gratuite de Cloudflare autorise 50 requêtes par passage.
const SERIES_PER_RUN = 26;
/** Les séries sont lues en deux moitiés, une heure sur deux : une seule ne remplit pas 5 semaines. */
const SERIES_PARTS = 2;
const MAX_MOVIES = 28;
/** Une saison détaillée pèse lourd (équipe, invités) : quelques-unes par passage, à tour de rôle. */
const SEASONS_PER_RUN = 12;
const MAX_TITLE_LOOKUPS = 8;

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

/** Anime japonais : envoyé par l'application. */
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

/** Épisodes datés de TMDB, réduits à [jour, saison, numéro, 1 si c'est le dernier de la saison]. */
const episodeList = (episodes) => (episodes ?? []).filter((e) => e?.air_date)
  .map((e) => [e.air_date, e.season_number, e.episode_number, ...(e.episode_type === "finale" ? [1] : [])]);

/** Une sortie par jour : les épisodes du même jour sont réunis. `episodes` : [jour, saison, numéro, dernier ?]. */
function dailyEpisodes(episodes, days) {
  const inside = new Set(days);
  const seen = new Set();
  const byDay = new Map();
  for (const [day, season, episode, finale] of episodes) {
    const code = `${season}x${episode}`;
    if (seen.has(code) || !inside.has(day)) continue;
    seen.add(code);
    const group = byDay.get(day);
    if (!group) byDay.set(day, { day, season, first: episode, last: episode, finale: Boolean(finale) });
    else if (group.season === season) {
      group.first = Math.min(group.first, episode);
      group.last = Math.max(group.last, episode);
      group.finale ||= Boolean(finale);
    }
  }
  return [...byDay.values()];
}

const episodeLabel = ({ first, last }) => (first === last ? `Épisode ${first}` : `Épisodes ${first}-${last}`);
/** Début ou fin de saison, lu par l'application ; « all » : saison entière le même jour. */
const seasonMark = ({ first, finale }) => (first === 1 && finale ? "all" : first === 1 ? "start" : finale ? "end" : undefined);

/** Fiche d'une série : de quoi reconstruire ses sorties sans relire TMDB. `null` sans plateforme connue. */
export function seriesShow(item, details) {
  const own = PLATFORMS.filter((p) => details.networks?.some((n) => p.networks.includes(n.id))).map((p) => p.name);
  const platforms = item.platforms.length ? item.platforms : own;
  if (!platforms.length) return null;
  const episodes = episodeList([details.last_episode_to_air, details.next_episode_to_air]);
  if (!episodes.length) return null;
  return { id: item.id, title: item.name, platforms, pop: item.popularity, poster: posterUrl(item), season: episodes.at(-1)[1], episodes };
}

/** `seasons` : { idSérie: { season, count, episodes } }, lues à tour de rôle par `readSeasons`. */
export function seriesEntries(shows, seasons, days) {
  return shows.flatMap((show) => {
    const detail = seasons[show.id];
    return dailyEpisodes([...(detail?.episodes ?? []), ...show.episodes], days).map((group) => {
      const { day, season, first, last } = group;
      const whole = first === 1 && last > 1 && detail?.season === season && detail.count === last;
      return {
        id: `series:${show.id}`, source: "series", day, title: show.title, detail: `Saison ${season} · ${whole ? "intégrale" : episodeLabel(group)}`,
        platforms: show.platforms, pop: show.pop, poster: show.poster, mark: whole ? "all" : seasonMark(group),
      };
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
    kept[show.id] = { season: show.season, count: body?.episodes?.length ?? 0, episodes: episodeList(body?.episodes), at: now };
  }));
  return kept;
}

// ── Films ───────────────────────────────────────────────────────────────────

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
