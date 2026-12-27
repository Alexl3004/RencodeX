// playbackModel.ts — logique pure de la lecture vidéo : choix « direct / proxy » et cartographie des temps.
// Aucun accès Tauri ni DOM : `canPlay` (réponse de `canPlayType`) est injecté par le composant.

export interface AudioInfo {
  /** Rang parmi les pistes audio (`-map 0:a:<index>`). */
  index: number;
  codec: string;
  language: string;
  channels: number | null;
  bits: number | null;
}

/** Miroir de `PlaybackProbe` (Rust, `playback_probe.rs`). Durées en secondes. */
export interface PlaybackProbe {
  video_codec: string;
  audio_codecs: string[];
  audio_tracks: AudioInfo[];
  container: string;
  duration: number;
  start_time: number;
  has_audio: boolean;
  /** Cadence de la vidéo (images / s), absente si ffprobe n'en donne pas. */
  fps?: number | null;
  /** Profil, niveau et format des pixels de la vidéo (ffprobe) : voir `#lib/sync/streamCopy`. */
  video_profile?: string;
  video_level?: number;
  pix_fmt?: string;
  /** Débit total du fichier (bits / s), 0 si inconnu. */
  bit_rate?: number;
}

/** Miroir de `ProxyExtract` (Rust). `t_start_ms` : position dans le fichier d'origine, SANS `start_time`. */
export interface ProxyExtract {
  index: number;
  path: string;
  t_start_ms: number;
  duration_ms: number;
}

/**
 * Ce que le lecteur attend de son hôte (calage de sous-titres, éditeur de chapitres) : lire la position courante,
 * y publier celle de l'image affichée, et brancher la demande de déplacement. `SyncStore` y répond tel quel.
 */
export interface PlayerHost {
  readonly currentTimeMs: number;
  attachPlayback(onSeek: ((ms: number) => void) | null): void;
  setPlaybackTime(ms: number): void;
}

/** « stream » : aperçu à la demande (flux ffmpeg lu par Media Source, `#lib/sync/streamEngine`). */
export type PlaybackMode = "direct" | "proxy" | "stream";
export type CanPlay = (mime: string) => boolean;

/** Réponse brute de `HTMLMediaElement.canPlayType` → booléen (« probably » et « maybe » passent). */
export const canPlayFromType = (answer: string): boolean => answer === "probably" || answer === "maybe";

const VIDEO_MIME: Record<string, string> = {
  h264: "avc1.640028",
  avc: "avc1.640028",
  hevc: "hvc1.1.6.L120.B0",
  vp8: "vp8",
  vp9: "vp09.00.10.08",
  av1: "av01.0.08M.08",
};

const AUDIO_MIME: Record<string, string> = {
  aac: "mp4a.40.2",
  opus: "opus",
  vorbis: "vorbis",
  mp3: "mp4a.6B",
  flac: "flac",
};

/** Codecs audio qu'on envoie toujours en proxy (non décodables par la WebView, ou jugés peu fiables). */
const ALWAYS_PROXY_AUDIO = new Set(["ac3", "eac3", "dts", "truehd", "mlp"]);

const WEBM_VIDEO = new Set(["vp8", "vp9", "av1"]);
const WEBM_AUDIO = new Set(["opus", "vorbis"]);

/** Type MIME de conteneur à tester, ou `null` si le conteneur n'est pas lisible directement (avi, ts…). */
function containerMime(container: string, video: string, audio: string[]): string | null {
  const c = container.toLowerCase();
  if (c.includes("mp4") || c.includes("mov")) return "video/mp4";
  if (c.includes("matroska") || c.includes("webm")) {
    return WEBM_VIDEO.has(video) && audio.every((a) => WEBM_AUDIO.has(a)) ? "video/webm" : "video/x-matroska";
  }
  return null;
}

/**
 * « direct » si la WebView sait lire conteneur + vidéo + TOUS les codecs audio, sinon « proxy ».
 * La vidéo est toujours requise (sans piste vidéo → proxy, qui échouera proprement côté Rust).
 */
export function decidePlayback(probe: PlaybackProbe, canPlay: CanPlay): PlaybackMode {
  const v = probe.video_codec.toLowerCase();
  const audio = probe.audio_codecs.map((a) => a.toLowerCase());
  if (!v || !VIDEO_MIME[v]) return "proxy";
  if (audio.some((a) => ALWAYS_PROXY_AUDIO.has(a) || !AUDIO_MIME[a])) return "proxy";
  // FLAC 24 bits : toujours proxy.
  if (probe.audio_tracks.some((t) => t.codec.toLowerCase() === "flac" && (t.bits ?? 0) > 16)) return "proxy";

  const mime = containerMime(probe.container, v, audio);
  if (!mime) return "proxy";
  const codecs = [VIDEO_MIME[v], ...new Set(audio.map((a) => AUDIO_MIME[a]))].join(", ");
  return canPlay(`${mime}; codecs="${codecs}"`) ? "direct" : "proxy";
}

// ── Cartographie des temps (proxy) ──────────────────────────────────────────────────────────────

export interface ExtractMap {
  extracts: readonly Pick<ProxyExtract, "index" | "t_start_ms" | "duration_ms">[];
  /** `format.start_time` du conteneur, en ms. */
  startTimeMs: number;
}

export const startTimeMs = (probe: Pick<PlaybackProbe, "start_time">): number =>
  Math.round((Number.isFinite(probe.start_time) ? probe.start_time : 0) * 1000);

const byIndex = (map: ExtractMap, i: number) => map.extracts.find((e) => e.index === i);

/** Position dans l'extrait → temps réel de la vidéo : `T_start + start_time + position`. */
export function extractTimeToRealTime(map: ExtractMap, extractIndex: number, extractPositionMs: number): number {
  const e = byIndex(map, extractIndex);
  if (!e) return NaN;
  return e.t_start_ms + map.startTimeMs + Math.max(0, extractPositionMs);
}

export interface ExtractPosition {
  extractIndex: number;
  extractPositionMs: number;
}

/** Temps réel → extrait qui le contient (début inclus, fin exclue), ou `null` s'il tombe entre deux extraits. */
export function realTimeToExtractTime(map: ExtractMap, realTimeMs: number): ExtractPosition | null {
  for (const e of map.extracts) {
    const start = e.t_start_ms + map.startTimeMs;
    if (realTimeMs >= start && realTimeMs < start + e.duration_ms) {
      return { extractIndex: e.index, extractPositionMs: realTimeMs - start };
    }
  }
  return null;
}

/** Extrait le plus proche d'un temps réel (pour sauter quand le temps demandé n'est dans aucun extrait). */
export function nearestExtract(map: ExtractMap, realTimeMs: number): ExtractPosition | null {
  let best: { d: number; pos: ExtractPosition } | null = null;
  for (const e of map.extracts) {
    const start = e.t_start_ms + map.startTimeMs;
    const end = start + e.duration_ms;
    const clamped = Math.min(Math.max(realTimeMs, start), end - 1);
    const d = Math.abs(realTimeMs - clamped);
    if (!best || d < best.d) best = { d, pos: { extractIndex: e.index, extractPositionMs: clamped - start } };
  }
  return best?.pos ?? null;
}

/** Vitesses proposées ; `playbackRate` seul, aucun impact sur la cartographie. */
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export type Speed = (typeof SPEEDS)[number];
