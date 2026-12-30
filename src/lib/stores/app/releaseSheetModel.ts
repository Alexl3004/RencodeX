// releaseSheetModel.ts — fiche d'une sortie (résumé, épisode, distribution…), logique pure.
//
// Séries et films : le Worker `release-calendar/` interroge TMDB, dont la clé reste chez lui.
// Animes : AniList est lu directement, sans clé. Seul l'identifiant public de l'œuvre est envoyé. Son résumé, en anglais,
// cède la place à celui de TMDB quand l'œuvre y est retrouvée (frenchOverview.ts).

import type { AnimeWork } from "./frenchOverview";
import { RELEASES_URL, type Release } from "./releasesModel";

/** Autorisée dans la CSP (tauri.conf.json, connect-src), comme `RELEASES_URL`. */
export const ANILIST_URL = "https://graphql.anilist.co";

export const ANILIST_QUERY = `query ($id: Int) { Media(id: $id, type: ANIME) {
  description(asHtml: false) genres averageScore seasonYear startDate { year } episodes duration status format title { romaji native }
  bannerImage coverImage { large } trailer { id site } studios(isMain: true) { nodes { name } }
} }`;

export interface ReleaseDetails {
  overview: string;
  /** D'où vient le résumé : celui d'AniList est en anglais, celui de TMDB en français. */
  overviewFrom: "anilist" | "tmdb";
  year: string;
  seasons: number | null;
  episodes: number | null;
  minutes: number | null;
  /** Note sur 10. */
  score: number | null;
  genres: string[];
  /** Création, réalisation ou studio, selon la source. */
  by: string[];
  cast: string[];
  status: string;
  /** Titre japonais (romaji), pour les animes. */
  original: string;
  /** Identifiant YouTube. */
  trailer: string | null;
  banner: string | null;
  poster: string | null;
  episode: { name: string; overview: string; still: string | null } | null;
}

/** Fiche d'une série ou d'un film du calendrier, auprès du Worker. */
export const detailsUrl = (r: Pick<Release, "id" | "day">): string => new URL(`/title/${r.id}/${r.day}`, RELEASES_URL).href;

/** Un anime a la même fiche pour tous ses épisodes ; une série, une par épisode. */
export const detailsKey = (r: Pick<Release, "id" | "day" | "source">): string => (r.source === "anime" ? r.id : `${r.id}|${r.day}`);

// ── Lecture ──────────────────────────────────────────────────────────────────

type Raw = Record<string, unknown>;
const object = (v: unknown): Raw => (v && typeof v === "object" ? (v as Raw) : {});
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.map(text).filter(Boolean) : []);
const positive = (v: unknown): number | null => (typeof v === "number" && v > 0 ? v : null);
/** Images : seulement les serveurs autorisés par la CSP (img-src). */
const image = (v: unknown, host: string): string | null => (text(v).startsWith(host) ? text(v) : null);
const youtubeId = (v: unknown): string | null => (/^[\w-]{6,20}$/.test(text(v)) ? text(v) : null);

const TMDB_IMAGES = "https://image.tmdb.org/";
const ANILIST_IMAGES = "https://s4.anilist.co/";

const GENRES: Record<string, string> = {
  Adventure: "Aventure", Comedy: "Comédie", Drama: "Drame", Fantasy: "Fantastique", Horror: "Horreur", Music: "Musique", Mystery: "Mystère",
  Psychological: "Psychologique", "Sci-Fi": "Science-fiction", "Slice of Life": "Tranche de vie", Sports: "Sport", Supernatural: "Surnaturel",
  "Mahou Shoujo": "Magical girl", "Action & Adventure": "Action et aventure", "Science-Fiction & Fantastique": "Science-fiction et fantastique",
};
const genres = (v: unknown): string[] => texts(v).map((g) => GENRES[g] ?? g);

const ANIME_STATUS: Record<string, string> = {
  RELEASING: "En cours", FINISHED: "Terminé", NOT_YET_RELEASED: "À venir", CANCELLED: "Annulé", HIATUS: "En pause",
};

const ENTITIES: Record<string, string> = { amp: "&", quot: '"', lt: "<", gt: ">", nbsp: " ", "#39": "'", "#039": "'" };

/** Résumé d'AniList en texte simple : sans balises, ni passages marqués comme révélant l'intrigue (~! … !~). */
export function plainText(html: string): string {
  return html
    .replace(/~!.*?!~/gs, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#?\w+);/g, (all, name: string) => ENTITIES[name] ?? all)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{2,}/g, "\n\n")
    .trim();
}

/** Réponse du Worker. `null` : ce n'est pas une fiche. */
export function parseWorkerDetails(raw: unknown): ReleaseDetails | null {
  const r = object(raw);
  if (typeof r.overview !== "string") return null;
  const episode = r.episode ? object(r.episode) : null;
  return {
    overview: text(r.overview), overviewFrom: "tmdb", year: text(r.year), seasons: positive(r.seasons), episodes: null, minutes: positive(r.minutes), score: positive(r.score),
    genres: genres(r.genres), by: texts(r.by), cast: texts(r.cast), status: text(r.status), original: "",
    trailer: youtubeId(r.trailer), banner: image(r.banner, TMDB_IMAGES), poster: image(r.poster, TMDB_IMAGES),
    episode: episode && { name: text(episode.name), overview: text(episode.overview), still: image(episode.still, TMDB_IMAGES) },
  };
}

/** Réponse d'AniList à `ANILIST_QUERY`. `null` : œuvre inconnue. */
export function parseAnilistDetails(raw: unknown): ReleaseDetails | null {
  const media = object(object(raw).data).Media;
  if (!media) return null;
  const m = object(media);
  const score = positive(m.averageScore);
  const trailer = object(m.trailer);
  const nodes = object(m.studios).nodes;
  return {
    overview: plainText(text(m.description)), overviewFrom: "anilist",
    year: String(positive(m.seasonYear) ?? positive(object(m.startDate).year) ?? ""),
    seasons: null, episodes: positive(m.episodes), minutes: positive(m.duration), score: score && score / 10,
    genres: genres(m.genres), by: Array.isArray(nodes) ? texts(nodes.map((n) => object(n).name)) : [], cast: [],
    status: ANIME_STATUS[text(m.status)] ?? "", original: text(object(m.title).romaji),
    trailer: trailer.site === "youtube" ? youtubeId(trailer.id) : null,
    banner: image(m.bannerImage, ANILIST_IMAGES), poster: image(object(m.coverImage).large, ANILIST_IMAGES), episode: null,
  };
}

/** De quoi retrouver l'œuvre chez TMDB, d'après la même réponse. `null` : pas de titre d'origine. */
export function anilistWork(raw: unknown): AnimeWork | null {
  const m = object(object(object(raw).data).Media);
  const native = text(object(m.title).native);
  return native ? { native, year: positive(object(m.startDate).year) ?? positive(m.seasonYear), movie: m.format === "MOVIE" } : null;
}

// ── Affichage ────────────────────────────────────────────────────────────────

/** « 25 min », « 1 h 40 ». */
export const formatMinutes = (n: number): string => (n < 60 ? `${n} min` : `${Math.floor(n / 60)} h ${String(n % 60).padStart(2, "0")}`);

/** « 2025, 2 saisons, 30 min ». */
export function formatFacts(d: ReleaseDetails): string {
  const count = (n: number | null, word: string) => n && `${n} ${word}${n > 1 ? "s" : ""}`;
  return [d.year, count(d.seasons, "saison"), count(d.episodes, "épisode"), d.minutes && formatMinutes(d.minutes)].filter(Boolean).join(", ");
}

/** Colonne de droite, sans les lignes vides. */
export function detailRows(r: Pick<Release, "source" | "title">, d: ReleaseDetails): { label: string; value: string }[] {
  return [
    { label: "Note", value: d.score ? `${d.score.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} sur 10` : "" },
    { label: "Genres", value: d.genres.join(", ") },
    { label: { anime: "Studio", series: "Création", movies: "Réalisation" }[r.source], value: d.by.join(", ") },
    { label: "Avec", value: d.cast.join(", ") },
    { label: "Statut", value: d.status },
    { label: "Titre original", value: d.original === r.title ? "" : d.original },
  ].filter((row) => row.value);
}

/** « Pas de résumé… » : une saison mise en ligne d'un coup n'a pas de résumé d'épisode. */
export const noEpisodeOverview = (detail: string): string => `Pas de résumé pour ${/Épisode \d/.test(detail) ? "cet épisode" : "cette saison"}.`;
