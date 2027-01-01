// RenCodeX — calendrier des sorties en streaming sur Discord : message du jour et navigation sur 5 semaines.
//
// Les séries et les films sont lus ici, chez TMDB. Les animes viennent de l'application, qui les lit chez AniList : un
// seul calendrier des animes à maintenir. Application fermée : le dernier calendrier reçu continue de servir.
//
// Deux entrées :
//   scheduled : lit une source par passage, puis modifie LE message du jour si son contenu change.
//   fetch     : reçoit les clics sur les boutons (POST, signés par Discord) et répond en lecture seule à l'onglet
//               Sorties de l'application : la liste (GET /calendar.json) et la fiche d'une série ou d'un film DU
//               CALENDRIER (GET /title/series:123/2026-12-29). Adresses publiques.
//               Avec la clé CALENDAR_KEY : PUT /anime (animes de l'application), PUT /followed (« Ma liste »), GET et POST /control (état et
//               contrôle depuis la page Bot Discord), GET /relay (connexion de l'application, voir relay.js).
//
// Un seul bot peut servir au calendrier et à l'application (`npm run fusionner`) : Discord envoie alors tout ici. Le
// Worker répond aux boutons du calendrier, même PC éteint, et transmet le reste à l'application par le relais.
//
// Secrets (posés par `npm run secrets`) : DISCORD_BOT_TOKEN, DISCORD_CHANNEL_ID, DISCORD_PUBLIC_KEY, TMDB_API_KEY ;
// CALENDAR_KEY (posé par `npm run lier`) : sans lui, l'envoi des animes est refusé et le reste fonctionne.
// Stockage KV CALENDAR : entries (séries et films), app-anime (animes reçus), updated (dernière lecture réussie), shows et seasons (séries), daily (message du jour), control (pause), settings (salon, heure, sources, alertes de Ma liste), followed (titres suivis), list-state (alertes déjà envoyées), history (derniers envois), status (dernier passage), emojis (logos), title:… (fiches, 24 h).

import { FILTERS, LIST_KINDS, SOURCES, addDays, calendarDays, dayKey, mergeEntries, parisHour, parseAnime, renderDaily, renderList, renderPage } from "./calendar.js";
import { LIST_DEFAULTS, listNews, parseFollowed } from "./followed.js";
export { Relay } from "./relay.js";
import { readMovies, readSeasons, readShows, readTitle, seriesEntries } from "./sources.js";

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
async function publish(env, channel, messageId, payload) {
  const path = `/channels/${channel}/messages`;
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

// ── Réglages faits dans l'application ───────────────────────────────────────

const DEFAULTS = { hour: 0, sources: Object.fromEntries(Object.keys(SOURCES).map((s) => [s, true])) };

/**
 * `channel` : salon à utiliser. Celui choisi dans l'application remplace le secret, jusqu'à ce que le secret change
 * (`npm run secrets` ou `npm run fusionner` relancé avec un autre salon) : le dernier choix gagne.
 */
async function loadSettings(env) {
  const secret = channelId(env.DISCORD_CHANNEL_ID);
  const saved = await load(env, "settings", {});
  return {
    ...DEFAULTS, ...saved, sources: { ...DEFAULTS.sources, ...saved.sources }, list: { ...LIST_DEFAULTS, ...saved.list },
    channel: saved.channel && saved.secret === secret ? saved.channel : secret, secret,
  };
}

/** Réglages reçus, champ par champ, appliqués aux actuels. Lève une erreur lisible si une valeur est refusée. */
function mergeSettings(current, raw) {
  const next = { ...current, sources: { ...current.sources }, list: { ...current.list } };
  if (raw.channel !== undefined) {
    if (typeof raw.channel !== "string" || !/^\d{17,20}$/.test(raw.channel)) throw new Error("salon invalide");
    next.channel = raw.channel;
  }
  if (raw.hour !== undefined) {
    if (!Number.isInteger(raw.hour) || raw.hour < 0 || raw.hour > 23) throw new Error("heure invalide");
    next.hour = raw.hour;
  }
  for (const source of Object.keys(SOURCES)) if (typeof raw.sources?.[source] === "boolean") next.sources[source] = raw.sources[source];
  for (const option of ["release", "postpone", "weekly", "mention"]) if (typeof raw.list?.[option] === "boolean") next.list[option] = raw.list[option];
  if (raw.list?.userId !== undefined) {
    if (typeof raw.list.userId !== "string" || !/^(?:\d{17,20})?$/.test(raw.list.userId)) throw new Error("personne à mentionner invalide");
    next.list.userId = raw.list.userId;
  }
  return next;
}

/** Jour du message : le nouveau jour n'est affiché qu'à partir de l'heure choisie. */
function shownDay(settings, daily, now) {
  const today = dayKey(now);
  return daily.day && daily.day < today && parisHour(now) < settings.hour ? addDays(today, -1) : today;
}

const HISTORY_MAX = 20;
/** Derniers envois, pour la page Bot Discord. */
async function remember(env, sent) {
  await save(env, "history", [sent, ...(await load(env, "history", []))].slice(0, HISTORY_MAX));
}

/** Logos envoyés par `npm run secrets`, sous la forme { nom : identifiant }. */
async function refreshEmojis(env) {
  // Cette adresse n'accepte pas « @me » : il faut l'identifiant du bot.
  const app = await discord(env.DISCORD_BOT_TOKEN, "GET", "/applications/@me");
  const list = app.ok ? await discord(env.DISCORD_BOT_TOKEN, "GET", `/applications/${app.json.id}/emojis`) : app;
  if (list.ok) await save(env, "emojis", Object.fromEntries(list.json.items.map((e) => [e.name, e.id])));
  else console.warn(`Logos non lus, noms écrits en toutes lettres : ${discordError(list).message}`);
}

/**
 * Séries et films, avec les animes de l'application. Ceux-ci ont leur propre clé : un passage planifié, qui relit puis
 * réécrit `entries`, ne peut pas effacer un envoi arrivé entre-temps. Avant le premier envoi, `entries` contient encore
 * les animes lus par l'ancienne version : ils servent jusque-là.
 */
const withAnime = (entries, anime) => (anime ? [...entries.filter((e) => e.source !== "anime"), ...anime] : entries);

const allEntries = async (env) => withAnime(...(await Promise.all([load(env, "entries", []), load(env, "app-anime", null)])));

/** Une étape par passage (:05, :20, :35, :50), pour rester sous les 50 requêtes et le temps de calcul gratuits. */
const STEPS = [
  // Aucune source à lire : ce passage publie surtout le nouveau jour, à 00:05.
  async function logos(env) {
    await refreshEmojis(env);
    return null;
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

/** `asked` : étape demandée depuis l'application ; sinon celle de l'heure. */
export async function run(env, time, asked) {
  const step = asked ?? stepAt(time);
  for (const name of SECRETS) if (!env[name]?.trim()) throw new Error(`Secret manquant : ${name}`);
  const settings = await loadSettings(env); // salon refusé tout de suite, avant de lire les sources
  const now = new Date(time).getTime();
  const today = dayKey(now);
  const days = calendarDays(today);
  const [stored, anime] = await Promise.all([load(env, "entries", []), load(env, "app-anime", null)]);

  // Une source en panne n'empêche pas de passer au jour suivant avec les données connues.
  let entries = stored;
  let readError = null;
  try {
    const read = await step(env, { days, now });
    if (read) {
      entries = mergeEntries(anime ? stored.filter((e) => e.source !== "anime") : stored, read.fresh, read.source, today, days);
      if (JSON.stringify(entries) !== JSON.stringify(stored)) await save(env, "entries", entries);
      await save(env, "updated", now);
    }
  } catch (e) {
    readError = e;
  }

  let publishError = null;
  const { paused } = await load(env, "control", {});
  try {
    if (!paused) await publishDaily(env, settings, withAnime(entries, anime), now);
  } catch (e) {
    publishError = e;
  }
  // Passages planifiés seulement : deux demandes rapprochées liraient le même suivi et préviendraient deux fois.
  if (!asked) {
    try {
      await publishList(env, settings, withAnime(entries, anime), now, !!paused);
    } catch (e) {
      publishError ??= e;
    }
  }
  const error = publishError ?? readError;
  await save(env, "status", { at: now, error: error?.message ?? null });
  // Signalé en dernier : le passage apparaît en erreur dans Cloudflare, sans avoir bloqué la publication.
  if (error) throw error;
}

/** Alertes de « Ma liste ». Chaque message envoyé est noté aussitôt : un échec ensuite ne le renvoie pas. */
async function publishList(env, settings, entries, now, paused) {
  const [followed, stored] = await Promise.all([load(env, "followed", []), load(env, "list-state", null)]);
  if (!followed.length && !stored) return;
  const { next, messages } = listNews(entries, followed, settings.list, settings.hour, stored ?? {}, now, paused);
  const emojis = messages.length ? await load(env, "emojis", {}) : {};
  let written = JSON.stringify(stored);
  const keep = async () => {
    const text = JSON.stringify(next);
    if (text !== written) await env.CALENDAR.put("list-state", text);
    written = text;
  };
  let failed = null;
  for (const { kind, list, done } of messages) {
    try {
      await publish(env, settings.channel, null, renderList(kind, list, emojis, settings.list.mention ? settings.list.userId : ""));
      done(next);
      await keep();
      await remember(env, { at: now, kind: `list_${kind}`, text: LIST_KINDS[kind].title(list.length), channel: settings.channel });
    } catch (e) {
      failed ??= e;
    }
  }
  await keep();
  if (failed) throw failed;
}

/** Envoie ou modifie le message du jour si son contenu a changé. `anew` : nouveau message, l'ancien est supprimé. */
async function publishDaily(env, settings, entries, now, anew = false) {
  // Rien de lu depuis l'installation : on attend un passage réussi plutôt que d'annoncer « aucune sortie ».
  if (!entries.length) return;
  const daily = await load(env, "daily", {});
  const day = shownDay(settings, daily, now);
  const shown = entries.filter((e) => settings.sources[e.source]);
  const payload = renderDaily(shown, day, await load(env, "emojis", {}));
  const rendered = JSON.stringify(payload);
  if (!anew && rendered === daily.rendered) return;
  const messageId = await publish(env, settings.channel, anew ? null : daily.messageId, payload);
  await save(env, "daily", { messageId, rendered, at: now, day, channel: settings.channel });
  // Une simple mise à jour dans la journée n'est pas un nouvel envoi.
  if (messageId !== daily.messageId || day !== daily.day) {
    const count = shown.filter((e) => e.day === day).length;
    await remember(env, { at: now, kind: "daily", text: count ? `${count} sortie${count > 1 ? "s" : ""}` : "Aucune sortie", channel: settings.channel });
  }
  console.log(`Message du jour ${messageId === daily.messageId ? "mis à jour" : "envoyé"} (${entries.length} sorties au calendrier)`);
  if (anew && daily.messageId) {
    // Écrit par un ancien bot, ou déjà supprimé : il reste tel quel, sans bloquer le nouveau.
    await discord(env.DISCORD_BOT_TOKEN, "DELETE", `/channels/${daily.channel ?? settings.channel}/messages/${daily.messageId}`);
  }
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

  const [entries, anime, emojis] = await Promise.all([load(env, "entries", []), load(env, "app-anime", null), load(env, "emojis", {})]);
  const page = renderPage(withAnime(entries, anime), today, opening ? today : day, opening ? "all" : filter, emojis);
  // Le premier clic ouvre une réponse privée ; les suivants modifient cette réponse.
  return opening ? { type: REPLY, data: { ...page, flags: EPHEMERAL } } : { type: UPDATE, data: page };
}

/** Ni un bouton du calendrier, ni un appel de contrôle : c'est pour l'application, qui répond elle-même à Discord. */
async function forward(env, body) {
  const taken = env.RELAY && (await relay(env).fetch("https://relay/deliver", { method: "POST", body }).catch(() => null))?.ok;
  // Réponse vide attendue par Discord quand quelqu'un d'autre répond à l'interaction.
  if (taken) return new Response(null, { status: 202 });
  return Response.json({
    type: REPLY,
    data: { flags: EPHEMERAL, embeds: [{ color: 0x95a5a6, title: "RenCodeX n'est pas joignable", description: "L'application est fermée, ou son bot est arrêté. Seul le calendrier répond quand le PC est éteint." }] },
  });
}

/** Une seule instance : un seul PC est relié. */
const relay = (env) => env.RELAY.get(env.RELAY.idFromName("app"));

// ── Contrôle depuis l'application ───────────────────────────────────────────

/** Identifiant du bot, lisible dans la première partie du token. */
function botId(token) {
  try {
    return /^\d{17,20}$/.exec(atob(cleanToken(token).split(".")[0].replace(/-/g, "+").replace(/_/g, "/")))?.[0] ?? null;
  } catch {
    return null;
  }
}

async function controlState(env, known = {}) {
  const now = Date.now();
  const [settings, history, entries, anime, control, status, daily, updated, animeAt, connected] = await Promise.all([
    loadSettings(env), load(env, "history", []), load(env, "entries", []), load(env, "app-anime", null),
    known.control ?? load(env, "control", {}), load(env, "status", {}), load(env, "daily", {}), load(env, "updated", null), load(env, "app-anime-at", null),
    env.RELAY ? relay(env).fetch("https://relay/status").then((r) => r.json()).then((s) => s.connected).catch(() => false) : false,
  ]);
  const day = shownDay(settings, daily, now);
  return {
    // Sorties du jour, toutes sources : l'application montre l'aperçu du message, réglages non enregistrés compris.
    day, today: withAnime(entries, anime).filter((e) => e.day === day).map(({ id, source, title, detail, platforms, pop, ts }) => ({ id, source, title, detail, platforms, pop, ts })),
    settings: { channel: settings.channel, hour: settings.hour, sources: settings.sources, list: settings.list }, history,
    paused: !!control.paused, passAt: status.at ?? null, error: status.error ?? null,
    publishedAt: daily.at ?? null, updatedAt: updated, animeAt, botId: botId(env.DISCORD_BOT_TOKEN), relay: connected,
  };
}

/** Message d'essai dans `channel` : il montre que le bot peut y écrire. */
async function sendTest(env, channel) {
  const sent = await discord(env.DISCORD_BOT_TOKEN, "POST", `/channels/${channel}/messages`, {
    embeds: [{ color: 0x95a5a6, title: "Test du calendrier", description: "Le bot peut écrire ici. Le message du jour sera publié dans ce salon." }],
    allowed_mentions: { parse: [] },
  });
  if (!sent.ok) throw discordError(sent);
}

/** `refresh` lit UNE source (`step` 0 à 3), comme un passage planifié : les lire toutes dépasserait la limite gratuite. */
async function control(request, env) {
  if (!(await hasKey(request, env.CALENDAR_KEY))) return Response.json({ error: "clé refusée" }, { status: 401 });
  if (request.method === "GET") return Response.json(await controlState(env));
  const { action, step, settings: wanted, paused, channel } = await request.json().catch(() => ({}));
  const now = Date.now();
  let known;
  try {
    if (action === "pause" || action === "resume") {
      known = { control: { paused: action === "pause" } };
      await save(env, "control", known.control);
    } else if (action === "refresh" && STEPS[step]) {
      await run(env, now, STEPS[step]);
    } else if (action === "test") {
      await sendTest(env, mergeSettings(await loadSettings(env), { channel }).channel);
    } else if (action === "settings") {
      const current = await loadSettings(env);
      const next = mergeSettings(current, wanted ?? {});
      known = { control: { paused: typeof paused === "boolean" ? paused : !!(await load(env, "control", {})).paused } };
      // Publié avant d'être enregistré : un salon où le bot ne peut pas écrire est refusé, l'ancien reste en service.
      if (!known.control.paused) await publishDaily(env, next, await allEntries(env), now, next.channel !== current.channel);
      await save(env, "settings", next);
      await save(env, "control", known.control);
    } else if (action !== "republish") {
      return Response.json({ error: "action inconnue" }, { status: 400 });
    }
    if (action === "resume" || action === "republish") {
      await publishDaily(env, await loadSettings(env), await allEntries(env), now, action === "republish");
    }
  } catch (e) {
    return Response.json({ error: e.message }, { status: 502 });
  }
  return Response.json(await controlState(env, known));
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

// ── Animes envoyés par l'application ────────────────────────────────────────

/** Cinq semaines d'animes pèsent une cinquantaine de Ko. */
const MAX_BODY = 1_000_000;

const digest = async (text) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));

/** Comparaison des empreintes, en temps constant : la durée de la réponse ne dit rien de la clé. */
async function hasKey(request, expected) {
  const key = expected?.trim();
  if (!key) return false;
  const [given, wanted] = await Promise.all([digest(request.headers.get("Authorization") ?? ""), digest(`Bearer ${key}`)]);
  return given.reduce((diff, byte, i) => diff | (byte ^ wanted[i]), 0) === 0;
}

/** Remplace tous les animes. Refusée, la liste précédente reste ; le message du jour suit au prochain passage. */
async function receiveAnime(request, env) {
  if (!(await hasKey(request, env.CALENDAR_KEY))) return Response.json({ error: "clé refusée" }, { status: 401 });
  const body = await request.text();
  if (body.length > MAX_BODY) return Response.json({ error: "liste trop longue" }, { status: 413 });
  let anime = null;
  try {
    anime = parseAnime(JSON.parse(body));
  } catch {
    /* JSON illisible : même réponse qu'une liste invalide */
  }
  if (!anime) return Response.json({ error: "liste invalide" }, { status: 400 });
  await save(env, "app-anime", anime);
  await save(env, "app-anime-at", Date.now());
  return Response.json({ received: anime.length });
}

/** Remplace « Ma liste ». Vide : plus aucune alerte. */
async function receiveFollowed(request, env) {
  if (!(await hasKey(request, env.CALENDAR_KEY))) return Response.json({ error: "clé refusée" }, { status: 401 });
  const body = await request.text();
  if (body.length > MAX_BODY) return Response.json({ error: "liste trop longue" }, { status: 413 });
  let followed = null;
  try {
    followed = parseFollowed(JSON.parse(body), await load(env, "followed", []), Date.now());
  } catch {
    /* JSON illisible : même réponse qu'une liste invalide */
  }
  if (!followed) return Response.json({ error: "liste invalide" }, { status: 400 });
  await save(env, "followed", followed);
  return Response.json({ received: followed.length });
}

export default {
  async scheduled(controller, env) {
    await run(env, controller.scheduledTime);
  },

  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (request.method === "GET") {
      if (pathname === "/calendar.json") return publicCalendar(env);
      const title = TITLE_PATH.exec(pathname);
      if (title) return publicTitle(env, title[1], title[2]);
    }
    if (request.method === "PUT" && pathname === "/anime") return receiveAnime(request, env);
    if (request.method === "PUT" && pathname === "/followed") return receiveFollowed(request, env);
    if (pathname === "/control" && ["GET", "POST"].includes(request.method)) return control(request, env);
    if (pathname === "/relay" && request.headers.get("Upgrade") === "websocket" && env.RELAY) {
      if (!(await hasKey(request, env.CALENDAR_KEY))) return new Response("Clé refusée", { status: 401 });
      return relay(env).fetch(new Request("https://relay/connect", request));
    }
    if (request.method !== "POST") return new Response("Not found", { status: 404 });
    const body = await request.text();
    if (!(await isFromDiscord(request, body, env.DISCORD_PUBLIC_KEY))) return new Response("Signature invalide", { status: 401 });
    const response = await handleInteraction(JSON.parse(body), env, Date.now());
    return response ? Response.json(response) : forward(env, body);
  },
};
