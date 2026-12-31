import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { channelId, handleInteraction, run, stepAt } from "./worker.js";
import { animeEntries, episodeOf, movieEntries, parisDay, readAnime, readMovies, readSeasons, readShows, seriesEntries, seriesShow } from "./sources.js";
import { calendarDays, dayKey } from "./calendar.js";

const DAYS = calendarDays("2026-12-28");
const MONDAY = Date.parse("2026-12-28T10:05:00Z");
const TUESDAY = Date.parse("2026-12-29T10:05:00Z");
const CHANNEL = "222222222222222222";

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const seconds = (iso) => Date.parse(iso) / 1000;

/** Un anime chez TMDB : diffusé le lundi 28 décembre, épisode 3. */
const animeItem = { id: 7, name: "Anime", popularity: 9, vote_count: 5, poster_path: "/a.jpg", original_language: "ja", genre_ids: [16] };
const animeDetails = {
  networks: [], external_ids: { tvdb_id: 70 }, seasons: [{ season_number: 1, episode_count: 12 }],
  next_episode_to_air: { air_date: "2026-12-28", season_number: 1, episode_number: 3 },
};

function memoryKv() {
  const data = new Map();
  return {
    data,
    writes: 0,
    async get(k, type) { return data.has(k) ? (type === "json" ? JSON.parse(data.get(k)) : data.get(k)) : null; },
    async put(k, v) { this.writes++; data.set(k, v); },
  };
}

/** Faux TMDB, faux TVmaze et faux Discord. `calls` : messages envoyés ou modifiés, dans l'ordre. */
function fakeNetwork({ tmdbStatus = 200, onDiscord } = {}) {
  const net = { calls: [], tmdbStatus, onDiscord };
  vi.stubGlobal("fetch", async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === "api.themoviedb.org") {
      if (url.pathname.endsWith("/discover/tv")) return json({ results: url.searchParams.get("with_watch_providers") === "283" ? [animeItem] : [] }, net.tmdbStatus);
      return json(animeDetails, net.tmdbStatus);
    }
    if (url.hostname === "api.tvmaze.com") return json({}, 404);
    if (url.pathname.endsWith("/applications/@me")) return json({ id: "777" });
    // Comme Discord : « @me » est refusé ici.
    if (url.pathname.endsWith("/emojis")) return url.pathname.includes("/777/") ? json({ items: [{ name: "crunchyroll", id: "55" }] }) : json({ message: "Invalid Form Body" }, 400);
    if (url.hostname === "discord.com") {
      const call = { method: init.method, path: url.pathname, auth: init.headers.Authorization, body: JSON.parse(init.body) };
      net.calls.push(call);
      return net.onDiscord?.(call) ?? json({ id: `m${net.calls.length}` });
    }
    throw new Error(`appel inattendu : ${url.hostname}`);
  });
  return net;
}

let env;
beforeEach(() => {
  env = { DISCORD_BOT_TOKEN: ' "Bot abc.def" ', DISCORD_CHANNEL_ID: `${CHANNEL}\n`, DISCORD_PUBLIC_KEY: "00", TMDB_API_KEY: "k", CALENDAR: memoryKv() };
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("passages", () => {
  it("fait une étape par passage", () => {
    expect(["05", "20", "35", "50"].map((m) => stepAt(Date.parse(`2026-12-28T10:${m}:00Z`)).name)).toEqual(["anime", "series", "movies", "seasons"]);
  });

  it("envoie le message une fois, puis ne refait rien tant que rien ne change", async () => {
    const net = fakeNetwork();
    await worker.scheduled({ scheduledTime: MONDAY }, env);
    await run(env, MONDAY + 3_600_000);
    expect(net.calls).toHaveLength(1);
    expect(net.calls[0]).toMatchObject({ method: "POST", path: `/api/v10/channels/${CHANNEL}/messages`, auth: "Bot abc.def" });
    expect(net.calls[0].body.embeds[0].description).toContain("<:crunchyroll:55> **Anime**");
  });

  it("modifie le même message le lendemain, même si la source est en panne", async () => {
    const net = fakeNetwork();
    await run(env, MONDAY);
    net.tmdbStatus = 503;
    await expect(run(env, TUESDAY)).rejects.toThrow("TMDB : HTTP 503");
    expect(net.calls.map((c) => `${c.method} ${c.path.split("/messages")[1]}`)).toEqual(["POST ", "PATCH /m1"]);
    expect(net.calls[1].body.embeds[0].description).toContain("mardi 29 décembre");
  });

  it("renvoie le message s'il est supprimé ou vient d'un autre bot, mais pas si le salon est inaccessible", async () => {
    for (const code of [10008, 50005]) {
      env.CALENDAR = memoryKv();
      const net = fakeNetwork();
      await run(env, MONDAY);
      net.onDiscord = (c) => (c.method === "PATCH" ? json({ code }, 403) : null);
      await run(env, TUESDAY);
      expect(net.calls.map((c) => c.method)).toEqual(["POST", "PATCH", "POST"]);
      net.onDiscord = () => json({ code: 50001, message: "Missing Access" }, 403);
      await expect(run(env, TUESDAY + 86_400_000)).rejects.toThrow(/403.*droits/);
      expect(net.calls).toHaveLength(4);
    }
  });

  it("retente l'envoi au passage suivant, et n'annonce rien avant une première lecture réussie", async () => {
    const net = fakeNetwork({ tmdbStatus: 503 });
    await expect(run(env, MONDAY)).rejects.toThrow("503");
    expect(net.calls).toHaveLength(0);
    net.tmdbStatus = 200;
    net.onDiscord = () => json({ message: "down" }, 500);
    await expect(run(env, MONDAY)).rejects.toThrow("500");
    net.onDiscord = undefined;
    await run(env, MONDAY + 3_600_000);
    expect(net.calls.map((c) => c.method)).toEqual(["POST", "POST"]);
  });

  it("accepte l'identifiant du salon ou son lien, et refuse le reste clairement", () => {
    for (const raw of [CHANNEL, ` "${CHANNEL}"\n`, `<#${CHANNEL}>`, `https://discord.com/channels/111111111111111111/${CHANNEL}`]) expect(channelId(raw)).toBe(CHANNEL);
    for (const raw of ["#sorties", "42", "https://discord.com/channels/111111111111111111"]) expect(() => channelId(raw)).toThrow("DISCORD_CHANNEL_ID invalide");
  });

  it("nomme le secret manquant", async () => {
    await expect(run({ ...env, DISCORD_PUBLIC_KEY: "" }, MONDAY)).rejects.toThrow("Secret manquant : DISCORD_PUBLIC_KEY");
  });
});

describe("changement de source", () => {
  it("remplace tous les animes, même passés, sans toucher aux séries", async () => {
    fakeNetwork();
    const old = (id, source) => ({ id, source, day: "2026-12-20", title: "Ancien", detail: "Épisode 1", platforms: [], pop: 1 });
    await env.CALENDAR.put("entries", JSON.stringify([old("anime:1234", "anime"), old("series:5", "series")]));
    await run(env, MONDAY);
    expect((await env.CALENDAR.get("entries", "json")).map((e) => e.id)).toEqual(["series:5", "anime:7"]);
  });
});

describe("logos", () => {
  it("sont lus avec l'identifiant du bot, puis affichés dans le message", async () => {
    const net = fakeNetwork();
    await run(env, MONDAY);
    expect(JSON.stringify(net.calls.at(-1).body)).toContain("<:crunchyroll:55>");
  });
});

describe("lecture par l'application", () => {
  const read = (path = "/calendar.json", method = "GET") => worker.fetch(new Request(`https://w.test${path}`, { method }), env);

  it("donne les sorties, leur affiche et la date de lecture, sans rien d'autre", async () => {
    fakeNetwork();
    await run(env, MONDAY);
    const res = await read();
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const body = await res.json();
    expect(Object.keys(body)).toEqual(["version", "updatedAt", "entries"]);
    expect(body).toMatchObject({ version: 1, updatedAt: MONDAY, entries: [{ id: "anime:7", poster: "https://image.tmdb.org/t/p/w92/a.jpg" }] });
  });

  it("reste lisible avant la première lecture, et n'ouvre aucune autre adresse", async () => {
    expect(await (await read()).json()).toEqual({ version: 1, updatedAt: null, entries: [] });
    for (const path of ["/", "/entries", "/calendar.json/x"]) expect((await read(path)).status).toBe(404);
    expect((await read("/calendar.json", "PUT")).status).toBe(404);
  });
});

describe("fiches", () => {
  const DAY = "2026-12-29";
  const get = (path) => worker.fetch(new Request(`https://w.test${path}`), env);
  const show = {
    overview: "Résumé", first_air_date: "2025-06-04", number_of_seasons: 2, vote_count: 50, vote_average: 7.44, genres: [{ name: "Comédie" }],
    created_by: [{ name: "Jason Keller" }], credits: { cast: [{ name: "Owen Wilson" }] }, status: "Returning Series", backdrop_path: "/b.jpg", poster_path: "/p.jpg",
    videos: { results: [{ site: "YouTube", type: "Teaser", key: "non" }, { site: "YouTube", type: "Trailer", key: "oui" }] },
    "season/2/episode/10": { name: "Épisode 10", overview: "Le dernier tour", runtime: 31, still_path: null },
  };
  const calls = [];
  beforeEach(async () => {
    calls.length = 0;
    await env.CALENDAR.put("entries", JSON.stringify([
      { id: "series:7", source: "series", day: DAY, title: "Stick", detail: "Saison 2 · Épisode 10", platforms: [], pop: 1 },
      { id: "anime:8", source: "anime", day: DAY, title: "Anime", detail: "Épisode 1", platforms: [], pop: 1 },
    ]));
    vi.stubGlobal("fetch", async (url) => { calls.push(new URL(url)); return Response.json(show); });
  });

  it("réunit la série et l'épisode en une requête, puis garde la réponse", async () => {
    const res = await get(`/title/series:7/${DAY}`);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(await res.json()).toEqual({
      overview: "Résumé", year: "2025", seasons: 2, minutes: 31, score: 7.4, genres: ["Comédie"], by: ["Jason Keller"], cast: ["Owen Wilson"], status: "En cours",
      trailer: "oui", banner: "https://image.tmdb.org/t/p/w1280/b.jpg", poster: "https://image.tmdb.org/t/p/w342/p.jpg",
      episode: { name: "", overview: "Le dernier tour", still: null },
    });
    expect((await get(`/title/series:7/${DAY}`)).status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].pathname).toBe("/3/tv/7");
    expect(calls[0].searchParams.get("append_to_response")).toBe("videos,credits,season/2/episode/10");
  });

  it("refuse, sans interroger TMDB, ce qui n'est pas au calendrier", async () => {
    for (const path of [`/title/series:9/${DAY}`, "/title/series:7/2026-12-30", `/title/anime:8/${DAY}`, `/title/series:7/${DAY}/x`, "/title/series:7"]) {
      expect((await get(path)).status).toBe(404);
    }
    expect(calls).toHaveLength(0);
  });

  it("ne garde pas un échec et ne montre pas la clé", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", async () => new Response("", { status: 500 }));
    const res = await get(`/title/series:7/${DAY}`);
    expect(res.status).toBe(502);
    expect(await res.text()).toBe('{"error":"TMDB indisponible"}');
    vi.stubGlobal("fetch", async () => Response.json(show));
    expect((await get(`/title/series:7/${DAY}`)).status).toBe(200);
  });

  it("lit la saison seule quand plusieurs épisodes sortent le même jour", () => {
    expect(episodeOf("Saison 3 · Épisodes 1 à 3").path).toBe("season/3");
    expect(episodeOf("Film")).toBeNull();
  });
});

describe("boutons", () => {
  const click = (custom_id) => ({ type: 3, data: { custom_id } });

  it("ouvre une réponse privée, puis la modifie", async () => {
    fakeNetwork();
    await run(env, MONDAY);
    const opened = await handleInteraction(click("open"), env, MONDAY);
    expect(opened).toMatchObject({ type: 4, data: { flags: 64 } });
    expect(opened.data.embeds[0].description).toContain("<:crunchyroll:55> **Anime**");
    const moved = await handleInteraction(click("day+:2026-12-29:anime"), env, MONDAY);
    expect(moved.type).toBe(7);
    expect(moved.data.embeds[0].description).toContain("mardi 29 décembre");
  });

  it("ignore un bouton inconnu", async () => {
    for (const id of ["day+:demain:all", "day+:2026-12-29:pirate", "x"]) expect(await handleInteraction(click(id), env, MONDAY)).toBeNull();
    expect(await handleInteraction({ type: 2, data: {} }, env, MONDAY)).toBeNull();
  });

  it("n'accepte que les appels signés par Discord", async () => {
    const { publicKey, privateKey } = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
    const hex = (buffer) => Buffer.from(buffer).toString("hex");
    env.DISCORD_PUBLIC_KEY = hex(await crypto.subtle.exportKey("raw", publicKey));
    const body = JSON.stringify({ type: 1 });
    const signature = hex(await crypto.subtle.sign("Ed25519", privateKey, new TextEncoder().encode(`123${body}`)));
    const call = (headers, sent = body) => worker.fetch(new Request("https://w.test/", { method: "POST", body: sent, headers }), env);
    const signed = { "X-Signature-Ed25519": signature, "X-Signature-Timestamp": "123" };

    expect(await (await call(signed)).json()).toEqual({ type: 1 });
    expect((await call(signed, '{"type":3}')).status).toBe(401);
    expect((await call({ ...signed, "X-Signature-Timestamp": "124" })).status).toBe(401);
    expect((await call({ ...signed, "X-Signature-Ed25519": "zz" })).status).toBe(401);
    expect((await call({})).status).toBe(401);
    expect((await worker.fetch(new Request("https://w.test/"), env)).status).toBe(404);
  });
});

describe("animes", () => {
  const seconds = (iso) => Date.parse(iso) / 1000;
  const show = (over = {}) => ({ id: 7, title: "Anime", platforms: ["Crunchyroll"], pop: 9, episodes: [["2026-12-29", 1, 3]], ...over });
  const NOW = MONDAY;

  it("numérote, regroupe et repère débuts et fins", () => {
    const of = (episodes) => animeEntries([show({ episodes })], DAYS).map((e) => [e.day, e.detail, e.mark]);
    expect(of([["2026-12-29", 1, 1], ["2027-01-05", 1, 12, 1], ["2027-03-01", 1, 13]])).toEqual([["2026-12-29", "Épisode 1", "start"], ["2027-01-05", "Épisode 12", "end"]]);
    expect(of([["2026-12-29", 2, 4], ["2026-12-29", 2, 5]])).toEqual([["2026-12-29", "Saison 2 · Épisodes 4-5", undefined]]);
    expect(of([["2026-12-29", 1, 1], ["2026-12-29", 1, 2, 1]])[0][2]).toBe("all");
    expect(animeEntries([show({ platforms: [] }), show({ title: "ひらやすみ" })], DAYS)).toEqual([]);
  });

  it("pose l'heure de TVmaze et ramène les diffusions de nuit au jour de Paris", () => {
    // 29 décembre à 00:30 au Japon : le 28 à 16:30 à Paris. L'épisode suivant garde le même horaire.
    const time = seconds("2026-12-28T15:30:00Z");
    const list = animeEntries([show({ time, episodes: [["2026-12-29", 1, 3], ["2027-01-05", 1, 4]] })], DAYS);
    expect(list.map((e) => [e.day, e.ts])).toEqual([["2026-12-28", time], ["2027-01-04", time + 7 * 86_400]]);
    // Aucun épisode proche de cette heure : on garde la date, sans heure.
    expect(animeEntries([show({ time: seconds("2026-12-10T15:30:00Z") })], DAYS)).toMatchObject([{ day: "2026-12-29", ts: undefined }]);
  });

  it("donne le même jour qu'Intl à toute heure, changements d'heure compris", () => {
    for (const start of ["2026-10-24", "2026-12-31", "2027-03-27"]) {
      for (let m = 0; m < 3 * 24 * 60; m += 15) {
        const ts = seconds(`${start}T00:00:00Z`) + m * 60;
        expect(parisDay(ts)).toBe(dayKey(ts * 1000));
      }
    }
  });

  /** Faux catalogue de `count` animes. `maze(url)` : réponse de TVmaze. */
  function fakeAnime(count, { details = () => animeDetails, maze = () => json({}, 404) } = {}) {
    const urls = [];
    vi.stubGlobal("fetch", async (input) => {
      const url = new URL(input);
      urls.push(url);
      if (url.hostname === "api.tvmaze.com") return maze(url);
      if (!url.pathname.endsWith("/discover/tv")) return json(details(url));
      const all = Array.from({ length: count }, (_, i) => ({ ...animeItem, id: i + 1, popularity: count - i }));
      return json({ results: url.searchParams.get("with_watch_providers") === "283" ? all.slice((url.searchParams.get("page") - 1) * 20, url.searchParams.get("page") * 20) : [] });
    });
    return urls;
  }
  const redirect = () => new Response(null, { status: 301, headers: { Location: "https://api.tvmaze.com/shows/42" } });
  const aired = (airtime) => json({ _embedded: { nextepisode: { airtime, airstamp: "2026-12-28T14:00:00+00:00" } } });

  it("tient dans les 50 requêtes, et lit les fiches à tour de rôle", async () => {
    let shows = [];
    for (let turn = 0; turn < 10; turn++) {
      const urls = fakeAnime(80, { maze: (url) => (url.pathname.startsWith("/lookup") ? redirect() : aired("23:00")) });
      shows = await readAnime(DAYS, "cle", shows, NOW + turn);
      expect(urls.length + 4).toBeLessThanOrEqual(50); // Discord en ajoute quatre
    }
    expect(shows).toHaveLength(80);
    expect(shows.every((s) => s.at > 0)).toBe(true);
    expect(shows.filter((s) => s.time)).toHaveLength(60);
  });

  it("relit les catalogues toutes les 6 heures, sans perdre ce qu'il sait", async () => {
    fakeAnime(2);
    const known = await readAnime(DAYS, "cle", [], NOW);
    const between = fakeAnime(3);
    expect(await readAnime(DAYS, "cle", known, NOW + 3_600_000)).toHaveLength(2);
    expect(between.some((u) => u.pathname.includes("/discover/"))).toBe(false);
    const urls = fakeAnime(3);
    const shows = await readAnime(DAYS, "cle", known, NOW + 2 * 3_600_000); // 12 h UTC
    expect(urls.every((u) => u.pathname.includes("/discover/"))).toBe(true);
    expect(shows.map((s) => [s.id, s.episodes.length, s.at > 0])).toEqual([[1, 1, true], [2, 1, true], [3, 0, false]]);
  });

  it("joint la saison dès la deuxième lecture, sauf si elle est trop longue", async () => {
    const asked = async (episode_count) => {
      const details = () => ({ ...animeDetails, seasons: [{ season_number: 1, episode_count }] });
      const first = await readAnime(DAYS, "cle", (fakeAnime(1, { details }), []), NOW);
      const urls = fakeAnime(1, { details });
      await readAnime(DAYS, "cle", first, NOW + 1);
      return urls.find((u) => u.pathname.endsWith("/tv/1")).searchParams.get("append_to_response");
    };
    expect(await asked(12)).toBe("external_ids,season/1");
    expect(await asked(1225)).toBe("external_ids");
  });

  it("garde la sortie sans heure quand TVmaze refuse ou ne sait pas", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    fakeAnime(1, { maze: () => json({}, 429) });
    const [refused] = await readAnime(DAYS, "cle", [], NOW);
    expect(refused.timeAt).toBeUndefined(); // nouvel essai au passage suivant
    expect(warn).toHaveBeenCalledTimes(1);
    fakeAnime(1, { maze: (url) => (url.pathname.startsWith("/lookup") ? redirect() : aired("")) });
    const [unknown] = await readAnime(DAYS, "cle", [refused], NOW);
    expect(unknown).toMatchObject({ maze: 42, time: null, timeAt: NOW });
    expect(animeEntries([unknown], DAYS)).toMatchObject([{ day: "2026-12-28", detail: "Épisode 3", ts: undefined }]);
  });
});

describe("TMDB", () => {
  const show = { id: 5, name: "Série", popularity: 50, platforms: [] };
  const ep = (day, season, number) => ({ air_date: day, season_number: season, episode_number: number });

  it("ajoute l'affiche quand la fiche en a une", () => {
    const next = { networks: [{ id: 213 }], next_episode_to_air: ep("2027-01-01", 1, 1) };
    const poster = (item) => seriesEntries([seriesShow(item, next)], {}, DAYS)[0].poster;
    expect(poster({ ...show, poster_path: "/a.jpg" })).toBe("https://image.tmdb.org/t/p/w92/a.jpg");
    expect(poster({ ...show, poster_path: null })).toBeUndefined();
  });

  it("réunit le prochain épisode et la suite de la saison", () => {
    const sheet = seriesShow(show, { networks: [{ id: 213 }], last_episode_to_air: ep("2026-12-28", 2, 4), next_episode_to_air: ep("2027-01-04", 2, 5) });
    expect(sheet).toMatchObject({ season: 2, platforms: ["Netflix"] });
    const list = (seasons) => seriesEntries([sheet], seasons, DAYS).map((e) => [e.day, e.detail]).sort();
    expect(list({})).toEqual([["2026-12-28", "Saison 2 · Épisode 4"], ["2027-01-04", "Saison 2 · Épisode 5"]]);
    const season = { season: 2, count: 8, episodes: [["2026-12-28", 2, 4], ["2027-01-04", 2, 5], ["2027-01-11", 2, 6], ["2027-02-01", 2, 7]] };
    expect(list({ 5: season })).toEqual([["2026-12-28", "Saison 2 · Épisode 4"], ["2027-01-04", "Saison 2 · Épisode 5"], ["2027-01-11", "Saison 2 · Épisode 6"]]);
  });

  it("repère le début et la fin d'une saison d'après TMDB, pas d'après le dernier épisode connu", () => {
    const sheet = seriesShow(show, { networks: [{ id: 213 }], next_episode_to_air: ep("2027-01-01", 2, 1) });
    const episodes = [["2027-01-01", 2, 1], ["2027-01-08", 2, 2], ["2027-01-15", 2, 3, 1]];
    expect(seriesEntries([sheet], { 5: { season: 2, count: 3, episodes } }, DAYS).map((e) => e.mark)).toEqual(["start", undefined, "end"]);
    const last = seriesShow(show, { networks: [{ id: 213 }], next_episode_to_air: { ...ep("2027-01-01", 2, 8), episode_type: "finale" } });
    expect(seriesEntries([last], {}, DAYS)[0].mark).toBe("end");
  });

  it("reconnaît une saison mise en ligne d'un coup", () => {
    const sheet = seriesShow(show, { networks: [{ id: 213 }], next_episode_to_air: ep("2027-01-01", 1, 1) });
    const episodes = [1, 2, 3].map((n) => ["2027-01-01", 1, n]);
    expect(seriesEntries([sheet], { 5: { season: 1, count: 3, episodes } }, DAYS)[0].detail).toBe("Saison 1 · intégrale");
    expect(seriesEntries([sheet], { 5: { season: 1, count: 8, episodes } }, DAYS)[0].detail).toBe("Saison 1 · Épisodes 1-3");
    expect(seriesShow(show, { networks: [{ id: 1 }], next_episode_to_air: ep("2027-01-01", 1, 1) })).toBeNull();
  });

  it("ne garde que la sortie numérique française, avec sa vraie plateforme", () => {
    const film = { id: 9, title: "Film", popularity: 5, vote_count: 50, platforms: [] };
    const dates = (country, type, note) => ({ results: [{ iso_3166_1: country, release_dates: [{ type, release_date: "2027-01-01T00:00:00.000Z", note }] }] });
    expect(movieEntries(film, dates("FR", 4, "Netflix"), DAYS)[0]).toMatchObject({ day: "2027-01-01", detail: "Film", platforms: ["Netflix"] });
    expect(movieEntries({ ...film, platforms: ["Disney+"] }, dates("FR", 4, "Netflix"), DAYS)[0].platforms).toEqual(["Netflix"]);
    expect(movieEntries(film, dates("FR", 4), DAYS)[0].detail).toBe("Film · sortie numérique (VOD)");
    expect(movieEntries({ ...film, vote_count: 0 }, dates("FR", 4), DAYS)).toEqual([]);
    expect(movieEntries(film, dates("US", 4), DAYS)).toEqual([]);
    expect(movieEntries(film, dates("FR", 3), DAYS)).toEqual([]);
  });

  /** Faux TMDB : chaque page est pleine, et tous les titres à traduire si demandé, pour compter les requêtes au pire. */
  function fakeTmdb(title = (i) => `T${i}`) {
    const urls = [];
    vi.stubGlobal("fetch", async (input) => {
      const url = new URL(input);
      urls.push(url);
      if (url.pathname.includes("/discover/")) {
        const base = urls.length * 100;
        return json({ results: Array.from({ length: 20 }, (_, i) => ({
          id: base + i, name: title(i), title: title(i), popularity: i, vote_count: 100, original_language: i === 19 ? "ja" : "en", genre_ids: i === 19 ? [16] : i === 18 ? [10767] : [18],
        })) });
      }
      if (url.pathname.includes("/season/")) return json({ episodes: [ep("2027-01-08", 1, 3)] });
      if (url.pathname.endsWith("/release_dates")) return json({ results: [{ iso_3166_1: "FR", release_dates: [{ type: 4, release_date: "2027-01-01T00:00:00.000Z" }] }] });
      return json({ name: "English", title: "English", networks: [], next_episode_to_air: ep("2027-01-01", 1, 2) });
    });
    return urls;
  }

  it("tient dans les 50 requêtes d'un passage, même au pire", async () => {
    for (const read of [(k) => readShows(DAYS, k, [], 0), (k) => readMovies(DAYS, k)]) {
      const urls = fakeTmdb(() => "캐치");
      expect((await read("cle")).length).toBeGreaterThan(0);
      expect(urls.length + 2).toBeLessThanOrEqual(50); // Discord en ajoute au plus deux
    }
  });

  it("lit les séries en deux moitiés, et les saisons à tour de rôle", async () => {
    fakeTmdb();
    const first = await readShows(DAYS, "cle", [], 0);
    const both = await readShows(DAYS, "cle", first, 1);
    expect(both.length).toBe(first.length * 2);
    expect(both.every((s) => !["T18", "T19"].includes(s.title))).toBe(true);

    let seasons = {};
    for (let turn = 1; turn <= Math.ceil(both.length / 12); turn++) seasons = await readSeasons(both, seasons, "cle", turn);
    expect(Object.keys(seasons)).toHaveLength(both.length);
    expect(Object.keys(await readSeasons(first, seasons, "cle", 99))).toHaveLength(first.length);
  });

  it("prend le titre anglais sans traduction lisible, et écarte les séries confidentielles sauf les nouveautés", async () => {
    const item = (id, over) => ({ id, name: `Série ${id}`, popularity: 100 - id, vote_count: 0, first_air_date: "2020-01-01", original_language: "ko", genre_ids: [18], ...over });
    vi.stubGlobal("fetch", async (input) => (new URL(input).pathname.includes("/discover/")
      ? json({ results: [item(1), item(2, { vote_count: 50 }), item(3, { first_air_date: "2026-12-05" }), item(4, { vote_count: 50, name: "선물" }), item(5, { vote_count: 50, genre_ids: [10762] })] })
      : json({ name: "Gift", networks: [], next_episode_to_air: ep("2027-01-01", 1, 2) })));
    expect((await readShows(DAYS, "cle", [], 0)).map((s) => s.title)).toEqual(["Série 2", "Série 3", "Gift"]);
  });

  it("ne révèle jamais la clé dans une erreur, et accepte le jeton long", async () => {
    vi.stubGlobal("fetch", async () => json({}, 500));
    await expect(readShows(DAYS, "cle-secrete", [], 0)).rejects.toThrow(/^(?!.*cle-secrete).*HTTP 500/);
    let seen;
    vi.stubGlobal("fetch", async (url, init) => { seen = { url: String(url), auth: init.headers.Authorization }; return json({ results: [] }); });
    await readMovies(DAYS, "eyJjeton");
    expect(seen.auth).toBe("Bearer eyJjeton");
    expect(seen.url).not.toContain("eyJ");
  });
});
