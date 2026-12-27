// videoStore.svelte.ts — état de la lecture vidéo de la modale de calage (direct ou proxy ffmpeg).
// Modèle : `searchStore.svelte.ts` (événements Tauri). Logique pure : `playbackModel.ts`.
//
// - Direct : `allow_asset_once(path)` → URL asset → `<video src>`. Proxy : 3 extraits H.264+AAC générés par le Rust,
//   lus UN À LA FOIS, chacun autorisé à la demande (asset protocol : pas de blob URL, aucun gros binaire via `invoke`).
// - `currentTimeMs` est toujours le TEMPS RÉEL de la vidéo d'origine (extrait → réel via `playbackModel`).
// - Si la lecture directe échoue (`onMediaError`), on retombe sur le proxy avec un message clair.
// - Sans proxy (`open(path, canPlay, { proxy: false })`, éditeur de chapitres) : un fichier non lisible directement n'est PAS converti ;
//   `framesOnly` passe à vrai et l'appelant se rabat sur des images fixes (`generate_thumbnail`). Même repli si la lecture directe échoue.
// - Proxy PROGRESSIF : le Rust émet `proxy-extract` dès qu'un extrait est prêt ; le premier lance la lecture sans
//   attendre les autres (`proxyComplete` passe à vrai sur `proxy-done`). `canPlay` du navigateur : `webViewCanPlay`.
// - Aperçu À LA DEMANDE (mode « stream », préféré au proxy quand Media Source le permet) : flux ffmpeg encodé sur la
//   carte graphique depuis n'importe quelle position (`#lib/sync/streamEngine`), lecture en moins d'une seconde.
//   `currentTimeMs` = temps du lecteur, comme en direct. La vidéo est recopiée sans réencodage quand la WebView sait la
//   lire (`#lib/sync/streamCopy`) ; échec de la copie → flux réencodé ; échec du flux → repli sur le proxy à extraits.

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  canPlayFromType, decidePlayback, extractTimeToRealTime, nearestExtract, realTimeToExtractTime, startTimeMs,
  type CanPlay, type ExtractMap, type PlaybackMode, type PlaybackProbe, type ProxyExtract,
} from "./playbackModel";
import { createStreamEngine, streamSupported, type StreamEngine } from "#lib/sync/streamEngine";
import { planCopy } from "#lib/sync/streamCopy";

export type VideoStatus = "idle" | "probing" | "ready" | "error";
export type ProxyStatus = "idle" | "generating" | "ready" | "error";

export interface ProxyProgressPayload {
  phase: "extract" | "finalize";
  extract_index: number;
  percent: number;
}

/** `canPlayType` de la WebView, injecté dans `open` (la seule partie qui touche le DOM). */
export const webViewCanPlay: CanPlay = (mime) => canPlayFromType(document.createElement("video").canPlayType(mime));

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
  /** Nombre d'extraits prévus par le Rust (0 tant qu'inconnu) et fin de génération (tous prêts, ou annulation). */
  let expected = $state(0);
  let proxyComplete = $state(false);
  /** Un extrait est en cours de chargement dans le lecteur : les suivants ne doivent pas le doubler. */
  let firstLoading = false;
  let currentExtractIndex = $state(0);
  let progress = $state<ProxyProgressPayload | null>(null);
  let audioIndex = $state(0);
  /** Extrait index → URL asset (remplie à la demande). */
  let extractUrls = $state.raw<Map<number, string>>(new Map());

  let currentTimeMs = $state(0);
  /** Demande de déplacement en secondes DANS le média courant (le lecteur l'applique dès que possible). */
  let seekTarget = $state<{ sec: number; id: number } | null>(null);

  /** Faux : jamais de proxy ffmpeg (lecture directe ou images fixes seulement). */
  let proxyAllowed = $state(true);
  /** Pas de lecture possible ici (proxy refusé, fichier non lisible directement) : seules des images fixes sont montrables. */
  const framesOnly = $derived(!proxyAllowed && mode === "proxy");

  /** Mode « stream » : moteur du lecteur vidéo, élément branché, et pas d'image à la position (chargement). */
  let engine: StreamEngine | null = null;
  let engineEl: HTMLMediaElement | null = null;
  let buffering = $state(false);

  /** Copie directe écartée pour ce fichier (la WebView n'a pas su la lire). */
  let copyFailed = false;

  let sourcePath = "";
  let epoch = 0;
  let seekId = 0;
  const allowed = new Set<string>();
  const unlisten: UnlistenFn[] = [];

  /** Lecture déjà possible, mais des extraits sont encore en préparation en arrière-plan. */
  const backgroundBusy = $derived(mode === "proxy" && proxyState === "ready" && !proxyComplete);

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
      await listen<{ extract: ProxyExtract; expected?: number }>("proxy-extract", (e) => { if (my === epoch) void onProxyExtract(e.payload.extract, e.payload.expected); }),
      await listen<{ extracts: ProxyExtract[]; expected?: number }>("proxy-done", (e) => { if (my === epoch) void onProxyDone(e.payload.extracts, e.payload.expected); }),
      await listen<{ message: string }>("proxy-error", (e) => {
        if (my !== epoch) return;
        proxyState = "error";
        error = e.payload.message;
      }),
    );
  }

  /** Charge dans le lecteur le premier extrait disponible, une seule fois par génération. */
  async function playFirstAvailable(index: number): Promise<void> {
    if (src !== null || firstLoading) return;
    firstLoading = true;
    try { await switchToExtract(index, 0); } finally { firstLoading = false; }
  }

  /** Un extrait vient d'être produit : la lecture est possible sans attendre les autres. */
  async function onProxyExtract(extract: ProxyExtract, total?: number): Promise<void> {
    if (total) expected = total;
    extracts = [...extracts.filter((e) => e.index !== extract.index), extract].sort((a, b) => a.index - b.index);
    proxyState = "ready";
    progress = null;
    error = null;
    await playFirstAvailable(extract.index);
  }

  async function onProxyDone(list: ProxyExtract[], total?: number): Promise<void> {
    extracts = [...list].sort((a, b) => a.index - b.index);
    expected = total ?? list.length;
    proxyComplete = true;
    proxyState = "ready";
    progress = null;
    error = null;
    if (list.length < expected) notice = "Certains extraits n'ont pas pu être générés : la vérification du calage sera limitée aux extraits disponibles.";
    await playFirstAvailable(extracts[0]?.index ?? 0);
  }

  // ── Ouverture ──────────────────────────────────────────────────────────────

  /** `audioIndex` : piste audio à entendre d'emblée (éditeur de calage audio). Au-delà de la 1ʳᵉ, la lecture directe ne sait pas la choisir → proxy. */
  async function open(path: string, canPlay: CanPlay, opts: { proxy?: boolean; audioIndex?: number } = {}): Promise<void> {
    const my = ++epoch;
    dropEngine();
    if (path !== sourcePath) copyFailed = false;
    sourcePath = path;
    proxyAllowed = opts.proxy !== false;
    status = "probing";
    error = null;
    notice = null;
    try {
      await listenAll(my);
      const p = await invoke<PlaybackProbe>("probe_playback", { path });
      if (my !== epoch) return;
      probe = p;
      const wanted = opts.audioIndex ?? 0;
      audioIndex = wanted > 0 && wanted < p.audio_tracks.length ? wanted : 0;
      mode = audioIndex > 0 && proxyAllowed ? "proxy" : decidePlayback(p, canPlay);
      if (mode === "direct") {
        src = await allow(path);
        if (my !== epoch) return;
        status = "ready";
      } else if (!proxyAllowed) {
        src = null; // `framesOnly` : l'appelant affiche des images fixes
        status = "ready";
      } else if (streamSupported(false, p.audio_tracks.length > 0)) {
        openStream(my);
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

  // ── Aperçu à la demande ────────────────────────────────────────────────────

  function streamOptions(audioOnly: boolean) {
    return {
      path: sourcePath,
      audioIndex,
      audioOnly,
      hasAudio: (probe?.audio_tracks.length ?? 0) > 0,
      durationSec: probe?.duration ?? 0,
      startTimeSec: probe ? startTimeMs(probe) / 1000 : 0,
      codec: probe?.video_codec ?? "",
    };
  }

  /** Bascule en mode « stream » : le premier flux part à la première position demandée (ou au début). */
  function openStream(my: number): void {
    dropEngine();
    mode = "stream";
    proxyState = "idle";
    const e = createStreamEngine({
      ...streamOptions(false),
      copy: probe && !copyFailed ? planCopy(probe, (m) => MediaSource.isTypeSupported(m)) : null,
      onBuffering: (b) => { if (my === epoch) buffering = b; },
      onError: (message) => { if (my === epoch && engine === e) void streamFailed(message); },
    });
    engine = e;
    if (engineEl) e.attach(engineEl);
    src = e.url;
    // Sans position demandée par le lecteur (reprise, première réplique) : on démarre au début.
    setTimeout(() => { if (my === epoch && engine === e && !e.started) e.request(streamOptions(false).startTimeSec); }, 150);
  }

  function dropEngine(): void {
    engine?.destroy();
    engine = null;
    buffering = false;
  }

  /** Le flux n'a pas pu être produit ou lu : repli sur le proxy à extraits (ancien chemin, plus lent mais éprouvé). */
  async function streamFailed(message: string): Promise<void> {
    if (engine?.copying) {
      // La copie directe n'a pas pu être lue : même position, vidéo réencodée. Rien à signaler à l'utilisateur.
      const at = seekTarget?.sec ?? currentTimeMs / 1000;
      const sec = engineEl && engineEl.currentTime > 0 ? engineEl.currentTime : at;
      copyFailed = true;
      openStream(epoch);
      await seekReal(sec * 1000);
      return;
    }
    dropEngine();
    src = null;
    notice = `L'aperçu rapide a échoué (${message}) : un aperçu par extraits est préparé à la place.`;
    await startProxy(audioIndex);
  }

  /** Le lecteur branche (ou débranche) son élément vidéo : le moteur suit ses déplacements et sa lecture. */
  function bindElement(next: HTMLMediaElement | null): void {
    engineEl = next;
    engine?.attach(next);
  }

  /**
   * Second lecteur audio seul (piste décalée écoutée à part pendant un calage audio), même piste, flux à part :
   * il peut être plusieurs minutes avant ou après la vidéo. `null` hors mode « stream » (l'élément lit alors `src`).
   */
  function createCompanion(): StreamEngine | null {
    if (mode !== "stream" || !probe) return null;
    const my = epoch;
    return createStreamEngine({
      ...streamOptions(true),
      onError: (message) => { if (my === epoch) notice = `L'écoute décalée est indisponible (${message}).`; },
    });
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
    expected = 0;
    proxyComplete = false;
    firstLoading = false;
    extractUrls = new Map();
    src = null;
    for (const p of [...allowed]) if (p !== sourcePath) await release(p);
    try {
      // La durée vient de la sonde déjà faite : le Rust évite un second ffprobe avant le premier encodage.
      await invoke("start_proxy_generation", { path: sourcePath, audioIndex: index, force, durationSecs: probe?.duration });
    } catch (e) {
      if (my !== epoch) return;
      proxyState = "error";
      error = msg(e);
    }
  }

  async function cancelProxy(): Promise<void> {
    try { await invoke("cancel_proxy_generation"); } catch { /* rien à annuler */ }
    if (proxyState === "generating") proxyState = "idle";
    else if (backgroundBusy) proxyComplete = true; // lecture déjà lancée : on garde les extraits prêts, plus d'attente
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
      engine?.request(realMs / 1000); // mode « stream » : premier flux à cette position
      seekTarget = { sec: Math.max(0, realMs / 1000), id: ++seekId };
      return;
    }
    let pos = realTimeToExtractTime(map, realMs);
    if (!pos) {
      pos = nearestExtract(map, realMs);
      if (pos) {
        notice = backgroundBusy
          ? "Ce moment est dans un extrait encore en préparation : lecture déplacée vers l'extrait disponible le plus proche."
          : "Ce moment n'est pas dans les extraits de prévisualisation : lecture déplacée vers l'extrait le plus proche.";
      }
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
    if (mode === "stream") {
      await streamFailed("lecture impossible");
    } else if (mode === "direct" && !proxyAllowed) {
      if (src) await release(sourcePath);
      src = null;
      mode = "proxy"; // « non lisible directement » : `framesOnly` devient vrai
      notice = "La lecture directe a échoué : aperçu par images fixes.";
    } else if (mode === "direct") {
      notice = "La lecture directe a échoué : un proxy de prévisualisation est généré à la place.";
      if (src) await release(sourcePath);
      await startProxy(audioIndex);
    } else if (proxyAllowed && proxyState !== "error") {
      proxyState = "error";
      error = "Le proxy n'a pas pu être lu.";
    }
  }

  /** Changer de piste audio : en direct, WebView2 ne sait pas le faire → proxy ; en proxy → régénération. */
  async function changeAudioTrack(index: number): Promise<void> {
    if (index === audioIndex && (mode === "proxy" || mode === "stream")) return;
    if (mode === "stream") {
      audioIndex = index;
      openStream(epoch);
      return;
    }
    // Lecture directe : l'aperçu à la demande (si la WebView le lit) démarre en moins d'une seconde, là où le proxy
    // à extraits doit d'abord encoder ; l'appelant replace la lecture à sa position (`seekReal`).
    if (mode === "direct" && proxyAllowed && probe && streamSupported(false, probe.audio_tracks.length > 0)) {
      await release(sourcePath);
      audioIndex = index;
      openStream(epoch);
      return;
    }
    await startProxy(index);
  }

  async function close(): Promise<void> {
    epoch++;
    if (proxyState === "generating" || backgroundBusy) await cancelProxy();
    dropEngine();
    engineEl = null;
    for (const u of unlisten.splice(0)) u();
    for (const p of [...allowed]) await release(p);
    src = null;
    status = "idle";
    mode = null;
    probe = null;
    extracts = [];
    extractUrls = new Map();
    expected = 0;
    proxyComplete = false;
    firstLoading = false;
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
    get expected() { return expected; },
    get framesOnly() { return framesOnly; },
    get backgroundBusy() { return backgroundBusy; },
    get extracts() { return extracts; },
    get currentExtractIndex() { return currentExtractIndex; },
    get extractUrls() { return extractUrls; },
    get progress() { return progress; },
    get audioIndex() { return audioIndex; },
    get currentTimeMs() { return currentTimeMs; },
    get buffering() { return buffering; },
    /** Position (s) déjà chargée : le saut n'attendra pas. */
    hasData: (sec: number) => engine?.hasData(sec) ?? false,
    get seekTarget() { return seekTarget; },
    open, startProxy, cancelProxy, switchToExtract, reportFrame, seekReal, onMediaError, changeAudioTrack, close,
    bindElement, createCompanion,
  };
}

export type VideoStore = ReturnType<typeof createVideoStore>;
