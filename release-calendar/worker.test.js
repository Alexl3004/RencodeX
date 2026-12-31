import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACK_TIMEOUT, Relay } from "./relay.js";
import worker, { channelId, handleInteraction, run, stepAt } from "./worker.js";
import { episodeOf, movieEntries, readMovies, readSeasons, readShows, seriesEntries, seriesShow } from "./sources.js";
import { calendarDays } from "./calendar.js";

const DAYS = calendarDays("2026-12-28");
const MONDAY = Date.parse("2026-12-28T10:05:00Z");
const TUESDAY = Date.parse("2026-12-29T10:05:00Z");
const CHANNEL = "222222222222222222";

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });

/** Un anime tel que l'application l'envoie, et une série chez TMDB : tous deux le lundi 28 décembre. */
const anime = { id: "anime:7", source: "anime", day: "2026-12-28", title: "Anime", detail: "Épisode 3", platforms: ["Crunchyroll"], pop: 9, ts: 1798466400, poster: "https://s4.anilist.co/a.jpg" };
const seriesItem = { id: 5, name: "Série", popularity: 9, vote_count: 50, poster_path: "/s.jpg", original_language: "en", genre_ids: [18] };
const seriesDetails = { networks: [], next_episode_to_air: { air_date: "2026-12-28", season_number: 1, episode_number: 3 } };
/** Passage qui lit les séries (hh:20) ; MONDAY et TUESDAY tombent sur celui des logos, sans lecture. */
const QUARTER = 15 * 60_000;

function memoryKv() {
  const data = new Map();
  return {
    data,
    writes: 0,
    async get(k, type) { return data.has(k) ? (type === "json" ? JSON.parse(data.get(k)) : data.get(k)) : null; },
    async put(k, v) { this.writes++; data.set(k, v); },
  };
}

/** Faux TMDB et faux Discord. `calls` : messages envoyés ou modifiés, dans l'ordre. */
function fakeNetwork({ tmdbStatus = 200, onDiscord } = {}) {
  const net = { calls: [], tmdbStatus, onDiscord };
  vi.stubGlobal("fetch", async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === "api.themoviedb.org") {
      if (url.pathname.endsWith("/discover/tv")) return json({ results: url.searchParams.get("with_watch_providers") === "8" ? [seriesItem] : [] }, net.tmdbStatus);
      return json(seriesDetails, net.tmdbStatus);
    }
    if (url.pathname.endsWith("/applications/@me")) return json({ id: "777" });
    // Comme Discord : « @me » est refusé ici.
    if (url.pathname.endsWith("/emojis")) return url.pathname.includes("/777/") ? json({ items: [{ name: "crunchyroll", id: "55" }] }) : json({ message: "Invalid Form Body" }, 400);
    if (url.hostname === "discord.com") {
      const call = { method: init.method, path: url.pathname, auth: init.headers.Authorization, body: init.body && JSON.parse(init.body) };
      net.calls.push(call);
      return net.onDiscord?.(call) ?? json({ id: `m${net.calls.length}` });
    }
    throw new Error(`appel inattendu : ${url.hostname}`);
  });
  return net;
}

let env;
const receive = (list = [anime]) => env.CALENDAR.put("app-anime", JSON.stringify(list));
beforeEach(() => {
  env = { DISCORD_BOT_TOKEN: ' "Bot abc.def" ', DISCORD_CHANNEL_ID: `${CHANNEL}\n`, DISCORD_PUBLIC_KEY: "00", TMDB_API_KEY: "k", CALENDAR: memoryKv() };
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("passages", () => {
  it("fait une étape par passage", () => {
    expect(["05", "20", "35", "50"].map((m) => stepAt(Date.parse(`2026-12-28T10:${m}:00Z`)).name)).toEqual(["logos", "series", "movies", "seasons"]);
  });

  it("envoie le message une fois, puis ne refait rien tant que rien ne change", async () => {
    const net = fakeNetwork();
    await receive();
    await worker.scheduled({ scheduledTime: MONDAY }, env);
    await run(env, MONDAY + 3_600_000);
    expect(net.calls).toHaveLength(1);
    expect(net.calls[0]).toMatchObject({ method: "POST", path: `/api/v10/channels/${CHANNEL}/messages`, auth: "Bot abc.def" });
    expect(net.calls[0].body.embeds[0].description).toContain("<:crunchyroll:55> **Anime**");
  });

  it("modifie le même message le lendemain, même si la source est en panne", async () => {
    const net = fakeNetwork();
    await receive();
    await run(env, MONDAY);
    net.tmdbStatus = 503;
    await expect(run(env, TUESDAY + QUARTER)).rejects.toThrow("TMDB : HTTP 503");
    expect(net.calls.map((c) => `${c.method} ${c.path.split("/messages")[1]}`)).toEqual(["POST ", "PATCH /m1"]);
    expect(net.calls[1].body.embeds[0].description).toContain("mardi 29 décembre");
  });

  it("renvoie le message s'il est supprimé ou vient d'un autre bot, mais pas si le salon est inaccessible", async () => {
    for (const code of [10008, 50005]) {
      env.CALENDAR = memoryKv();
      await receive();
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
    await expect(run(env, MONDAY + QUARTER)).rejects.toThrow("503");
    expect(net.calls).toHaveLength(0);
    net.tmdbStatus = 200;
    net.onDiscord = () => json({ message: "down" }, 500);
    await expect(run(env, MONDAY + QUARTER)).rejects.toThrow("500");
    net.onDiscord = undefined;
    await run(env, MONDAY + QUARTER + 3_600_000);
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

describe("animes de l'application", () => {
  const KEY = "cle-de-test";
  const put = (body, key = KEY) => worker.fetch(new Request("https://w.test/anime", {
    method: "PUT", body: typeof body === "string" ? body : JSON.stringify(body), headers: key ? { Authorization: `Bearer ${key}` } : {},
  }), env);
  const stored = () => env.CALENDAR.get("app-anime", "json");
  const old = (id, source) => ({ id, source, day: "2026-12-28", title: `Ancien ${source}`, detail: "Épisode 1", platforms: ["Netflix"], pop: 1 });
  beforeEach(() => { env.CALENDAR_KEY = `${KEY}\n`; });

  it("remplace la liste, sans garder de champ inconnu ni d'affiche d'ailleurs", async () => {
    const res = await put([{ ...anime, extra: "x", mark: "start" }, { ...anime, id: "anime:8", poster: "https://ailleurs.test/x.jpg", mark: "?" }]);
    expect([res.status, await res.json()]).toEqual([200, { received: 2 }]);
    const { poster, ...bare } = anime;
    expect(poster).toBeTruthy();
    expect(await stored()).toEqual([{ ...anime, mark: "start" }, { ...bare, id: "anime:8" }]);
    await put([anime]);
    expect(await stored()).toHaveLength(1);
  });

  it("refuse sans la bonne clé, ou si le Worker n'en a pas", async () => {
    for (const key of [null, "autre", `${KEY}x`]) expect((await put([anime], key)).status).toBe(401);
    env.CALENDAR_KEY = undefined;
    for (const key of [KEY, "", "undefined"]) expect((await put([anime], key)).status).toBe(401);
    expect(await stored()).toBeNull();
  });

  it("garde l'ancienne liste quand la nouvelle est vide, illisible ou trop longue", async () => {
    await receive();
    for (const bad of ["{abîmé", {}, [], [null], [anime, { ...anime, id: "series:7" }], [{ ...anime, day: "demain" }], [{ ...anime, title: " " }], [{ ...anime, platforms: "ADN" }], Array(1001).fill(anime)]) {
      expect((await put(bad)).status).toBe(400);
    }
    expect((await put(" ".repeat(1_000_001))).status).toBe(413);
    expect(await stored()).toEqual([anime]);
  });

  it("met à jour le message du jour et les boutons, avec les séries lues par le Worker", async () => {
    const net = fakeNetwork();
    await run(env, MONDAY + QUARTER);
    await put([anime]);
    await run(env, MONDAY + 3_600_000);
    expect(net.calls.map((c) => c.method)).toEqual(["POST", "PATCH"]);
    const text = net.calls[1].body.embeds[0].description;
    expect(text).toContain("**Anime**");
    expect(text).toContain("https://anilist.co/anime/7");
    expect(text).toContain("**Série**");
    const page = await handleInteraction({ type: 3, data: { custom_id: "show:2026-12-28:anime" } }, env, MONDAY);
    expect(page.data.embeds[0].description).toContain("**Anime**");
  });

  it("continue avec la dernière liste reçue quand l'application est fermée", async () => {
    const net = fakeNetwork();
    await put([anime, { ...anime, id: "anime:8", day: "2027-01-08", title: "Plus tard" }]);
    await run(env, Date.parse("2027-01-08T10:05:00Z"));
    expect(net.calls[0].body.embeds[0].description).toContain("**Plus tard**");
  });

  it("garde les anciens animes jusqu'au premier envoi, puis les oublie", async () => {
    fakeNetwork();
    await env.CALENDAR.put("entries", JSON.stringify([old("anime:1234", "anime"), old("movies:5", "movies")]));
    const shown = async () => (await handleInteraction({ type: 3, data: { custom_id: "open" } }, env, MONDAY)).data.embeds[0].description;
    expect(await shown()).toContain("Ancien anime");
    await put([anime]);
    expect(await shown()).not.toContain("Ancien anime");
    await run(env, MONDAY + QUARTER);
    expect((await env.CALENDAR.get("entries", "json")).map((e) => e.id)).toEqual(["movies:5", "series:5"]);
  });
});

describe("logos", () => {
  it("sont lus avec l'identifiant du bot, puis affichés dans le message", async () => {
    const net = fakeNetwork();
    await receive();
    await run(env, MONDAY);
    expect(JSON.stringify(net.calls.at(-1).body)).toContain("<:crunchyroll:55>");
  });
});

describe("lecture par l'application", () => {
  const read = (path = "/calendar.json", method = "GET") => worker.fetch(new Request(`https://w.test${path}`, { method }), env);

  it("donne les sorties, leur affiche et la date de lecture, sans rien d'autre", async () => {
    fakeNetwork();
    await run(env, MONDAY + QUARTER);
    const res = await read();
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const body = await res.json();
    expect(Object.keys(body)).toEqual(["version", "updatedAt", "entries"]);
    expect(body).toMatchObject({ version: 1, updatedAt: MONDAY + QUARTER, entries: [{ id: "series:5", poster: "https://image.tmdb.org/t/p/w92/s.jpg" }] });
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
    await receive();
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

describe("relais vers l'application", () => {
  const command = JSON.stringify({ type: 2, id: "1", token: "t", data: { name: "status" } });
  /** Connexion de l'application : `onSend` reçoit les messages du relais. */
  const socket = (at, onSend) => ({ sent: [], deserializeAttachment: () => ({ at }), send(m) { onSend?.(m); this.sent.push(m); } });
  const relayWith = (...sockets) => {
    vi.stubGlobal("WebSocketRequestResponsePair", class {});
    return new Relay({ setWebSocketAutoResponse() {}, getWebSockets: () => sockets });
  };

  it("transmet à la connexion la plus récente et attend son accusé", async () => {
    let relay;
    const old = socket(1), fresh = socket(2, (m) => queueMicrotask(() => relay.webSocketMessage(null, JSON.stringify({ ack: JSON.parse(m).id }))));
    relay = relayWith(old, fresh);
    expect(await relay.deliver(command)).toBe(true);
    expect(old.sent).toHaveLength(0);
    expect(JSON.parse(fresh.sent[0]).interaction).toEqual(JSON.parse(command));
  });

  it("abandonne sans connexion, si l'envoi échoue ou sans accusé à temps", async () => {
    vi.useFakeTimers();
    expect(await relayWith().deliver(command)).toBe(false);
    expect(await relayWith(socket(1, () => { throw new Error("fermée"); })).deliver(command)).toBe(false);
    const relay = relayWith(socket(1));
    const pending = relay.deliver(command);
    relay.webSocketMessage(null, "{abîmé");
    relay.webSocketMessage(null, '{"ack":"autre"}');
    await vi.advanceTimersByTimeAsync(ACK_TIMEOUT);
    expect(await pending).toBe(false);
    expect(relay.waiting.size).toBe(0);
  });

  it("laisse l'application répondre, sinon dit qu'elle n'est pas joignable ; les boutons du calendrier n'y passent pas", async () => {
    const { publicKey, privateKey } = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
    const hex = (buffer) => Buffer.from(buffer).toString("hex");
    env.DISCORD_PUBLIC_KEY = hex(await crypto.subtle.exportKey("raw", publicKey));
    const call = async (body) => worker.fetch(new Request("https://w.test/", { method: "POST", body, headers: {
      "X-Signature-Ed25519": hex(await crypto.subtle.sign("Ed25519", privateKey, new TextEncoder().encode(`1${body}`))), "X-Signature-Timestamp": "1",
    } }), env);
    let status = 200;
    const delivered = [];
    env.RELAY = { idFromName: (n) => n, get: () => ({ fetch: async (_, init) => { delivered.push(init.body); return new Response(null, { status }); } }) };

    const taken = await call(command);
    expect([taken.status, await taken.text()]).toEqual([202, ""]);
    expect(delivered).toEqual([command]);
    status = 503;
    expect(await (await call(command)).json()).toMatchObject({ type: 4, data: { flags: 64, embeds: [{ title: "RenCodeX n'est pas joignable" }] } });
    env.RELAY = undefined;
    expect((await call(command)).status).toBe(200);
    expect(await (await call(JSON.stringify({ type: 3, data: { custom_id: "open" } }))).json()).toMatchObject({ type: 4 });
    expect(delivered).toHaveLength(2);
  });
});

describe("contrôle depuis l'application", () => {
  const KEY = "cle-de-test";
  const call = async (body, key = KEY) => {
    const res = await worker.fetch(new Request("https://w.test/control", { method: body ? "POST" : "GET", body: body && JSON.stringify(body), headers: { Authorization: `Bearer ${key}` } }), env);
    return { status: res.status, body: await res.json() };
  };
  beforeEach(() => { env.CALENDAR_KEY = KEY; vi.useFakeTimers({ now: MONDAY, toFake: ["Date"] }); });

  it("demande la clé, et refuse une action inconnue", async () => {
    expect((await call(null, "autre")).status).toBe(401);
    expect((await call({ action: "pause" }, "autre")).status).toBe(401);
    for (const body of [{ action: "effacer" }, { action: "refresh" }, { action: "refresh", step: 9 }]) expect((await call(body)).status).toBe(400);
    expect((await worker.fetch(new Request("https://w.test/relay", { headers: { Upgrade: "websocket" } }), { ...env, RELAY: {} })).status).toBe(401);
    expect(env.CALENDAR.writes).toBe(0);
  });

  it("donne l'état, avec l'identifiant du bot mais jamais son token", async () => {
    fakeNetwork();
    await receive();
    env.DISCORD_BOT_TOKEN = `${btoa("123456789012345678")}.abc.secret`;
    await run(env, MONDAY);
    const { body } = await call();
    expect(body).toMatchObject({ paused: false, passAt: MONDAY, error: null, publishedAt: MONDAY, updatedAt: null, botId: "123456789012345678", relay: false });
    expect(body).toMatchObject({ day: "2026-12-28", settings: { channel: CHANNEL, hour: 0, sources: { anime: true, series: true, movies: true }, list: { release: true, postpone: true, weekly: false, mention: false, userId: "" } } });
    expect(body.today.map((e) => e.title)).toEqual(["Anime"]);
    expect(body.history).toEqual([{ at: MONDAY, kind: "daily", text: "1 sortie", channel: CHANNEL }]);
    expect(JSON.stringify(body)).not.toContain("secret");
  });

  it("en pause, continue de lire sans publier ; reprend tout de suite", async () => {
    const net = fakeNetwork();
    await receive();
    expect((await call({ action: "pause" })).body.paused).toBe(true);
    await run(env, MONDAY + QUARTER);
    expect(net.calls).toHaveLength(0);
    expect(await env.CALENDAR.get("entries", "json")).toHaveLength(1);
    expect((await call({ action: "resume" })).body).toMatchObject({ paused: false, publishedAt: MONDAY });
    expect(net.calls.map((c) => c.method)).toEqual(["POST"]);
  });

  it("actualise une source et met à jour le message ; republie sans laisser de double", async () => {
    const net = fakeNetwork();
    await receive();
    await run(env, MONDAY);
    expect((await call({ action: "refresh", step: 1 })).body.updatedAt).toBe(MONDAY);
    expect((await call({ action: "republish" })).status).toBe(200);
    expect(net.calls.map((c) => `${c.method} ${c.path.split("/messages")[1]}`)).toEqual(["POST ", "PATCH /m1", "POST ", "DELETE /m1"]);
    expect((await env.CALENDAR.get("daily", "json")).messageId).toBe("m3");
  });

  it("change le salon sans laisser de double, et garde l'ancien si le bot ne peut pas écrire dans le nouveau", async () => {
    const OTHER = "333333333333333333";
    const net = fakeNetwork();
    await receive();
    await run(env, MONDAY);
    net.onDiscord = (c) => (c.path.includes(OTHER) ? json({ message: "Missing Access" }, 403) : null);
    expect((await call({ action: "settings", settings: { channel: OTHER } })).body.error).toContain("droits");
    expect((await call()).body.settings.channel).toBe(CHANNEL);
    net.onDiscord = undefined;
    net.calls.length = 0;
    expect((await call({ action: "settings", settings: { channel: OTHER } })).body.settings.channel).toBe(OTHER);
    expect(net.calls.map((c) => `${c.method} ${c.path.split("/channels/")[1]}`)).toEqual([`POST ${OTHER}/messages`, `DELETE ${CHANNEL}/messages/m1`]);
    // Secret changé depuis : le dernier choix gagne.
    env.DISCORD_CHANNEL_ID = "444444444444444444";
    expect((await call()).body.settings.channel).toBe("444444444444444444");
  });

  it("n'annonce que les sources choisies, sans rien retirer des boutons", async () => {
    const net = fakeNetwork();
    await receive();
    await run(env, MONDAY + QUARTER);
    expect((await call({ action: "settings", settings: { sources: { anime: false } } })).body.settings.sources).toEqual({ anime: false, series: true, movies: true });
    const text = net.calls.at(-1).body.embeds[0].description;
    expect(text).toContain("Série");
    expect(text).not.toContain("Anime**");
    const page = await handleInteraction({ type: 3, data: { custom_id: "open" } }, env, MONDAY);
    expect(page.data.embeds[0].description).toContain("Anime");
  });

  it("passe au nouveau jour à l'heure choisie (heure de Paris)", async () => {
    fakeNetwork();
    await receive([anime, { ...anime, day: "2026-12-29", detail: "Épisode 4" }]);
    await run(env, MONDAY);
    await call({ action: "settings", settings: { hour: 18 } });
    const day = async () => (await env.CALENDAR.get("daily", "json")).day;
    expect(await day()).toBe("2026-12-28");
    await run(env, Date.parse("2026-12-29T16:50:00Z")); // 17:50 à Paris
    expect(await day()).toBe("2026-12-28");
    await run(env, Date.parse("2026-12-29T17:05:00Z"));
    expect(await day()).toBe("2026-12-29");
    expect((await call()).body.history.map((h) => h.at)).toEqual([Date.parse("2026-12-29T17:05:00Z"), MONDAY]);
  });

  it("met en pause avec les réglages, teste un salon, et refuse une valeur invalide", async () => {
    const net = fakeNetwork();
    await receive();
    expect((await call({ action: "settings", paused: true, settings: { hour: 7 } })).body).toMatchObject({ paused: true, settings: { hour: 7 } });
    expect(net.calls).toHaveLength(0);
    expect((await call({ action: "test", channel: CHANNEL })).status).toBe(200);
    expect(net.calls[0].body.embeds[0].title).toBe("Test du calendrier");
    for (const settings of [{ hour: 24 }, { hour: "7" }, { channel: "abc" }]) expect((await call({ action: "settings", settings })).status).toBe(502);
    expect((await call()).body.settings.hour).toBe(7);
  });

  it("dit pourquoi une action a échoué, et garde l'erreur du dernier passage", async () => {
    const net = fakeNetwork({ tmdbStatus: 503 });
    await receive();
    const failed = await call({ action: "refresh", step: 1 });
    expect(failed.status).toBe(502);
    expect(failed.body.error).toContain("503");
    expect((await call()).body.error).toContain("503");
    net.onDiscord = () => json({ code: 50001, message: "Missing Access" }, 403);
    expect((await call({ action: "republish" })).body.error).toContain("droits");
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
