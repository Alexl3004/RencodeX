/**
 * Détection du type de contenu (animé / série / film) par score d'indices.
 *
 * Source unique de vérité : utilisée par le nommage (`isAnimeFile`) et par le choix de la
 * piste audio par défaut (`detectAudioContentKind`). Le backend Rust reçoit le résultat
 * dans `job.media_kind` : il ne redétecte rien.
 *
 * Aucun indice n'est décisif à lui seul : chacun ajoute ou retire des points, et le fichier
 * est classé « animé » à partir de `ANIME_THRESHOLD`. Sans les champs facultatifs
 * (`filename`, `duration_secs`), seule la langue des pistes compte.
 */
import type { MediaKind } from "../types";

export interface KindInput {
  /** Langues des pistes audio, dans l'ordre du fichier. */
  audio_langs: string[];
  filename?: string;
  duration_secs?: number;
  cleaned?: { season_episode?: string } | undefined;
  /** Type forcé par l'utilisateur : prioritaire sur toute détection. */
  content_kind_override?: MediaKind | null;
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

export function isAnimeContent(file: KindInput): boolean {
  if (isMediaKind(file.content_kind_override)) return file.content_kind_override === "anime";
  return scoreAnime(file).score >= ANIME_THRESHOLD;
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

/** Type de contenu effectif : la correction manuelle de l'utilisateur, sinon la détection automatique. */
export function detectContentKind(file: KindInput): MediaKind {
  return isMediaKind(file.content_kind_override) ? file.content_kind_override : detectContentKindAuto(file);
}
