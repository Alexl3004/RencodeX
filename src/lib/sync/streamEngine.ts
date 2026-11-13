// streamEngine.ts — lecteur À LA DEMANDE de l'aperçu du calage : Media Source Extensions alimenté par un flux ffmpeg
// (MP4 fragmenté H.264 + AAC, encodé sur la carte graphique) que le Rust envoie morceau par morceau (`preview_stream_*`).
//
// - Un moteur = un élément média (la vidéo, ou l'audio décalé écouté à part pendant un calage audio).
// - Les décisions (relancer ailleurs, pause/reprise, purge) sont dans `streamPlan.ts` ; ici, la plomberie DOM et IPC.
// - Temps : le flux commence à 0 à la position demandée ; `timestampOffset` le replace au temps réel du fichier, donc
//   `element.currentTime` EST le temps réel (comme en lecture directe).
// - Chaque flux a sa génération : les morceaux d'un flux remplacé sont ignorés.

import { Channel, invoke } from "@tauri-apps/api/core";
import { LEAD_IN, planEvict, planTick, toRanges, type Range } from "./streamPlan";

const VIDEO_CODEC = "avc1.4D401F";
const AUDIO_CODEC = "mp4a.40.2";

/** Type MIME du flux, selon la présence de vidéo et d'audio. */
export function streamMime(audioOnly: boolean, hasAudio: boolean): string {
  if (audioOnly) return `audio/mp4; codecs="${AUDIO_CODEC}"`;
  return hasAudio ? `video/mp4; codecs="${VIDEO_CODEC}, ${AUDIO_CODEC}"` : `video/mp4; codecs="${VIDEO_CODEC}"`;
}

/** La WebView sait-elle lire ce flux par Media Source ? */
export function streamSupported(audioOnly = false, hasAudio = true): boolean {
  return typeof MediaSource !== "undefined" && MediaSource.isTypeSupported(streamMime(audioOnly, hasAudio));
}

export interface StreamEngineOptions {
  path: string;
  audioIndex: number;
  audioOnly: boolean;
  hasAudio: boolean;
  /** Durée du fichier (s). */
  durationSec: number;
  /** `format.start_time` du conteneur (s) : `-ss` est relatif au début, le temps réel l'inclut. */
  startTimeSec: number;
  /** Le lecteur n'a pas d'image à la position courante (chargement). */
  onBuffering?: (buffering: boolean) => void;
  /** Échec du flux (ffmpeg, Media Source) : l'appelant se rabat sur l'ancien proxy. */
  onError?: (message: string) => void;
}

type StreamMessage = ArrayBuffer | { end?: boolean; error?: string };

export function createStreamEngine(opts: StreamEngineOptions) {
  const ms = new MediaSource();
  const url = URL.createObjectURL(ms);
  const total = opts.startTimeSec + Math.max(0, opts.durationSec);
  let sb: SourceBuffer | null = null;
  let el: HTMLMediaElement | null = null;
  let destroyed = false;

  let gen = 0;
  let streamId: number | null = null;
  let streamStart: number | null = null;
  let streamLive = false;
  let started = false;
  let paused = false;
  const queue: ArrayBuffer[] = [];
  let lastEvict = 0;
  let buffering: boolean | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const opened = new Promise<void>((resolve) => {
    ms.addEventListener("sourceopen", () => {
      if (destroyed) return;
      try {
        if (total > 0) ms.duration = total;
        sb = ms.addSourceBuffer(streamMime(opts.audioOnly, opts.hasAudio));
        sb.mode = "segments";
        sb.addEventListener("updateend", () => { pump(); tick(); });
        sb.addEventListener("error", () => fail("Le flux d'aperçu est illisible."));
      } catch (e) {
        fail(e instanceof Error ? e.message : String(e));
      }
      resolve();
    }, { once: true });
  });

  function fail(message: string) {
    if (destroyed) return;
    streamLive = false;
    opts.onError?.(message);
  }

  const ranges = (): Range[] => {
    try { return sb ? toRanges(sb.buffered) : []; } catch { return []; }
  };

  function stopStream() {
    if (streamId !== null) void invoke("preview_stream_stop", { id: streamId }).catch(() => {});
    streamId = null;
    streamLive = false;
  }

  function setPaused(p: boolean) {
    if (p === paused) return;
    paused = p;
    if (streamId !== null) void invoke("preview_stream_pause", { id: streamId, paused: p }).catch(() => {});
  }

  /** Lance (ou relance) le flux à `fromSec` (temps du média). */
  async function start(fromSec: number): Promise<void> {
    const my = ++gen;
    started = true;
    stopStream();
    queue.length = 0;
    paused = false;
    const from = Math.min(Math.max(opts.startTimeSec, fromSec), Math.max(opts.startTimeSec, total - 0.5));
    streamStart = from;
    streamLive = true;
    await opened;
    // Un ajout ou une purge en cours doit finir avant de toucher au SourceBuffer (`abort` est refusé pendant une purge).
    while (sb && sb.updating && my === gen && !destroyed) {
      await new Promise((r) => sb!.addEventListener("updateend", r, { once: true }));
    }
    if (my !== gen || destroyed || !sb) return;
    try {
      if (ms.readyState === "open") sb.abort(); // repart d'un analyseur propre : le nouveau flux recommence par son en-tête
      sb.timestampOffset = from;
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
      return;
    }
    const ch = new Channel<StreamMessage>();
    ch.onmessage = (m) => {
      if (my !== gen || destroyed) return;
      if (m instanceof ArrayBuffer) {
        queue.push(m);
        pump();
      } else if (m.error) {
        fail(m.error);
      } else if (m.end) {
        streamLive = false;
        pump();
      }
    };
    try {
      const id = await invoke<number>("preview_stream_start", {
        path: opts.path,
        startMs: Math.max(0, Math.round((from - opts.startTimeSec) * 1000)),
        audioIndex: opts.audioIndex,
        audioOnly: opts.audioOnly,
        onData: ch,
      });
      if (my !== gen || destroyed) { void invoke("preview_stream_stop", { id }).catch(() => {}); return; }
      streamId = id;
    } catch (e) {
      if (my === gen) fail(e instanceof Error ? e.message : String(e));
    }
  }

  function pump() {
    if (!sb || sb.updating || destroyed) return;
    const next = queue.shift();
    if (next) {
      try {
        sb.appendBuffer(next);
      } catch (e) {
        queue.unshift(next);
        if (e instanceof DOMException && e.name === "QuotaExceededError") {
          // Tampon plein : on arrête de produire et on libère loin de la position.
          setPaused(true);
          const cur = el?.currentTime ?? 0;
          try { if (cur - 5 > 0) sb.remove(0, cur - 5); } catch { /* réessayé au prochain tour */ }
        } else {
          fail(e instanceof Error ? e.message : String(e));
        }
      }
      return;
    }
    // Flux terminé à la fin du fichier : on signale la fin pour que « ended » se déclenche.
    if (!streamLive && streamStart !== null && ms.readyState === "open") {
      const head = ranges().find((r) => streamStart! >= r.start - 0.2 && streamStart! < r.end);
      if (head && head.end >= total - 1) {
        try { ms.endOfStream(); } catch { /* déjà terminé */ }
      }
    }
  }

  function reportBuffering() {
    if (!el) return;
    const b = el.readyState < 2 && !el.ended;
    if (b !== buffering) { buffering = b; opts.onBuffering?.(b); }
  }

  function tick() {
    if (destroyed || !el || !started) return;
    const cur = el.currentTime;
    const rs = ranges();
    const plan = planTick({ ranges: rs, cur, streamStart, streamLive, paused, total });
    if (plan.restartAt !== null) {
      void start(plan.restartAt);
    } else {
      setPaused(plan.pause);
    }
    reportBuffering();
    const now = Date.now();
    if (sb && !sb.updating && queue.length === 0 && now - lastEvict > 5000) {
      lastEvict = now;
      const ev = planEvict(rs, cur, total);
      if (ev && ev.end > ev.start) {
        try { sb.remove(ev.start, ev.end); } catch { /* réessayé plus tard */ }
      }
    }
  }

  const onTick = () => tick();
  const EVENTS = ["seeking", "timeupdate", "waiting", "loadeddata", "canplay", "seeked", "playing"] as const;

  return {
    /** URL `blob:` à donner à l'élément média. */
    url,
    get started() { return started; },
    /** Branche l'élément média (ou le débranche avec `null`). */
    attach(next: HTMLMediaElement | null) {
      if (el === next) return;
      if (el) for (const ev of EVENTS) el.removeEventListener(ev, onTick);
      el = next;
      if (el) for (const ev of EVENTS) el.addEventListener(ev, onTick);
      if (timer === null && el) timer = setInterval(onTick, 500);
      if (!el && timer !== null) { clearInterval(timer); timer = null; }
    },
    /** Position souhaitée (avant que l'élément ait des données) : lance le premier flux si besoin. */
    request(sec: number) {
      if (!started) void start(Math.max(0, sec - LEAD_IN));
    },
    destroy() {
      destroyed = true;
      gen++;
      stopStream();
      this.attach(null);
      queue.length = 0;
      try { if (ms.readyState === "open") ms.endOfStream(); } catch { /* rien */ }
      URL.revokeObjectURL(url);
    },
  };
}

export type StreamEngine = ReturnType<typeof createStreamEngine>;
