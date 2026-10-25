/**
 * Indices d'heuristique du type de contenu (animé / série / film) et de l'animation, par score.
 *
 * Ce module ne DÉCIDE plus rien : il fournit les scores (`scoreAnime`, `scoreAnimation`) à
 * `resolveDetection` (resolveDetection.ts), seul endroit qui les appelle et qui les combine avec
 * la correction manuelle et le verdict de la base distante. `detectContentKind`, `isAnimeContent` et
 * `isAnimationContent` sont des enveloppes minces définies là-bas.
 *
 * Aucun indice n'est décisif à lui seul : chacun ajoute ou retire des points, et le fichier
 * est classé « animé » à partir de `ANIME_THRESHOLD`. Sans les champs facultatifs
 * (`filename`, `duration_secs`), seule la langue des pistes compte.
 */
import type { LookupState, MediaKind, RemoteKindResult } from "../types";
import { isJapaneseAnimationTitle, isKnownAnimationTitle } from "./animationTitles";

export interface KindInput {
  /** Langues des pistes audio, dans l'ordre du fichier. */
  audio_langs: string[];
  filename?: string;
  duration_secs?: number;
  cleaned?: { season_episode?: string; title?: string; year?: string } | undefined;
  /** Tags globaux du conteneur (ffprobe) : un « genre = Animation » est l'indice le plus fiable. */
  format_tags?: Record<string, string> | undefined;
  /** Type forcé par l'utilisateur : prioritaire sur toute détection. */
  content_kind_override?: MediaKind | null;
  /** Chemin complet du fichier (les dossiers parents servent d'indice « animation »). */
  path?: string;
  /** Animation forcée par l'utilisateur (true = animation, false = prise de vue réelle). */
  animation_override?: boolean | null;
  /**
   * Verdict de la base de métadonnées (phase 2) : `AppFile.remote_kind`. Lu UNIQUEMENT par
   * `resolveDetection` ; `AppFile` est donc directement un `KindInput` valide.
   */
  remote_kind?: RemoteKindResult | undefined;
  /** `"unreachable"` : la base n'a pas répondu, le verdict éventuel est ignoré (heuristique). */
  remote_state?: LookupState | undefined;
}

export const MEDIA_KIND_VALUES: readonly MediaKind[] = ["anime", "series", "movie"];

export function isMediaKind(v: unknown): v is MediaKind {
  return v === "anime" || v === "series" || v === "movie";
}

export interface AnimeScore {
  score: number;
  /** Indices retenus (utile pour le débogage et les tests). */
  reasons: string[];
}

/** Score minimal pour classer un fichier en « animé ». */
export const ANIME_THRESHOLD = 3;

/** Épisode sans saison (« E12 », issu de « Show - 12 » ou « EP1180 »). */
const ABSOLUTE_EPISODE_RE = /^E\d+$/i;
/** Type de sortie propre à l'animation japonaise, tel que produit par le nettoyage du nom. */
const ANIME_FORMAT_RE = /^(OVA|OAD|OAV|ONA)\b/i;
/** Même chose, directement dans le nom du fichier source. */
const ANIME_KEYWORD_RE = /(?:^|[^\p{L}\p{N}])(anime|ova|oad|oav|ona)(?:$|[^\p{L}\p{N}])/iu;
/** Groupe de fansub en tête de nom : « [SubsPlease] Show - 12 ». */
const FANSUB_GROUP_RE = /^\s*\[[^\]]+\]/;
/** Durée typique d'un épisode d'animé (≈ 24 min), bornes larges. */
const ANIME_EP_MIN_SECS = 18 * 60;
const ANIME_EP_MAX_SECS = 27 * 60;
/** Au-delà, un épisode est plutôt un drama / une série live. */
const LONG_EP_SECS = 35 * 60;

export function scoreAnime(file: KindInput): AnimeScore {
  const reasons: string[] = [];
  let score = 0;
  const add = (pts: number, why: string) => {
    score += pts;
    reasons.push(`${pts > 0 ? "+" : ""}${pts} ${why}`);
  };

  // ── Langue des pistes ────────────────────────────────────────────────
  const langs = file.audio_langs;
  if (langs.includes("jpn")) {
    add(2, "piste japonaise");
    if (langs[0] === "jpn") add(1, "japonais en première piste");
    if (!langs.includes("eng")) add(1, "japonais sans anglais");
  }

  // ── Numérotation des épisodes ────────────────────────────────────────
  const se = (file.cleaned?.season_episode ?? "").trim();
  const filename = file.filename ?? "";
  if (ABSOLUTE_EPISODE_RE.test(se)) add(3, "épisode sans saison");
  if (ANIME_FORMAT_RE.test(se) || ANIME_KEYWORD_RE.test(filename)) add(3, "mention OVA / ONA / anime");

  // ── Nom du fichier source ────────────────────────────────────────────
  if (FANSUB_GROUP_RE.test(filename)) add(2, "groupe de fansub en tête de nom");

  // ── Durée (uniquement pour un épisode : un film n'a pas de durée type) ──
  const secs = file.duration_secs ?? 0;
  if (se && secs > 0) {
    if (secs >= ANIME_EP_MIN_SECS && secs <= ANIME_EP_MAX_SECS) add(1, "durée d'épisode d'animé");
    else if (secs >= LONG_EP_SECS) add(-2, "épisode long (série live)");
  }

  return { score, reasons };
}

/**
 * Détection automatique, SANS tenir compte d'une correction manuelle :
 * - score suffisant → animé (y compris un film d'animation) ;
 * - sinon saison/épisode détecté → série ;
 * - sinon → film.
 */
export function detectContentKindAuto(file: KindInput): MediaKind {
  if (scoreAnime(file).score >= ANIME_THRESHOLD) return "anime";
  return file.cleaned?.season_episode ? "series" : "movie";
}

// ─────────────────────────────────────────────────────────────────────────────
// Animation (hors animé japonais) : film d'animation / série d'animation
//
// Aucune donnée technique ne dit « ceci est un dessin animé » : on additionne des indices,
// comme pour `scoreAnime`. Cette détection ne sert QU'À choisir un profil de préréglage
// (voir `detectProfileKey` dans contentProfiles.ts) ; elle ne modifie ni le nommage ni la
// piste audio par défaut, qui continuent de s'appuyer sur `detectContentKind`.
// Film ou série reste décidé par `detectContentKind` (marqueur d'épisode).
// ─────────────────────────────────────────────────────────────────────────────

/** Score minimal pour classer un fichier en « animation ». */
export const ANIMATION_THRESHOLD = 3;

const WORD = String.raw`[^\p{L}\p{N}]`;
/** Mot-clé dans le nom du fichier : « Animation », « animated », « cartoon », « dessin animé », « série animée »… */
const ANIMATION_KEYWORD_RE = new RegExp(
  `(?:^|${WORD})(animations?|animated|anim[eé]e?s?|cartoons?|toons?|dessins?${WORD}+anim[eé]s?)(?:$|${WORD})`,
  "iu",
);
/**
 * Nom de dossier : le mot-clé suffit, où qu'il soit (« Animation Disney », « Films d'animation (1080p) »,
 * « Séries TV animées »). Pas d'ancrage ^…$ : il rejetait la plupart des vrais noms de dossiers.
 * « anime » seul n'en fait pas partie (animé japonais → `scoreAnime`).
 */
const ANIMATION_FOLDER_RE = new RegExp(
  `(?:^|${WORD})(animations?|animated|anim[eé]e?s|cartoons?|dessins?${WORD}*anim[eé]s?)(?:$|${WORD})`,
  "iu",
);
/** Studios d'animation occidentaux : indice faible, insuffisant seul. */
const ANIMATION_STUDIO_RE = new RegExp(
  `(?:^|${WORD})(pixar|dreamworks|illumination|aardman|laika|blue${WORD}*sky|cartoon${WORD}*network|nickelodeon|walt${WORD}+disney${WORD}+animation|sony${WORD}+pictures${WORD}+animation|cartoon${WORD}*saloon|folimage|gobelins)(?:$|${WORD})`,
  "iu",
);
/** Mot « Movie » dans le nom : « Demon Slayer Movie », « Black Clover the Movie ». Jamais décisif seul (voir `scoreAnimation`). */
const MOVIE_WORD_RE = new RegExp(`(?:^|${WORD})movie(?:$|${WORD})`, "iu");
/** Année « 1999 » / « (2019) » dans un nom (hors « 1920x1080 », « 2160p »). */
const YEAR_RE = /(?<!\d)(?:19|20)\d{2}(?![\dxX×pPiIkK])/;

/** Durée d'un épisode d'animation sans numérotation : ni court-métrage (< 15 min) ni long-métrage (> 50 min). */
const SERIES_FALLBACK_MIN_SECS = 15 * 60;
const SERIES_FALLBACK_MAX_SECS = 50 * 60;

/** Dossiers parents d'un chemin (sans le nom du fichier), séparateurs Windows ou POSIX. */
function parentFolders(path: string): string[] {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  parts.pop();
  return parts;
}

export interface AnimationScore {
  score: number;
  reasons: string[];
}

export function scoreAnimation(file: KindInput): AnimationScore {
  const reasons: string[] = [];
  let score = 0;
  const add = (pts: number, why: string) => {
    score += pts;
    reasons.push(`${pts > 0 ? "+" : ""}${pts} ${why}`);
  };

  const folder = parentFolders(file.path ?? "").find((d) => ANIMATION_FOLDER_RE.test(d.trim()));
  if (folder) add(4, `dossier « ${folder} »`);

  const filename = file.filename ?? "";
  if (ANIMATION_KEYWORD_RE.test(filename)) add(3, "mention « animation » dans le nom");
  if (ANIMATION_STUDIO_RE.test(filename)) add(2, "studio d'animation dans le nom");

  // Tags du conteneur : « genre = Animation » (fiable) ; une simple mention dans la description l'est moins.
  for (const [k, v] of Object.entries(file.format_tags ?? {})) {
    if (!ANIMATION_KEYWORD_RE.test(v)) continue;
    const key = k.toLowerCase();
    if (key === "genre" || key === "genres" || key === "keywords" || key === "category") {
      add(4, `tag « ${k} » : ${v.slice(0, 40)}`);
      break;
    }
    if (key === "description" || key === "synopsis" || key === "comment") {
      add(2, `tag « ${k} » mentionne l'animation`);
      break;
    }
  }

  // « … Movie » : film tiré d'une série. Le mot seul n'a aucune valeur (« Spider-Man Movie », « Random Movie
  // 2024 » : prise de vue réelle) ; il ne compte qu'avec un indice « animé » indépendant (piste japonaise,
  // groupe de fansub, mention anime / OVA, titre japonais de la liste). +2 : sous le seuil, il complète
  // un autre indice d'animation, il ne décide pas seul.
  if (MOVIE_WORD_RE.test(filename)) {
    const jpTitle = !!file.cleaned?.title && isJapaneseAnimationTitle(file.cleaned.title, file.cleaned.year ?? "");
    if (jpTitle || scoreAnime(file).score >= 2) add(2, "mention « Movie » avec indice animé");
  }

  // Titre connu (liste `animationTitles.ts`) : dans le titre nettoyé, ou dans un dossier parent
  // (« Bluey/Season 1/… », « Le Roi Lion (1994)/… »).
  const year = file.cleaned?.year ?? "";
  const titleHit = file.cleaned?.title && isKnownAnimationTitle(file.cleaned.title, year);
  const folderHit = titleHit ? undefined : parentFolders(file.path ?? "").find((d) => isKnownAnimationTitle(d, year));
  if (titleHit) add(3, `titre d'animation connu « ${file.cleaned!.title} »`);
  else if (folderHit) add(3, `dossier d'animation connu « ${folderHit} »`);

  return { score, reasons };
}

/** Détection automatique seule (sans correction manuelle). */
export function detectAnimationAuto(file: KindInput): boolean {
  return scoreAnimation(file).score >= ANIMATION_THRESHOLD;
}

/**
 * Épisode probable malgré l'absence de marqueur (« Mon épisode.mkv ») : durée d'épisode,
 * et pas d'année dans le nom (un film en porte souvent une).
 */
export function looksLikeEpisode(file: KindInput): boolean {
  if (file.cleaned?.season_episode) return true;
  const secs = file.duration_secs ?? 0;
  if (secs < SERIES_FALLBACK_MIN_SECS || secs > SERIES_FALLBACK_MAX_SECS) return false;
  return !YEAR_RE.test(file.filename ?? "");
}
