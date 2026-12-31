// releasesModel.ts — calendrier des sorties en streaming (espace « Sorties »), logique pure.
//
// Séries et films : liste publique du Worker `release-calendar/` (le même qui alimente le bot Discord). Animes : AniList,
// lu directement (`animeReleases.ts`). Rien n'est envoyé, aucune clé n'est nécessaire.
// Jours « AAAA-MM-JJ » à l'heure de Paris, comme dans le Worker : 5 semaines, deux avant et deux après la semaine en cours.

/** Autorisée dans la CSP (tauri.conf.json, connect-src) : la changer ici sans la changer là-bas bloque la lecture. */
export const RELEASES_URL = "https://rencodex-release-calendar.rencodex.workers.dev/calendar.json";

const TIME_ZONE = "Europe/Paris";
const WEEKS_AROUND = 2;
export const WEEKS = WEEKS_AROUND * 2 + 1;
/** Ligne de la semaine en cours dans le calendrier. */
export const CURRENT_WEEK = WEEKS_AROUND;
const MAX_RELEASES = 2000;

export type ReleaseSource = "anime" | "series" | "movies";
export type SourceFilter = ReleaseSource | "all";
/** Début ou fin de saison ; « all » : saison entière mise en ligne le même jour. */
export type SeasonMark = "start" | "end" | "all";
export type MarkFilter = Exclude<SeasonMark, "all">;

export interface Release {
  /** « anime:123 », « series:123 » ou « movies:123 » (identifiant AniList ou TMDB). */
  id: string;
  source: ReleaseSource;
  day: string;
  title: string;
  /** « Saison 2 · Épisode 5 », « Épisode 12 », « Film »… */
  detail: string;
  platforms: string[];
  /** Popularité, comparable seulement au sein d'une même source. */
  pop: number;
  /** Heure de diffusion en secondes Unix (animes seulement). */
  ts?: number;
  poster?: string;
  mark?: SeasonMark;
}

/** Ce qu'on garde d'un titre suivi : assez pour l'afficher quand il n'est plus au calendrier. */
export interface FollowedTitle extends Pick<Release, "id" | "source" | "title" | "platforms" | "poster"> {
  /** Dernier jour de sortie connu (passé ou annoncé). */
  lastDay: string;
}

export interface ReleaseList {
  /** Dernière lecture des sources par le Worker (ms), `null` avant la première. */
  updatedAt: number | null;
  entries: Release[];
}

export interface ReleaseFilter {
  source: SourceFilter;
  platform: string | null;
  mark?: MarkFilter | null;
}

export const SOURCE_FILTERS: readonly { id: SourceFilter; label: string }[] = [
  { id: "all", label: "Toutes les sorties" },
  { id: "anime", label: "Animes" },
  { id: "series", label: "Séries" },
  { id: "movies", label: "Films" },
];

export const MARK_FILTERS: readonly { id: MarkFilter; label: string }[] = [
  { id: "start", label: "Débuts" },
  { id: "end", label: "Fins" },
];

// ── Lecture ──────────────────────────────────────────────────────────────────

/** Serveurs d'affiches autorisés par la CSP (img-src). */
const POSTER_HOSTS = ["https://image.tmdb.org/", "https://s4.anilist.co/"];

const isMark = (v: unknown): v is SeasonMark => v === "start" || v === "end" || v === "all";
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Champs communs à une sortie et à un titre suivi. */
function toWork(r: Record<string, unknown>): Omit<FollowedTitle, "lastDay"> | null {
  const id = typeof r.id === "string" ? /^(anime|series|movies):\d+$/.exec(r.id) : null;
  if (!id || typeof r.title !== "string" || !r.title.trim()) return null;
  const poster = r.poster;
  return {
    id: id[0],
    source: id[1] as ReleaseSource,
    title: r.title,
    platforms: Array.isArray(r.platforms) ? r.platforms.filter((p): p is string => typeof p === "string") : [],
    ...(typeof poster === "string" && POSTER_HOSTS.some((h) => poster.startsWith(h)) && { poster }),
  };
}

function toRelease(raw: unknown): Release | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const work = toWork(r);
  if (!work || !isDay(r.day)) return null;
  return {
    ...work,
    day: r.day,
    detail: typeof r.detail === "string" ? r.detail : "",
    pop: typeof r.pop === "number" ? r.pop : 0,
    ...(typeof r.ts === "number" && { ts: r.ts }),
    ...(isMark(r.mark) && { mark: r.mark }),
  };
}

/** Relit la réponse du Worker (ou sa copie locale) ; les sorties illisibles sont écartées. `null` : ce n'est pas un calendrier. */
export function parseReleases(raw: unknown): ReleaseList | null {
  if (!raw || typeof raw !== "object") return null;
  const { entries, updatedAt } = raw as Record<string, unknown>;
  if (!Array.isArray(entries)) return null;
  const seen = new Set<string>();
  const list: Release[] = [];
  for (const e of entries.slice(0, MAX_RELEASES)) {
    const release = toRelease(e);
    // Une œuvre n'a qu'une sortie par jour : clé des listes affichées.
    if (!release || seen.has(releaseKey(release))) continue;
    seen.add(releaseKey(release));
    list.push(release);
  }
  return { updatedAt: typeof updatedAt === "number" ? updatedAt : null, entries: list };
}

/** Le Worker lit les séries et les films l'un après l'autre : après son installation, il en manque pendant une heure. */
export const isComplete = (list: ReleaseList): boolean =>
  (["series", "movies"] as const).every((source) => list.entries.some((r) => r.source === source));

export const releaseKey = (r: Pick<Release, "id" | "day">): string => `${r.id}|${r.day}`;

// ── Jours ────────────────────────────────────────────────────────────────────

const parisDay = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const parisTime = new Intl.DateTimeFormat("fr-FR", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });
const utc = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", ...options });
const longDay = utc({ day: "numeric", month: "long" });
const weekdayLong = utc({ weekday: "long" });
const weekdayShort = utc({ weekday: "short" });

export const dayKey = (instant: number): string => parisDay.format(instant);

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Les cinq semaines affichées, du lundi au dimanche, autour de celle qui contient `today`. */
export function calendarWeeks(today: string): string[][] {
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // lundi = 0
  const first = addDays(today, -weekday - WEEKS_AROUND * 7);
  return Array.from({ length: WEEKS }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(first, w * 7 + d)));
}

/** « 28 décembre », « 1er janvier ». */
export const formatDay = (day: string): string => longDay.format(new Date(day)).replace(/^1 /, "1er ");
export const formatWeekday = (day: string): string => weekdayLong.format(new Date(day));
/** En-tête de colonne : « lun 28 ». */
export const formatColumn = (day: string): string => `${weekdayShort.format(new Date(day)).replace(".", "")} ${dayNumber(day)}`;
export const dayNumber = (day: string): number => Number(day.slice(8));

/** « aujourd'hui à 01:20 », « le 28 décembre à 23:50 ». */
export function formatUpdated(at: number, now: number): string {
  const day = dayKey(at);
  return `${day === dayKey(now) ? "aujourd'hui" : `le ${formatDay(day)}`} à ${parisTime.format(at)}`;
}

export const countLabel = (n: number): string => `${n === 0 ? "Aucune" : n} sortie${n > 1 ? "s" : ""}`;

// ── Filtres et regroupements ─────────────────────────────────────────────────

/** Tient lieu de plateforme pour les sorties qui n'en ont pas : films en sortie numérique. */
export const VOD = "VOD";
export const platformsOf = (r: Pick<Release, "platforms">): readonly string[] => (r.platforms.length > 0 ? r.platforms : [VOD]);

export function matchesFilter(r: Release, { source, platform, mark = null }: ReleaseFilter): boolean {
  return (source === "all" || r.source === source) && (platform === null || platformsOf(r).includes(platform))
    && (mark === null || r.mark === mark || r.mark === "all");
}

/** Sorties par jour : animes dans l'ordre de diffusion, puis le reste du plus au moins populaire. */
export function groupByDay(list: readonly Release[]): Map<string, Release[]> {
  const days = new Map<string, Release[]>();
  for (const r of list) {
    const day = days.get(r.day);
    if (day) day.push(r);
    else days.set(r.day, [r]);
  }
  for (const day of days.values()) day.sort((a, b) => (a.ts ?? Infinity) - (b.ts ?? Infinity) || b.pop - a.pop || a.title.localeCompare(b.title, "fr"));
  return days;
}

/** Plateformes présentes, de la plus fournie à la moins fournie. La plateforme choisie reste listée, même vide. */
export function platformCounts(list: readonly Release[], { source, platform, mark }: ReleaseFilter): { name: string; count: number }[] {
  const counts = new Map<string, number>(platform ? [[platform, 0]] : []);
  for (const r of list) {
    if (!matchesFilter(r, { source, platform: null, mark })) continue;
    for (const p of platformsOf(r)) counts.set(p, (counts.get(p) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "fr"));
}

/** Teinte d'un jour dans le calendrier, en % d'accent : 0 sans sortie, puis de 8 à 36 selon la charge. */
export const dayTint = (count: number, max: number): number => (count > 0 ? Math.round(8 + (count / Math.max(max, 1)) * 28) : 0);

// ── Recherche ────────────────────────────────────────────────────────────────

/** Mots comparables : sans accents ni majuscules, ligatures dépliées (« Cœur » se trouve avec « coeur »). */
export const searchWords = (text: string): string[] =>
  text.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().replaceAll("œ", "oe").replaceAll("æ", "ae").match(/[\p{L}\p{N}]+/gu) ?? [];

/** Titres dont chaque mot cherché commence un mot, dans n'importe quel ordre. Une ligne par titre. */
export function searchTitles(entries: readonly Release[], query: string): FollowedTitle[] {
  const words = searchWords(query);
  if (words.length === 0) return [];
  const byId = new Map<string, Release[]>();
  for (const r of entries) {
    const known = byId.get(r.id);
    if (known) known.push(r);
    else byId.set(r.id, [r]);
  }
  return [...byId].flatMap(([id, list]) => {
    const title = searchWords(list[0]!.title);
    return words.every((w) => title.some((t) => t.startsWith(w))) ? toFollowed(id, list) ?? [] : [];
  });
}

// ── Titres et plateformes masqués ────────────────────────────────────────────

export interface HiddenReleases {
  titles: readonly FollowedTitle[];
  platforms: readonly string[];
}

export function parseHidden(raw: unknown): HiddenReleases {
  const { titles, platforms } = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    titles: parseFollowed(titles),
    platforms: Array.isArray(platforms) ? [...new Set(platforms.filter((p): p is string => typeof p === "string" && p !== ""))] : [],
  };
}

/** Un titre masqué ne s'affiche plus ; une plateforme masquée cache les sorties qui ne sont sur aucune autre, sauf celles d'un titre suivi. */
export function isVisible(r: Release, hiddenIds: ReadonlySet<string>, hiddenPlatforms: ReadonlySet<string>, followedIds: ReadonlySet<string>): boolean {
  if (hiddenIds.has(r.id)) return false;
  return followedIds.has(r.id) || platformsOf(r).some((p) => !hiddenPlatforms.has(p));
}

/** « Masquer Netflix », « Masquer les films en VOD ». */
export const hidePlatformLabel = (name: string): string => `Masquer ${name === VOD ? "les films en VOD" : name}`;

// ── Titres suivis (« Ma liste ») ─────────────────────────────────────────────

export function parseFollowed(raw: unknown): FollowedTitle[] {
  if (!Array.isArray(raw)) return [];
  const titles = new Map<string, FollowedTitle>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const work = toWork(item as Record<string, unknown>);
    const lastDay = (item as Record<string, unknown>).lastDay;
    if (work && isDay(lastDay)) titles.set(work.id, { ...work, lastDay });
  }
  return [...titles.values()];
}

/** Titre à retenir, depuis ses sorties connues (`known` : ce qu'on en savait déjà). `null` sans sortie ni souvenir. */
export function toFollowed(id: string, entries: readonly Release[], known?: FollowedTitle): FollowedTitle | null {
  const mine = entries.filter((r) => r.id === id);
  const r = mine[0];
  if (!r) return known ?? null;
  const lastDay = mine.reduce((day, e) => (e.day > day ? e.day : day), known?.lastDay ?? r.day);
  const poster = r.poster ?? known?.poster;
  return { id: r.id, source: r.source, title: r.title, platforms: r.platforms, ...(poster && { poster }), lastDay };
}

export interface FollowedRow {
  title: FollowedTitle;
  next?: Release;
  then?: Release;
  /** Dernière sortie passée, quand rien n'est annoncé. */
  last?: string;
  /** Cette dernière sortie terminait la saison. */
  ended?: boolean;
}

export interface FollowedGroup {
  id: "week" | "later" | "none";
  label: string;
  rows: FollowedRow[];
}

/** Titres suivis, regroupés selon leur prochaine sortie ; les groupes vides sont omis. `weekEnd` : dimanche de la semaine en cours. */
export function groupFollowed(titles: readonly FollowedTitle[], entries: readonly Release[], today: string, weekEnd: string, noneLabel = "Rien d'annoncé dans les prochaines semaines"): FollowedGroup[] {
  const rows = titles.map((title): FollowedRow => {
    const days = entries.filter((r) => r.id === title.id).sort((a, b) => a.day.localeCompare(b.day));
    const [next, then] = days.filter((r) => r.day >= today);
    const past = days.filter((r) => r.day < today).at(-1);
    const last = past?.day ?? (title.lastDay < today ? title.lastDay : undefined);
    return { title, next, then, last, ended: past?.mark === "end" };
  });
  const byTitle = (a: FollowedRow, b: FollowedRow) => a.title.title.localeCompare(b.title.title, "fr");
  const dated = rows.filter((r) => r.next).sort((a, b) =>
    a.next!.day.localeCompare(b.next!.day) || (a.next!.ts ?? Infinity) - (b.next!.ts ?? Infinity) || byTitle(a, b));
  const groups: FollowedGroup[] = [
    { id: "week", label: "Cette semaine", rows: dated.filter((r) => r.next!.day <= weekEnd) },
    { id: "later", label: "Plus tard", rows: dated.filter((r) => r.next!.day > weekEnd) },
    { id: "none", label: noneLabel, rows: rows.filter((r) => !r.next).sort(byTitle) },
  ];
  return groups.filter((g) => g.rows.length > 0);
}

export const SOURCE_LABEL: Record<ReleaseSource, string> = { anime: "Anime", series: "Série", movies: "Film" };

/** « Aujourd'hui », « Demain à 15:00 », « Vendredi 1er janvier à 13:00 ». */
export function formatWhen(r: Pick<Release, "day" | "ts">, today: string): string {
  const weekday = formatWeekday(r.day);
  const day = r.day === today ? "Aujourd'hui"
    : r.day === addDays(today, 1) ? "Demain"
    : `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${formatDay(r.day)}`;
  return r.ts === undefined ? day : `${day} à ${parisTime.format(r.ts * 1000)}`;
}

// ── Fiche ────────────────────────────────────────────────────────────────────

/** Version courte pour la colonne étroite : « S6 É6 », « É12 à 15:00 », « Film en VOD ». */
export function shortDetail(r: Release): string {
  if (r.source === "movies") return r.platforms.length > 0 ? "Film" : "Film en VOD";
  const code = r.detail.replace(/Saison (\d+)/, "S$1").replace(/Épisodes? (?=\d)/, "É").replace(" · ", " ");
  return r.ts === undefined ? code : `${code} à ${parisTime.format(r.ts * 1000)}`;
}

// ── Débuts et fins de saison ─────────────────────────────────────────────────

export const seasonMark = (first: boolean, last: boolean): SeasonMark | undefined => (first && last ? "all" : first ? "start" : last ? "end" : undefined);

/** Repère posé sur l'affiche. Une saison entière n'en a pas : son détail le dit déjà (« intégrale », « Épisodes 1-12 »). */
export const markLabel = (r: Pick<Release, "mark">): string => (r.mark === "start" ? "Début" : r.mark === "end" ? "Fin" : "");

/** « Saison 2 · Épisode 10, fin de saison ». */
export const fullDetail = (r: Release): string => (markLabel(r) ? `${r.detail}, ${markLabel(r).toLowerCase()} de saison` : r.detail);

/** Phrase de la fiche ; vide pour un épisode ordinaire. */
export function markSentence(r: Release, today: string): string {
  if (r.mark === "start") return "Début de saison.";
  if (r.mark !== "end") return "";
  const season = /Saison (\d+)/.exec(r.detail)?.[1];
  const state = r.day <= today ? "est complète" : "sera complète ce jour-là";
  return season ? `Fin de la saison ${season} : elle ${state}.` : `Dernier épisode : la saison ${state}.`;
}

/** Page de l'œuvre : AniList pour les animes, TMDB pour le reste. */
export function releaseUrl(r: Pick<Release, "id">): string {
  const [source, id] = r.id.split(":");
  if (source === "anime") return `https://anilist.co/anime/${id}`;
  return `https://www.themoviedb.org/${source === "series" ? "tv" : "movie"}/${id}?language=fr-FR`;
}
