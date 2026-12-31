// Calendrier des sorties : dates, fusion et rendu Discord. Fonctions PURES, sans réseau.
//
// Une sortie : { id, source, day, title, detail, platforms, pop, ts?, poster?, mark? }
//   id     : « anime:123 » (identifiant AniList), « series:123 » ou « movies:123 » (identifiant TMDB)
//   day    : « AAAA-MM-JJ » (heure de Paris)
//   pop    : popularité, comparable seulement au sein d'une même source
//   ts     : heure de diffusion en secondes Unix (animes uniquement)
//   poster : adresse de l'affiche (TMDB ou AniList), pour l'onglet Sorties de l'application
//   mark   : « start », « end » ou « all » (début, fin ou saison entière), pour l'application
// L'application lit cette forme (`src/lib/stores/app/releasesModel.ts`) : ne pas renommer un champ sans elle. Les
// animes font le chemin inverse : l'application les lit chez AniList et les envoie sous cette même forme.

export const TIME_ZONE = "Europe/Paris";

export const SOURCES = {
  anime: { label: "Animes", icon: "🌸", url: (id) => `https://anilist.co/anime/${id}` },
  series: { label: "Séries", icon: "📺", url: (id) => `https://www.themoviedb.org/tv/${id}?language=fr-FR` },
  movies: { label: "Films", icon: "🎬", url: (id) => `https://www.themoviedb.org/movie/${id}?language=fr-FR` },
};

/** Le calendrier couvre deux semaines avant et deux semaines après la semaine en cours. */
const WEEKS_AROUND = 2;
export const PAGES = (WEEKS_AROUND * 2 + 1) * 7;

const COLOR = 0x9b59b6; // violet des statistiques de l'app (`discord_embed.rs`)
/** Le message public reste court ; le détail complet est dans le calendrier. */
const DAILY_MAX = 10;
/** Discord limite la description d'un embed à 4096 caractères ; on garde une marge pour l'en-tête et « + N autres ». */
const LIST_BUDGET = 3700;
const TITLE_MAX = 80;
const CREDITS = "TMDB, JustWatch et AniList";
const TIME_CREDIT = "-# Heure des animes : diffusion d'origine, d'après [AniList](https://anilist.co)";

const dayKeyFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
});
const longDay = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
const shortDay = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", day: "numeric", month: "short" });

// Intl écrit « 1 janvier » ; l'usage est « 1er janvier ».
const frenchDate = (format, day) => format.format(new Date(day)).replace(/(^| )1 /, "$11er ");

/** Jour à Paris d'un instant (Date ou millisecondes) : « 2026-12-28 ». */
export const dayKey = (instant) => dayKeyFormat.format(instant);

const hourFormat = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", hourCycle: "h23" });
/** Heure à Paris d'un instant (0 à 23). */
export const parisHour = (instant) => Number(hourFormat.format(instant));

export function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Les 35 jours du calendrier, du lundi au dimanche, autour de la semaine qui contient `today`. */
export function calendarDays(today) {
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // lundi = 0
  const first = addDays(today, -weekday - WEEKS_AROUND * 7);
  return Array.from({ length: PAGES }, (_, i) => addDays(first, i));
}

/**
 * Remplace les sorties d'une source par celles qui viennent d'être lues, et oublie les jours hors calendrier.
 * Les jours passés sont conservés : TMDB ne redonne pas toujours un épisode déjà diffusé.
 */
export function mergeEntries(stored, fresh, source, today, days) {
  const key = (e) => `${e.id}|${e.day}`;
  const freshKeys = new Set(fresh.map(key));
  const kept = stored.filter((e) => e.day >= days[0] && (e.source !== source || (e.day < today && !freshKeys.has(key(e)))));
  return [...kept, ...fresh];
}

const MAX_ANIME = 1000;
const POSTER_HOST = "https://s4.anilist.co/";
const isText = (v, max) => typeof v === "string" && v.trim() !== "" && v.length <= max;

/**
 * Relit les animes envoyés par l'application, champ par champ : rien d'autre n'entre dans le stockage. `null` si la
 * liste est vide ou si une sortie est illisible : l'appelant garde alors la liste précédente.
 */
export function parseAnime(raw) {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ANIME) return null;
  const list = [];
  for (const e of raw) {
    const valid = e && typeof e === "object" && typeof e.id === "string" && /^anime:\d{1,10}$/.test(e.id)
      && typeof e.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.day) && isText(e.title, 500) && isText(e.detail, 100)
      && Array.isArray(e.platforms) && e.platforms.length <= 10 && e.platforms.every((p) => isText(p, 50)) && Number.isFinite(e.pop);
    if (!valid) return null;
    list.push({
      id: e.id, source: "anime", day: e.day, title: e.title, detail: e.detail, platforms: e.platforms, pop: e.pop,
      ...(Number.isSafeInteger(e.ts) && { ts: e.ts }),
      ...(typeof e.poster === "string" && e.poster.startsWith(POSTER_HOST) && { poster: e.poster }),
      ...(["start", "end", "all"].includes(e.mark) && { mark: e.mark }),
    });
  }
  return list;
}

/** Titre sur une ligne, tronqué, sans mise en forme Discord involontaire. */
export function cleanTitle(raw) {
  const chars = [...raw.replace(/\s+/g, " ").trim()];
  const cut = chars.length > TITLE_MAX ? `${chars.slice(0, TITLE_MAX - 1).join("").trimEnd()}…` : chars.join("");
  return cut.replace(/[\\*_~`|<>[\]]/g, "\\$&");
}

/** Titre et texte d'historique des messages de « Ma liste ». */
export const LIST_KINDS = {
  release: { icon: "🔔", title: (n) => (n > 1 ? `${n} sorties de votre liste` : "Une sortie de votre liste") },
  postpone: { icon: "📅", title: (n) => (n > 1 ? `${n} dates modifiées dans votre liste` : "Une date modifiée dans votre liste") },
  weekly: { icon: "🗓️", title: (n) => `Votre semaine : ${n} sortie${n > 1 ? "s" : ""}` },
};

/** « lundi 4 janvier 2027 à 17:30 » : l'heure s'affiche dans le fuseau de chacun. */
const when = ({ day, ts }) => `${frenchDate(longDay, day)}${ts ? ` à <t:${ts}:t>` : ""}`;

/** Message de « Ma liste » : sorties, reports (`was` : ancienne date) ou semaine, par date. `userId` : personne à mentionner. */
export function renderList(kind, entries, emojis, userId) {
  const sorted = [...entries].sort((a, b) => a.day.localeCompare(b.day) || (a.ts ?? 0) - (b.ts ?? 0) || a.id.localeCompare(b.id));
  const lines = [];
  let budget = LIST_BUDGET;
  let day = "";
  for (const e of sorted) {
    const head = kind === "weekly" && e.day !== day ? `**${frenchDate(longDay, e.day)}**\n` : "";
    const line = head + (kind === "postpone"
      ? `${entryBlock({ ...e, ts: undefined }, emojis)}\n~~${when(e.was)}~~\n➡️ ${when(e)}`
      : entryBlock(e, emojis));
    if (line.length + 2 > budget) break;
    budget -= line.length + 2;
    day = e.day;
    lines.push(line);
  }
  const hidden = sorted.length - lines.length;
  if (hidden) lines.push(`-# + ${hidden} autre${hidden > 1 ? "s" : ""}`);
  if (sorted.some((e) => e.ts)) lines.push(TIME_CREDIT);
  const { icon, title } = LIST_KINDS[kind];
  return {
    ...(userId && { content: `<@${userId}>` }),
    embeds: [{ title: `${icon} ${title(sorted.length)}`, description: lines.join("\n\n"), color: COLOR, footer: { text: CREDITS } }],
    allowed_mentions: { parse: [], ...(userId && { users: [userId] }) },
  };
}

/** Nom d'emoji d'une plateforme : « Disney+ » → « disney_plus » (Discord n'accepte que lettres, chiffres et _). */
export const emojiName = (platform) => platform.toLowerCase().replaceAll("+", " plus").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

/** `emojis` : { nom : identifiant } des logos du bot. Une plateforme sans logo est écrite en toutes lettres. */
export function entryBlock(e, emojis = {}) {
  const [source, id] = e.id.split(":");
  const logos = e.platforms.filter((p) => emojis[emojiName(p)]).map((p) => `<:${emojiName(p)}:${emojis[emojiName(p)]}>`);
  const named = e.platforms.filter((p) => !emojis[emojiName(p)]);
  const time = e.ts ? ` à <t:${e.ts}:t>` : "";
  return [
    `${logos.join("") || SOURCES[source].icon} **${cleanTitle(e.title)}**`,
    [`${e.detail}${time}`, named.join(", ")].filter(Boolean).join(" · "),
    `📎 [En voir plus](${SOURCES[source].url(id)})`,
  ].join("\n");
}

/** Ordre de priorité : le plus populaire de chaque source, puis le 2e de chaque source, etc. */
function byPriority(entries) {
  return Object.keys(SOURCES)
    .flatMap((source, s) =>
      entries
        .filter((e) => e.source === source)
        .sort((a, b) => b.pop - a.pop || a.id.localeCompare(b.id))
        .map((entry, rank) => ({ entry, rank, s })))
    .sort((a, b) => a.rank - b.rank || a.s - b.s)
    .map((r) => r.entry);
}

/** Fiches affichées : animes par heure, puis séries et films par popularité. Le surplus devient « + N autres ». */
function entryList(entries, emojis, max) {
  let budget = LIST_BUDGET;
  const shown = [];
  for (const e of byPriority(entries).slice(0, max)) {
    const block = entryBlock(e, emojis);
    if (block.length + 2 > budget) break;
    budget -= block.length + 2;
    shown.push({ e, block });
  }
  const order = Object.keys(SOURCES);
  shown.sort((a, b) =>
    order.indexOf(a.e.source) - order.indexOf(b.e.source) || (a.e.ts ?? 0) - (b.e.ts ?? 0) || b.e.pop - a.e.pop || a.e.id.localeCompare(b.e.id));
  const hidden = entries.length - shown.length;
  return [
    ...shown.map((s) => s.block),
    ...(hidden ? [`-# + ${hidden} autre${hidden > 1 ? "s" : ""}`] : []),
    ...(shown.some((s) => s.e.ts) ? [TIME_CREDIT] : []),
  ].join("\n\n");
}

const releases = (n) => (n === 0 ? "aucune sortie" : `**${n} sortie${n > 1 ? "s" : ""}**`);

const GREETINGS = [
  (n) => `Le programme du jour est prêt : ${releases(n)} en streaming.`,
  (n) => `Installez-vous confortablement, ${releases(n)} au programme aujourd'hui.`,
  (n) => `Nouvelle journée, nouveaux écrans : ${releases(n)} à découvrir.`,
];

const BUTTON = 2;
const ROW = 1;
const PRIMARY = 1;
const SECONDARY = 2;

/** Message public : les sorties du jour et le bouton du calendrier. */
export function renderDaily(entries, today, emojis) {
  const list = entries.filter((e) => e.day === today);
  const greet = GREETINGS[Math.floor(Date.parse(today) / 86_400_000) % GREETINGS.length];
  const intro = list.length ? greet(list.length) : "Aucune sortie annoncée aujourd'hui. Le calendrier montre la suite.";
  return {
    embeds: [{
      description: [`> 🗓️ **${frenchDate(longDay, today)}**\n> ${intro}`, entryList(list, emojis, DAILY_MAX)].filter(Boolean).join("\n\n"),
      color: COLOR,
      footer: { text: `${CREDITS} • ${today}` },
    }],
    components: [{ type: ROW, components: [{ type: BUTTON, style: SECONDARY, custom_id: "open", label: "Voir 5 semaines", emoji: { name: "🗓️" } }] }],
    allowed_mentions: { parse: [] },
  };
}

export const FILTERS = ["all", ...Object.keys(SOURCES)];

/** Une page du calendrier privé. `day` est ramené dans les 35 jours ; `filter` : une source ou « all ». */
export function renderPage(entries, today, day, filter, emojis) {
  const days = calendarDays(today);
  const page = Math.max(0, Math.min(PAGES - 1, days.indexOf(day) === -1 ? (day < days[0] ? 0 : PAGES - 1) : days.indexOf(day)));
  const current = days[page];
  const ofDay = entries.filter((e) => e.day === current);
  const list = filter === "all" ? ofDay : ofDay.filter((e) => e.source === filter);
  const kind = filter === "all" ? "" : ` · ${SOURCES[filter].label}`;

  const go = (name, label, emoji, target) => ({
    type: BUTTON, style: SECONDARY, custom_id: `${name}:${days[target] ?? current}:${filter}`, label, emoji: { name: emoji }, disabled: target === page,
  });
  const show = (value) => ({
    type: BUTTON, style: value === filter ? PRIMARY : SECONDARY, custom_id: `show:${current}:${value}`, disabled: value === filter,
    label: value === "all" ? "Tout" : SOURCES[value].label, ...(value === "all" ? {} : { emoji: { name: SOURCES[value].icon } }),
  });

  return {
    embeds: [{
      description: [
        `> 🗓️ **${frenchDate(longDay, current)}** · ${current === today ? "Aujourd'hui" : `Jour ${page + 1}/${PAGES}`}${kind}\n> Cette journée ${list.length ? "compte" : "ne compte"} ${releases(list.length)}.`,
        entryList(list, emojis, Infinity),
      ].filter(Boolean).join("\n\n"),
      color: COLOR,
      footer: { text: `${CREDITS} • Du ${frenchDate(shortDay, days[0])} au ${frenchDate(shortDay, days.at(-1))} • Page ${page + 1}/${PAGES}` },
    }],
    components: [
      { type: ROW, components: [
        go("week-", "Semaine avant", "⏮️", Math.max(0, page - 7)),
        go("day-", "Avant", "⬅️", Math.max(0, page - 1)),
        go("day+", "Après", "➡️", Math.min(PAGES - 1, page + 1)),
        go("week+", "Semaine après", "⏭️", Math.min(PAGES - 1, page + 7)),
      ] },
      { type: ROW, components: FILTERS.map(show) },
    ],
    allowed_mentions: { parse: [] },
  };
}
