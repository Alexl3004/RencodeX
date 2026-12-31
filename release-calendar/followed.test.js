import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { run } from "./worker.js";
import { LIST_DEFAULTS } from "./followed.js";

const CHANNEL = "222222222222222222";
const USER = "555555555555555555";
const KEY = "cle-de-test";
const at = (text) => Date.parse(text);
const SUNDAY = at("2026-12-27T10:05:00Z");
const TS = at("2026-12-28T16:30:00Z") / 1000;
const anime = { id: "anime:7", source: "anime", day: "2026-12-28", title: "Anime", detail: "Épisode 3", platforms: ["Crunchyroll"], pop: 9, ts: TS };
const film = { id: "movies:3", source: "movies", day: "2026-12-29", title: "Long film", detail: "Film · sortie numérique (VOD)", platforms: [], pop: 5 };

let env, sent, fail;
const kv = () => {
  const data = new Map();
  return { async get(k, type) { return data.has(k) ? (type === "json" ? JSON.parse(data.get(k)) : data.get(k)) : null; }, async put(k, v) { data.set(k, v); } };
};
const put = (key, value) => env.CALENDAR.put(key, JSON.stringify(value));
const options = (list, more = {}) => put("settings", { ...more, list: { ...LIST_DEFAULTS, ...list } });
const follow = (ids, key = KEY) =>
  worker.fetch(new Request("https://w.test/followed", { method: "PUT", body: JSON.stringify(ids), headers: { Authorization: `Bearer ${key}` } }), env);
/** Messages de « Ma liste », sans le message du jour (seul à avoir un bouton). */
const alerts = () => sent.filter((m) => !m.components).map((m) => m.embeds[0].title);
const pass = async (time) => { vi.setSystemTime(time); await run(env, time); };

beforeEach(async () => {
  sent = [];
  fail = false;
  env = { DISCORD_BOT_TOKEN: "a.b.c", DISCORD_CHANNEL_ID: CHANNEL, DISCORD_PUBLIC_KEY: "00", TMDB_API_KEY: "k", CALENDAR_KEY: KEY, CALENDAR: kv() };
  vi.useFakeTimers({ now: SUNDAY, toFake: ["Date"] });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url, init = {}) => {
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
    if (String(url).includes("/applications/")) return reply({ id: "777", items: [] });
    const body = JSON.parse(init.body);
    if (fail && !body.components) return reply({ message: "panne" }, 500);
    sent.push(body);
    return reply({ id: `m${sent.length}` });
  });
  await put("app-anime", [anime]);
  await put("entries", [film]);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("Ma liste : réception", () => {
  it("demande la clé et refuse une liste illisible, en gardant la précédente", async () => {
    expect((await follow(["anime:7"], "autre")).status).toBe(401);
    expect((await follow(["anime:7", "anime:7"])).status).toBe(200);
    for (const bad of [{}, ["7"], [3], ["anime:7|x"]]) expect((await follow(bad)).status).toBe(400);
    expect(await env.CALENDAR.get("followed", "json")).toEqual([{ id: "anime:7", at: SUNDAY }]);
  });

  it("garde le début du suivi, et oublie un titre retiré", async () => {
    await follow(["anime:7"]);
    vi.setSystemTime(SUNDAY + 1000);
    await follow(["anime:7", "movies:3"]);
    expect(await env.CALENDAR.get("followed", "json")).toEqual([{ id: "anime:7", at: SUNDAY }, { id: "movies:3", at: SUNDAY + 1000 }]);
    await follow([]);
    await pass(at("2026-12-28T16:50:00Z"));
    expect(alerts()).toEqual([]);
  });
});

describe("Ma liste : sorties", () => {
  it("prévient une seule fois, à l'heure du calendrier, pour les titres suivis seulement", async () => {
    await follow(["anime:7"]);
    await pass(at("2026-12-28T16:05:00Z"));
    expect(alerts()).toEqual([]);
    for (const time of ["2026-12-28T16:50:00Z", "2026-12-28T17:05:00Z", "2026-12-29T10:05:00Z"]) await pass(at(time));
    expect(alerts()).toEqual(["🔔 Une sortie de votre liste"]);
    const message = sent.find((m) => !m.components);
    expect(message.embeds[0].description).toContain(`Épisode 3 à <t:${TS}:t>`);
    expect(message).toMatchObject({ allowed_mentions: { parse: [] } });
    expect(message.content).toBeUndefined();
  });

  it("ne prévient pas de ce qui était sorti avant d'être suivi", async () => {
    vi.setSystemTime(at("2026-12-28T17:00:00Z"));
    await follow(["anime:7"]);
    await pass(at("2026-12-28T17:05:00Z"));
    expect(alerts()).toEqual([]);
  });

  it("attend l'heure d'envoi pour un film, et ne le réannonce pas si son libellé ou sa date change", async () => {
    await options({}, { hour: 18 });
    await follow(["movies:3"]);
    await pass(at("2026-12-29T16:05:00Z"));
    expect(alerts()).toEqual([]);
    await pass(at("2026-12-29T17:05:00Z"));
    await put("entries", [{ ...film, detail: "Film", day: "2026-12-30", platforms: ["Netflix"] }]);
    await pass(at("2026-12-30T18:05:00Z"));
    expect(alerts()).toEqual(["🔔 Une sortie de votre liste"]);
  });

  it("retente un envoi raté, et signale l'erreur", async () => {
    await follow(["anime:7"]);
    fail = true;
    await expect(pass(at("2026-12-28T16:50:00Z"))).rejects.toThrow("500");
    fail = false;
    await pass(at("2026-12-28T17:05:00Z"));
    expect(alerts()).toHaveLength(1);
  });

  it("éteinte ou en pause, n'annonce rien, même après avoir été rallumée", async () => {
    await follow(["anime:7", "movies:3"]);
    await options({ release: false });
    await pass(at("2026-12-28T16:50:00Z"));
    await options({ release: true });
    await put("control", { paused: true });
    await pass(at("2026-12-29T10:05:00Z"));
    await put("control", { paused: false });
    await pass(at("2026-12-29T11:05:00Z"));
    expect(alerts()).toEqual([]);
  });

  it("mentionne la personne choisie, et elle seule", async () => {
    await follow(["anime:7"]);
    await options({ mention: true, userId: USER });
    await pass(at("2026-12-28T16:50:00Z"));
    expect(sent.find((m) => !m.components)).toMatchObject({ content: `<@${USER}>`, allowed_mentions: { parse: [], users: [USER] } });
  });
});

describe("Ma liste : reports", () => {
  it("annonce une fois l'ancienne et la nouvelle date, puis la sortie à la nouvelle", async () => {
    await follow(["anime:7"]);
    await pass(SUNDAY);
    const later = { ...anime, day: "2027-01-04", ts: TS + 7 * 86_400 };
    await put("app-anime", [later]);
    await pass(at("2026-12-27T11:05:00Z"));
    await pass(at("2026-12-27T12:05:00Z"));
    expect(alerts()).toEqual(["📅 Une date modifiée dans votre liste"]);
    const text = sent.at(-1).embeds[0].description;
    expect(text).toContain(`~~lundi 28 décembre 2026 à <t:${TS}:t>~~`);
    expect(text).toContain(`lundi 4 janvier 2027 à <t:${later.ts}:t>`);
    await pass(at("2027-01-04T17:05:00Z"));
    expect(alerts().at(-1)).toBe("🔔 Une sortie de votre liste");
  });

  it("ignore un écart de moins de cinq minutes, et un report quand l'option est éteinte", async () => {
    await follow(["anime:7"]);
    await pass(SUNDAY);
    await put("app-anime", [{ ...anime, ts: TS + 120 }]);
    await pass(at("2026-12-27T11:05:00Z"));
    await options({ postpone: false });
    await put("app-anime", [{ ...anime, ts: TS + 3600 }]);
    await pass(at("2026-12-27T12:05:00Z"));
    await options({ postpone: true });
    await pass(at("2026-12-27T13:05:00Z"));
    expect(alerts()).toEqual([]);
  });

  it("reconnaît une sortie disparue du calendrier puis revenue à une autre date", async () => {
    await follow(["anime:7"]);
    await pass(SUNDAY);
    await put("app-anime", [{ ...anime, id: "anime:8" }]);
    await pass(at("2026-12-30T10:05:00Z"));
    await put("app-anime", [{ ...anime, day: "2027-01-11", ts: TS + 14 * 86_400 }]);
    await pass(at("2026-12-31T10:05:00Z"));
    expect(alerts()).toEqual(["📅 Une date modifiée dans votre liste"]);
  });
});

describe("Ma liste : semaine", () => {
  it("part le lundi à l'heure d'envoi, une seule fois", async () => {
    await follow(["anime:7", "movies:3"]);
    await options({ weekly: true, release: false }, { hour: 8 });
    await pass(at("2026-12-28T06:05:00Z"));
    expect(alerts()).toEqual([]);
    await pass(at("2026-12-28T07:05:00Z"));
    await pass(at("2026-12-28T08:05:00Z"));
    expect(alerts()).toEqual(["🗓️ Votre semaine : 2 sorties"]);
    expect(sent.at(-1).embeds[0].description).toMatch(/lundi 28 décembre 2026[^]*Anime[^]*mardi 29 décembre 2026[^]*Long film/);
  });

  it("activée en cours de lundi, attend le lundi suivant", async () => {
    await follow(["anime:7"]);
    await pass(at("2026-12-28T07:05:00Z"));
    await options({ weekly: true });
    await pass(at("2026-12-28T08:05:00Z"));
    expect(alerts()).toEqual([]);
  });
});
