import type { StreamExtra, StreamInfo } from "../types";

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

const NO_HINT: CopyHint = { codec: null, suggest: false, reason: "", bpp: null, bitrate: null };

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

export function computeCopyHint(f: CopyHintInput): CopyHint {
  const video = f.streams.find((s) => s.codec_type === "video");
  if (!video) return NO_HINT;

  const codec = (video.codec_name ?? "").toLowerCase();
  if (!EFFICIENT_CODECS.has(codec)) return NO_HINT;

  const label = codec === "av1" ? "AV1" : "HEVC";
  const base: CopyHint = { ...NO_HINT, codec: label };

  const w = video.width ?? 0;
  const h = video.height ?? 0;
  if (w <= 0 || h <= 0 || !f.fps || f.fps <= 0) return base;

  const bitrate = estimateVideoBitrate(f, video.index);
  if (!bitrate) return base;

  const bpp = bitrate / (w * h * f.fps);
  if (bpp > GOOD_BPP_THRESHOLD) return { ...base, bpp, bitrate };

  return {
    codec: label,
    suggest: true,
    reason: `Source déjà en ${label} à faible débit : un réencodage ajouterait une seconde compression avec perte.`,
    bpp,
    bitrate,
  };
}
