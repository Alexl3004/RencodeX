import type { StreamExtra, StreamInfo } from "../types";
import type { CodecAlertPrefs } from "../appearance/codecAlertPrefsModel";

/**
 * Détection des fichiers qu'il vaut mieux ne PAS réencoder.
 *
 * Réencoder une vidéo déjà en AV1/HEVC à faible débit ajoute une seconde
 * compression avec perte (qualité en baisse, taille rarement meilleure).
 * On suggère alors le mode copie (remux).
 *
 * Critère : codec efficace (AV1, HEVC) ET débit par pixel faible. Au-delà
 * du seuil (ex. un HEVC de 30 Mb/s), le réencodage garde son intérêt.
 */

/** Codecs déjà efficaces (noms ffprobe, minuscules). */
export const EFFICIENT_CODECS = new Set(["av1", "hevc", "h265"]);

/**
 * Seuil de bits par pixel et par image (bpp) en dessous duquel la source est
 * jugée « déjà bien compressée ». 0.10 ≈ 5 Mb/s en 1080p24, 20 Mb/s en 4K24.
 */
export const GOOD_BPP_THRESHOLD = 0.1;

export interface CopyHintInput {
  size_mb: number;
  duration_secs: number;
  fps: number;
  bit_rate?: number | null;
  streams: StreamInfo[];
  stream_extras?: StreamExtra[];
}

export interface CopyHint {
  /** "AV1" / "HEVC" dès que la source utilise un codec efficace, quel que soit le débit. */
  codec: "AV1" | "HEVC" | null;
  suggest: boolean;
  /** Raison lisible (vide si pas de suggestion). */
  reason: string;
  /** Bits par pixel et par image calculés, si disponibles. */
  bpp: number | null;
  /** Débit vidéo utilisé pour le calcul, en bit/s. */
  bitrate: number | null;
}

/** Aucun indice : ni codec efficace, ni suggestion. */
export const NO_COPY_HINT: CopyHint = { codec: null, suggest: false, reason: "", bpp: null, bitrate: null };
const NO_HINT = NO_COPY_HINT;

/** Débit vidéo : piste → débit global → estimation taille/durée (dans cet ordre). */
function estimateVideoBitrate(f: CopyHintInput, videoIndex: number): number | null {
  const own = f.stream_extras?.find((e) => e.index === videoIndex)?.bit_rate;
  if (own && own > 0) return own;
  if (f.bit_rate && f.bit_rate > 0) return f.bit_rate;
  if (f.size_mb > 0 && f.duration_secs > 0) {
    return (f.size_mb * 1_048_576 * 8) / f.duration_secs;
  }
  return null;
}

/** Bits par pixel et par image de la vidéo ; `null` si une donnée manque. */
function videoBpp(f: CopyHintInput, video: StreamInfo): number | null {
  const px = (video.width ?? 0) * (video.height ?? 0);
  const bitrate = estimateVideoBitrate(f, video.index);
  return px > 0 && f.fps > 0 && bitrate ? bitrate / (px * f.fps) : null;
}

/**
 * Source déjà compacte : codec efficace à faible débit. Réencodée, elle ne gagne presque rien ; son estimation ne doit
 * donc pas venir des autres fichiers. Seuil fixe : l'historique enregistre cette réponse, elle ne doit pas bouger avec
 * le réglage des alertes. Débit incalculable → considérée comme compacte (ne pas promettre un gain).
 */
export function isCompactSource(f: CopyHintInput): boolean {
  const video = f.streams.find((s) => s.codec_type === "video");
  if (!video || !EFFICIENT_CODECS.has((video.codec_name ?? "").toLowerCase())) return false;
  const bpp = videoBpp(f, video);
  return bpp === null || bpp <= GOOD_BPP_THRESHOLD;
}

/** `bppThreshold` : seuil de « faible débit » (réglable dans Paramètres › Notifications). */
export function computeCopyHint(
  f: CopyHintInput,
  bppThreshold: number = GOOD_BPP_THRESHOLD,
  targetCodec: string = "hevc",
): CopyHint {
  const video = f.streams.find((s) => s.codec_type === "video");
  if (!video) return NO_HINT;

  const codec = (video.codec_name ?? "").toLowerCase();
  if (!EFFICIENT_CODECS.has(codec)) return NO_HINT;

  const label = codec === "av1" ? "AV1" : "HEVC";
  const base: CopyHint = { ...NO_HINT, codec: label };

  // Cas le plus défavorable : source HEVC/AV1 réencodée en H.264 (codec moins efficace) →
  // fichier plus gros ET deux compressions avec perte, quel que soit le débit.
  const toH264 = targetCodec.trim().toLowerCase() === "h264";
  const h264Reason = `Source en ${label} réencodée en H.264 : codec moins efficace, fichier plus gros et deux compressions avec perte.`;

  const w = video.width ?? 0;
  const h = video.height ?? 0;
  const worst = (extra: Partial<CopyHint> = {}): CopyHint => ({ ...base, ...extra, suggest: true, reason: h264Reason });
  if (w <= 0 || h <= 0 || !f.fps || f.fps <= 0) return toH264 ? worst() : base;

  const bitrate = estimateVideoBitrate(f, video.index);
  if (!bitrate) return toH264 ? worst() : base;

  const bpp = bitrate / (w * h * f.fps);
  if (toH264) return worst({ bpp, bitrate });
  if (bpp > bppThreshold) return { ...base, bpp, bitrate };

  return {
    codec: label,
    suggest: true,
    reason: `Source déjà en ${label} à faible débit : un réencodage ajouterait une seconde compression avec perte.`,
    bpp,
    bitrate,
  };
}

/**
 * Indice utilisé pour ALERTER l'utilisateur (tableau, bandeau d'infos) : `computeCopyHint` filtré par
 * les réglages — codec désactivé → aucune alerte ; portée « faible débit » → seulement quand la
 * copie est réellement conseillée. Le seuil de faible débit suit le réglage.
 * `NO_HINT` (codec `null`) = ne rien afficher.
 */
export function computeCopyAlert(
  f: CopyHintInput,
  prefs: Pick<CodecAlertPrefs, "hevc" | "av1" | "scope" | "bppThreshold">,
  targetCodec: string = "hevc",
): CopyHint {
  const hint = computeCopyHint(f, prefs.bppThreshold, targetCodec);
  if (hint.codec === "HEVC" && !prefs.hevc) return NO_HINT;
  if (hint.codec === "AV1" && !prefs.av1) return NO_HINT;
  if (prefs.scope === "lowBitrate" && !hint.suggest) return NO_HINT;
  return hint;
}
