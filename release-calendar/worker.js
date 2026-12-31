// RenCodeX — calendrier des sorties en streaming sur Discord : message du jour et navigation sur 5 semaines.
//
// Deux entrées :
//   scheduled : lit une source par passage, puis modifie LE message du jour si son contenu change.
//   fetch     : reçoit les clics sur les boutons (POST, signés par Discord) et répond en lecture seule à l'onglet
//               Sorties de l'application : la liste (GET /calendar.json) et la fiche d'une série ou d'un film DU
//               CALENDRIER (GET /title/series:123/2026-12-29). Adresses publiques. Aucune autre route.
//
// Ce bot est DISTINCT de celui de l'application : Discord envoie les clics d'un bot à un seul endroit, et relier
// celui de RenCodeX à cette adresse couperait ses commandes.
//
// Secrets (posés par `npm run secrets`) : DISCORD_BOT_TOKEN, DISCORD_CHANNEL_ID, DISCORD_PUBLIC_KEY, TMDB_API_KEY.
// Stockage KV CALENDAR : entries (sorties), updated (dernière lecture réussie), shows et seasons (séries), daily (message du jour), emojis (logos), title:… (fiches, 24 h).

import { FILTERS, calendarDays, dayKey, mergeEntries, renderDaily, renderPage } from "./calendar.js";
import { animeEntries, readAnime, readMovies, readSeasons, readShows, readTitle, seriesEntries } from "./sources.js";

const DISCORD = "https://discord.com/api/v10";
const SECRETS = ["DISCORD_BOT_TOKEN", "DISCORD_CHANNEL_ID", "DISCORD_PUBLIC_KEY", "TMDB_API_KEY"];

// ── Discord ─────────────────────────────────────────────────────────────────

/** Même nettoyage que l'app (`discord_bot::clean_token`) : espaces, guillemets et préfixe « Bot ». */
export const cleanToken = (raw) => (raw ?? "").trim().replace(/^["']+|["']+$/g, "").trim().replace(/^Bot /, "").trim();

/** Identifiant du salon : nombre seul, mention « <#…> » ou lien copié depuis Discord (…/channels/serveur/salon). */
export function channelId(raw) {
  const value = (raw ?? "").trim().replace(/^["']+|["']+$/g, "").trim();
  const id = /\/channels\/\d+\/(\d{17,20})(?:\/|$)/.exec(value)?.[1] ?? /^(?:<#)?(\d{17,20})>?$/.exec(value)?.[1];
  if (!id) throw new Error("DISCORD_CHANNEL_ID invalide : attendu l'identifiant du salon (17 à 20 chiffres) ou son lien");
  return id;
}

export async function discord(token, method, path, body) {
  const res = await fetch(`${DISCORD}${path}`, {
    method,
    headers: {
      Authorization: `Bot ${cleanToken(token)}`,
      "Content-Type": "application/json",
      "User-Agent": "DiscordBot (https://workers.cloudflare.com, 1.0)",
    },
    body: body && JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, json };
}

function discordError({ status, json }) {
  const hint = { 401: "token refusé", 403: "le bot n'a pas les droits dans ce salon", 404: "salon introuvable" }[status];
  return new Error(`Discord : HTTP ${status}${hint ? ` (${hint})` : ""} ${json.message ?? ""}`.trim());
}

/** Message supprimé, ou écrit par un autre bot : dans les deux cas, il faut en envoyer un nouveau. */
const NOT_EDITABLE = [10008, 50005];

/** Modifie le message du jour, ou l'envoie s'il n'existe pas (ou plus). Renvoie son identifiant. */
async function publish(env, messageId, payload) {
  const path = `/channels/${channelId(env.DISCORD_CHANNEL_ID)}/messages`;
  if (messageId) {
    const edited = await discord(env.DISCORD_BOT_TOKEN, "PATCH", `${path}/${messageId}`, payload);
    if (edited.ok) return messageId;
    if (!NOT_EDITABLE.includes(edited.json.code)) throw discordError(edited);
  }
  const sent = await discord(env.DISCORD_BOT_TOKEN, "POST", path, payload);
  if (!sent.ok) throw discordError(sent);
  return sent.json.id;
}

// ── Passages planifiés ──────────────────────────────────────────────────────

const load = async (env, key, fallback) => (await env.CALENDAR.get(key, "json")) ?? fallback;
const save = (env, key, value) => env.CALENDAR.put(key, JSON.stringify(value));

/** Logos envoyés par `npm run secrets`, sous la forme { nom : identifiant }. */
async function refreshEmojis(env) {
  // Cette adresse n'accepte pas « @me » : il faut l'identifiant du bot.
  const app = await discord(env.DISCORD_BOT_TOKEN, "GET", "/applications/@me");
  const list = app.ok ? await discord(env.DISCORD_BOT_TOKEN, "GET", `/applications/${app.json.id}/emojis`) : app;
  if (list.ok) await save(env, "emojis", Object.fromEntries(list.json.items.map((e) => [e.name, e.id])));
  else console.warn(`Logos non lus, noms écrits en toutes lettres : ${discordError(list).message}`);
}

/** Une étape par passage (:05, :20, :35, :50), pour rester sous les 50 requêtes et le temps de calcul gratuits. */
const STEPS = [
  async function anime(env, { days, now }) {
    await refreshEmojis(env);
    const shows = await readAnime(days, env.TMDB_API_KEY, await load(env, "anime", []), now);
    await save(env, "anime", shows);
    // Les fiches gardent aussi les épisodes passés : la liste est remplacée en entier.
    return { source: "anime", fresh: animeEntries(shows, days), whole: true };
  },
  async function series(env, { days, now }) {
    const shows = await readShows(days, env.TMDB_API_KEY, await load(env, "shows", []), new Date(now).getUTCHours());
    await save(env, "shows", shows);
    return { source: "series", fresh: seriesEntries(shows, await load(env, "seasons", {}), days) };
  },
  async function movies(env, { days }) {
    return { source: "movies", fresh: await readMovies(days, env.TMDB_API_KEY) };
  },
  async function seasons(env, { days, now }) {
    const shows = await load(env, "shows", []);
    const seasons = await readSeasons(shows, await load(env, "seasons", {}), env.TMDB_API_KEY, now);
    await save(env, "seasons", seasons);
    return { source: "series", fresh: seriesEntries(shows, seasons, days) };
  },
];

export const stepAt = (time) => STEPS[Math.floor(new Date(time).getUTCMinutes() / 15)];

export async function run(env, time) {
  for (const name of SECRETS) if (!env[name]?.trim()) throw new Error(`Secret manquant : ${name}`);
  channelId(env.DISCORD_CHANNEL_ID); // refusé tout de suite, avant de lire les sources
  const now = new Date(time).getTime();
  const today = dayKey(now);
  const days = calendarDays(today);
  const stored = await load(env, "entries", []);

  // Une source en panne n'empêche pas de passer au jour suivant avec les données connues.
  let entries = stored;
  let readError = null;
  try {
    const { source, fresh, whole } = await stepAt(now)(env, { days, now });
    entries = mergeEntries(whole ? stored.filter((e) => e.source !== source) : stored, fresh, source, today, days);
    if (JSON.stringify(entries) !== JSON.stringify(stored)) await save(env, "entries", entries);
    await save(env, "updated", now);
  } catch (e) {
    readError = e;
  }

  const daily = await load(env, "daily", {});
  // Rien de lu depuis l'installation : on attend un passage réussi plutôt que d'annoncer « aucune sortie ».
  if (entries.length) {
    const payload = renderDaily(entries, today, await load(env, "emojis", {}));
    const rendered = JSON.stringify(payload);
    if (rendered !== daily.rendered) {
      const messageId = await publish(env, daily.messageId, payload);
      await save(env, "daily", { messageId, rendered });
      console.log(`Message du jour ${messageId === daily.messageId ? "mis à jour" : "envoyé"} (${entries.length} sorties au calendrier)`);
    }
  }
  // Signalé en dernier : le passage apparaît en erreur dans Cloudflare, sans avoir bloqué la publication.
  if (readError) throw readError;
}

// ── Boutons ─────────────────────────────────────────────────────────────────

const PING = 1;
const COMPONENT = 3;
const REPLY = 4;
const UPDATE = 7;
const EPHEMERAL = 64;

const fromHex = (hex) => Uint8Array.from(hex.match(/../g) ?? [], (byte) => parseInt(byte, 16));

/** Discord signe chaque appel ; sans ce contrôle, n'importe qui pourrait se faire passer pour lui. */
async function isFromDiscord(request, body, publicKey) {
  const signature = request.headers.get("X-Signature-Ed25519");
  const timestamp = request.headers.get("X-Signature-Timestamp");
  if (!signature || !timestamp || !publicKey) return false;
  try {
    const key = await crypto.subtle.importKey("raw", fromHex(publicKey.trim()), "Ed25519", false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, fromHex(signature), new TextEncoder().encode(timestamp + body));
  } catch {
    return false;
  }
}

export async function handleInteraction(interaction, env, now) {
  if (interaction.type === PING) return { type: PING };
  if (interaction.type !== COMPONENT) return null;

  const today = dayKey(now);
  const [action, day, filter] = interaction.data.custom_id.split(":");
  const opening = action === "open";
  if (!opening && !(/^\d{4}-\d{2}-\d{2}$/.test(day) && FILTERS.includes(filter))) return null;

  const [entries, emojis] = await Promise.all([load(env, "entries", []), load(env, "emojis", {})]);
  const page = renderPage(entries, today, opening ? today : day, opening ? "all" : filter, emojis);
  // Le premier clic ouvre une réponse privée ; les suivants modifient cette réponse.
  return opening ? { type: REPLY, data: { ...page, flags: EPHEMERAL } } : { type: UPDATE, data: page };
}

// ── Lecture par l'application ───────────────────────────────────────────────

/** Le texte stocké est recopié tel quel : le relire coûterait du temps de calcul à chaque appel. */
async function publicCalendar(env) {
  const [entries, updated] = await Promise.all([env.CALENDAR.get("entries"), env.CALENDAR.get("updated")]);
  return new Response(`{"version":1,"updatedAt":${updated ?? "null"},"entries":${entries ?? "[]"}}`, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=900", // un passage toutes les 15 minutes
      "Access-Control-Allow-Origin": "*",
    },
  });
}

const TITLE_PATH = /^\/title\/((?:series|movies):\d{1,10})\/(\d{4}-\d{2}-\d{2})$/;
const TITLE_TTL = 24 * 60 * 60;

/**
 * Fiche lue chez TMDB au premier clic, puis gardée 24 h. Limitée aux sorties du calendrier : sans cela, n'importe qui
 * pourrait consulter tout TMDB avec notre clé, et remplir le stockage.
 */
async function publicTitle(env, id, day) {
  const reply = (body, status, maxAge) => new Response(body, {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": maxAge ? `public, max-age=${maxAge}` : "no-store", "Access-Control-Allow-Origin": "*" },
  });
  const entry = (await load(env, "entries", [])).find((e) => e.id === id && e.day === day);
  if (!entry) return reply('{"error":"absent du calendrier"}', 404);

  const key = `title:${id}:${entry.detail}`;
  const kept = await env.CALENDAR.get(key);
  if (kept) return reply(kept, 200, 3600);
  try {
    const details = await readTitle(entry, env.TMDB_API_KEY);
    if (!details) return reply('{"error":"inconnu de TMDB"}', 404);
    const body = JSON.stringify(details);
    // L'offre gratuite limite les écritures par jour : au-delà, la fiche s'affiche quand même.
    await env.CALENDAR.put(key, body, { expirationTtl: TITLE_TTL }).catch((e) => console.warn(`Fiche non gardée : ${e.message}`));
    return reply(body, 200, 3600);
  } catch (e) {
    console.warn(`Fiche ${id} : ${e.message}`);
    return reply('{"error":"TMDB indisponible"}', 502);
  }
}

export default {
  async scheduled(controller, env) {
    await run(env, controller.scheduledTime);
  },

  async fetch(request, env) {
    if (request.method === "GET") {
      const { pathname } = new URL(request.url);
      if (pathname === "/calendar.json") return publicCalendar(env);
      const title = TITLE_PATH.exec(pathname);
      if (title) return publicTitle(env, title[1], title[2]);
    }
    if (request.method !== "POST") return new Response("Not found", { status: 404 });
    const body = await request.text();
    if (!(await isFromDiscord(request, body, env.DISCORD_PUBLIC_KEY))) return new Response("Signature invalide", { status: 401 });
    const response = await handleInteraction(JSON.parse(body), env, Date.now());
    return response ? Response.json(response) : new Response("Interaction inconnue", { status: 400 });
  },
};
