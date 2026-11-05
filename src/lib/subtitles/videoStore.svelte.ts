// videoStore.svelte.ts — état de la lecture vidéo de la modale de calage (direct ou proxy ffmpeg).
// Modèle : `searchStore.svelte.ts` (événements Tauri). Logique pure : `playbackModel.ts`.
//
// - Direct : `allow_asset_once(path)` → URL asset → `<video src>`. Proxy : 3 extraits H.264+AAC générés par le Rust,
//   lus UN À LA FOIS, chacun autorisé à la demande (asset protocol : pas de blob URL, aucun gros binaire via `invoke`).
// - `currentTimeMs` est toujours le TEMPS RÉEL de la vidéo d'origine (extrait → réel via `playbackModel`).
// - Si la lecture directe échoue (`onMediaError`), on retombe sur le proxy avec un message clair.

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  decidePlayback, extractTimeToRealTime, nearestExtract, realTimeToExtractTime, startTimeMs,
  type CanPlay, type ExtractMap, type PlaybackMode, type PlaybackProbe, type ProxyExtract,
} from "./playbackModel";

export type VideoStatus = "idle" | "probing" | "ready" | "error";
export type ProxyStatus = "idle" | "generating" | "ready" | "error";

export interface ProxyProgressPayload {
  phase: "extract" | "finalize";
  extract_index: number;
  percent: number;
}

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function createVideoStore() {
  let status = $state<VideoStatus>("idle");
  let error = $state<string | null>(null);
  let notice = $state<string | null>(null);
  let probe = $state.raw<PlaybackProbe | null>(null);
  let mode = $state<PlaybackMode | null>(null);
  let src = $state<string | null>(null);

  let proxyState = $state<ProxyStatus>("idle");
  let extracts = $state.raw<ProxyExtract[]>([]);
  let currentExtractIndex = $state(0);
  let progress = $state<ProxyProgressPayload | null>(null);
  let audioIndex = $state(0);
  /** Extrait index → URL asset (remplie à la demande). */
  let extractUrls = $state.raw<Map<number, string>>(new Map());

  let currentTimeMs = $state(0);
  /** Demande de déplacement en secondes DANS le média courant (le lecteur l'applique dès que possible). */
  let seekTarget = $state<{ sec: number; id: number } | null>(null);

  let sourcePath = "";
  let epoch = 0;
  let seekId = 0;
  const allowed = new Set<string>();
  const unlisten: UnlistenFn[] = [];

  const map = $derived<ExtractMap>({ extracts, startTimeMs: probe ? startTimeMs(probe) : 0 });

  async function allow(path: string): Promise<string> {
    const url = await invoke<string>("allow_asset_once", { path });
    allowed.add(path);
    return url;
  }

  async function release(path: string): Promise<void> {
    if (!allowed.delete(path)) return;
    try { await invoke("release_asset", { path }); } catch { /* idempotent côté Rust */ }
  }

  async function listenAll(my: number) {
    unlisten.push(
      await listen<ProxyProgressPayload>("proxy-progress", (e) => { if (my === epoch) progress = e.payload; }),
      await listen<{ extracts: ProxyExtract[] }>("proxy-done", (e) => { if (my === epoch) void onProxyDone(e.payload.extracts); }),
      await listen<{ message: string }>("proxy-error", (e) => {
        if (my !== epoch) return;
        proxyState = "error";
        error = e.payload.message;
      }),
    );
  }

  async function onProxyDone(list: ProxyExtract[]) {
    extracts = [...list].sort((a, b) => a.index - b.index);
    proxyState = "ready";
    progress = null;
    error = null;
    await switchToExtract(0, 0);
  }

  // ── Ouverture ──────────────────────────────────────────────────────────────

  async function open(path: string, canPlay: CanPlay): Promise<void> {
    const my = ++epoch;
    sourcePath = path;
    status = "probing";
    error = null;
    notice = null;
    try {
      await listenAll(my);
      const p = await invoke<PlaybackProbe>("probe_playback", { path });
      if (my !== epoch) return;
      probe = p;
      audioIndex = 0;
      mode = decidePlayback(p, canPlay);
      if (mode === "direct") {
        src = await allow(path);
        if (my !== epoch) return;
        status = "ready";
      } else {
        status = "ready";
        await startProxy(audioIndex);
      }
    } catch (e) {
      if (my !== epoch) return;
      status = "error";
      error = msg(e);
    }
  }

  // ── Proxy ──────────────────────────────────────────────────────────────────

  /** Génère (ou récupère du cache) les extraits pour une piste audio. `force` : régénère sans cache. */
  async function startProxy(index = audioIndex, force = false): Promise<void> {
    const my = epoch;
    mode = "proxy";
    audioIndex = index;
    proxyState = "generating";
    progress = null;
    error = null;
    extracts = [];
    extractUrls = new Map();
    src = null;
    for (const p of [...allowed]) if (p !== sourcePath) await release(p);
    try {
      await invoke("start_proxy_generation", { path: sourcePath, audioIndex: index, force });
    } catch (e) {
      if (my !== epoch) return;
      proxyState = "error";
      error = msg(e);
    }
  }

  async function cancelProxy(): Promise<void> {
    try { await invoke("cancel_proxy_generation"); } catch { /* rien à annuler */ }
    if (proxyState === "generating") proxyState = "idle";
  }

  /** Lit l'extrait `index` (un seul autorisé à la fois : le précédent est relâché). */
  async function switchToExtract(index: number, positionMs = 0): Promise<void> {
    const my = epoch;
    const target = extracts.find((e) => e.index === index);
    if (!target) return;
    const previous = extracts.find((e) => e.index === currentExtractIndex);
    try {
      const url = await allow(target.path);
      if (my !== epoch) return;
      if (previous && previous.index !== index) await release(previous.path);
      extractUrls = new Map(extractUrls).set(index, url);
      currentExtractIndex = index;
      src = url;
      seekTarget = { sec: positionMs / 1000, id: ++seekId };
    } catch (e) {
      if (my !== epoch) return;
      proxyState = "error";
      error = msg(e);
    }
  }

  // ── Position ───────────────────────────────────────────────────────────────

  /** Appelé à chaque image par le lecteur (`requestVideoFrameCallback`) avec `metadata.mediaTime` en secondes. */
  function reportFrame(mediaTimeSec: number): number {
    const ms = Math.round(mediaTimeSec * 1000);
    currentTimeMs = mode === "proxy" ? extractTimeToRealTime(map, currentExtractIndex, ms) : ms;
    return currentTimeMs;
  }

  /** Déplace la lecture à un temps RÉEL. En proxy, saute vers l'extrait le plus proche si le temps n'est dans aucun. */
  async function seekReal(realMs: number): Promise<void> {
    notice = null;
    if (mode !== "proxy") {
      seekTarget = { sec: Math.max(0, realMs / 1000), id: ++seekId };
      return;
    }
    let pos = realTimeToExtractTime(map, realMs);
    if (!pos) {
      pos = nearestExtract(map, realMs);
      if (pos) notice = "Ce moment n'est pas dans les extraits de prévisualisation : lecture déplacée vers l'extrait le plus proche.";
    }
    if (!pos) return;
    if (pos.extractIndex === currentExtractIndex && src) {
      seekTarget = { sec: pos.extractPositionMs / 1000, id: ++seekId };
    } else {
      await switchToExtract(pos.extractIndex, pos.extractPositionMs);
    }
  }

  /** La WebView n'a pas pu lire le fichier alors que `canPlayType` disait « maybe » : repli sur le proxy. */
  async function onMediaError(): Promise<void> {
    if (mode === "direct") {
      notice = "La lecture directe a échoué : un proxy de prévisualisation est généré à la place.";
      if (src) await release(sourcePath);
      await startProxy(audioIndex);
    } else if (proxyState !== "error") {
      proxyState = "error";
      error = "Le proxy n'a pas pu être lu.";
    }
  }

  /** Changer de piste audio : en direct, WebView2 ne sait pas le faire → proxy ; en proxy → régénération. */
  async function changeAudioTrack(index: number): Promise<void> {
    if (index === audioIndex && mode === "proxy") return;
    await startProxy(index);
  }

  async function close(): Promise<void> {
    epoch++;
    if (proxyState === "generating") await cancelProxy();
    for (const u of unlisten.splice(0)) u();
    for (const p of [...allowed]) await release(p);
    src = null;
    status = "idle";
    mode = null;
    probe = null;
    extracts = [];
    extractUrls = new Map();
    proxyState = "idle";
    progress = null;
    seekTarget = null;
  }

  return {
    get status() { return status; },
    get error() { return error; },
    get notice() { return notice; },
    get probe() { return probe; },
    get mode() { return mode; },
    get src() { return src; },
    get proxyState() { return proxyState; },
    get extracts() { return extracts; },
    get currentExtractIndex() { return currentExtractIndex; },
    get extractUrls() { return extractUrls; },
    get progress() { return progress; },
    get audioIndex() { return audioIndex; },
    get currentTimeMs() { return currentTimeMs; },
    get seekTarget() { return seekTarget; },
    open, startProxy, cancelProxy, switchToExtract, reportFrame, seekReal, onMediaError, changeAudioTrack, close,
  };
}

export type VideoStore = ReturnType<typeof createVideoStore>;
