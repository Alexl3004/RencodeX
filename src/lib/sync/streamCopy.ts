// streamCopy.ts — la vidéo du fichier peut-elle être recopiée telle quelle dans le flux d'aperçu (sans réencodage) ?
// Media Source exige le codec exact (« avc1.640028 ») : il est composé depuis le profil et le niveau lus par ffprobe.
// Le HEVC ne passe que si l'extension vidéo HEVC de Microsoft est installée : la WebView répond elle-même
// (`MediaSource.isTypeSupported`). Logique pure.

import type { PlaybackProbe } from "#lib/subtitles/playbackModel";

const AUDIO_CODEC = "mp4a.40.2";
/** Au-delà, recopier saturerait le tampon de la WebView et l'envoi : mieux vaut l'aperçu réencodé. */
const MAX_BIT_RATE = 60_000_000;
/** Octets d'avance gardés dans le tampon (la WebView en accepte environ 150 Mo, passé compris). */
const AHEAD_BYTES = 50_000_000;

const H264_PROFILES: Record<string, string> = {
  "constrained baseline": "42E0",
  baseline: "4200",
  main: "4D40",
  high: "6400",
};

type VideoInfo = Pick<PlaybackProbe, "video_codec" | "video_profile" | "video_level" | "pix_fmt">;

/** Codec au format RFC 6381, ou `null` si la vidéo n'est pas recopiable (profil inconnu, H.264 10 bits…). */
export function copyCodec(p: VideoInfo): string | null {
  const profile = (p.video_profile ?? "").toLowerCase();
  const level = p.video_level ?? 0;
  const fmt = p.pix_fmt ?? "";
  if (level < 0) return null;
  switch (p.video_codec.toLowerCase()) {
    case "h264": {
      const head = H264_PROFILES[profile];
      if (!head || level === 0 || !/^yuvj?420p$/.test(fmt)) return null;
      return `avc1.${head}${level.toString(16).toUpperCase().padStart(2, "0")}`;
    }
    case "hevc":
      if (level === 0) return null;
      if (profile === "main") return `hvc1.1.6.L${level}.B0`;
      if (profile === "main 10") return `hvc1.2.4.L${level}.B0`;
      return null;
    case "av1":
      if (profile !== "main") return null;
      return `av01.0.${String(level).padStart(2, "0")}M.${fmt.includes("10") ? "10" : "08"}`;
    default:
      return null;
  }
}

export interface CopyPlan {
  mime: string;
  /** Avance maximale à garder (s), selon le débit du fichier. */
  aheadSec: number;
}

/** Copie directe possible dans cette WebView (`supported`), ou `null` : aperçu réencodé. */
export function planCopy(p: PlaybackProbe, supported: (mime: string) => boolean): CopyPlan | null {
  const codec = copyCodec(p);
  const rate = p.bit_rate ?? 0;
  if (!codec || rate > MAX_BIT_RATE) return null;
  const mime = `video/mp4; codecs="${p.audio_tracks.length > 0 ? `${codec}, ${AUDIO_CODEC}` : codec}"`;
  if (!supported(mime)) return null;
  const secs = rate > 0 ? Math.floor((AHEAD_BYTES * 8) / rate) : 60;
  return { mime, aheadSec: Math.min(60, Math.max(8, secs)) };
}
