// Store de la modale de calage (Phase 4, mode image) : un store par ouverture de la modale (`createSyncStore`).
// Charge le SRT (cache disque d'abord, `download_subtitle` en repli), garde la piste d'origine intacte, recalcule la
// piste calée à chaque changement et fournit l'aperçu (`generate_thumbnail`, à la seconde) avec cache FIFO et
// annulation par époque : seule la dernière demande met l'aperçu à jour (même principe que `kindLookupStore`).
// Aucune lecture vidéo, aucune écriture disque.

import { invoke } from "@tauri-apps/api/core";
import { decodeSubtitleBytes } from "../stores/files/externalSub";
import {
  computeTwoPointSync,
  fpsSyncPreset,
  parseAss,
  parseSrt,
  retimeTrack,
  serializeSrt,
  syncOnCue,
  type SubtitleTrack,
} from "./subtitleModel";
import {
  deleteCue, fixTiming, insertCue, mergeWithNext, removeHearingImpaired, replaceAll as replaceAllCues, snapshotMatches, splitCue,
  stripTags as stripCueTags, toTrackTime, updateCueText, updateCueTimes, type CleanResult, type EditResult, type EditSnapshot,
} from "./cueEdits";
import {
  STYLE_PRESETS, addStyle as addAssStyle, deleteStyle as deleteAssStyle, presetPatch, renameStyle as renameAssStyle,
  serializeAss, setCueStyle as setAssCueStyle, toAss, updateStyle as updateAssStyle, type AssStyle, type StyleResult,
} from "./assModel";
import { buildSavePlan, fileNameOf, savePathCandidates, type SaveContext, type SaveOptions } from "./saveModel";
import {
  DISPLAY_DEFAULTS,
  activeIndexAt,
  canAddToFile,
  computeBeforeAfter,
  isDirty,
  readTwoPointDrafts,
  thumbSecond,
  thumbTimestamp,
  validateOffset,
  validateScale,
  type DisplaySettings,
  type TwoPointDraft,
} from "./syncModel";

export const THUMB_CACHE_MAX = 50;
export const THUMB_DEBOUNCE_MS = 150;
export const TIME_STEP_MS = 1000;
/** Étapes d'annulation conservées. */
export const HISTORY_MAX = 200;
/** Frappes successives dans le texte d'une même réplique regroupées en une seule étape d'annulation. */
export const TEXT_COALESCE_MS = 1200;

export interface SyncSource {
  /** Vidéo dont on affiche l'image. */
  videoPath: string;
  /** `file_id` OpenSubtitles (identifiant de `files[]`). */
  fileId: number;
  /** Chemin du SRT déjà téléchargé (Phase 3) ; absent ou illisible → `download_subtitle`. */
  knownPath?: string | null;
}

export type LoadStatus = "idle" | "loading" | "ready" | "error";
export type ThumbState =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready"; src: string }
  | { state: "error"; message: string };

export type SaveState =
  | { state: "idle" }
  | { state: "saving" }
  | { state: "saved"; path: string; overwritten: boolean }
  | { state: "error"; message: string };

export type SaveOutcome = { ok: true; path: string; overwritten: boolean } | { ok: false; error: string };

/** Contexte de l'enregistrement fourni par la modale. */
export interface SaveRequest extends SaveContext {
  /** Appelée quand le nom voulu existe déjà : `true` = remplacer, `false` = garder les deux (numérotation). */
  confirmReplace?: (fileName: string) => Promise<boolean>;
}

const EMPTY: SubtitleTrack = { cues: [], format: "srt", encoding: "utf-8" };

async function readBytes(path: string): Promise<Uint8Array> {
  const { readFile } = await import("@tauri-apps/plugin-fs");
  return readFile(path);
}

function parseByPath(path: string, text: string): SubtitleTrack {
  return /\.(ass|ssa)$/i.test(path) ? parseAss(text) : parseSrt(text);
}

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function createSyncStore() {
  let status = $state<LoadStatus>("idle");
  let error = $state<string | null>(null);
  /** Piste telle que chargée (jamais modifiée) ; `originalTrack` est la piste d'origine ÉDITÉE (= `baseTrack` sans édition). */
  let baseTrack = $state.raw<SubtitleTrack>(EMPTY);
  let originalTrack = $state.raw<SubtitleTrack>(EMPTY);
  let past = $state.raw<SubtitleTrack[]>([]);
  let future = $state.raw<SubtitleTrack[]>([]);
  /** Dernière frappe (réplique ou style, instant) : regroupement des étapes d'annulation. */
  let lastText: { key: number | string; at: number } | null = null;
  /** Appelé à chaque NOUVELLE étape d'annulation (Studio : historique commun à tous les outils). */
  let onStep: (() => void) | null = null;
  let currentTrack = $state.raw<SubtitleTrack>(EMPTY);
  let srtPath = $state<string | null>(null);
  let utf8 = $state(true);

  let offsetMs = $state(0);
  let scale = $state(1);
  let fpsPreset = $state<string | null>(null);

  let currentTimeMs = $state(0);
  let selectedCueIndex = $state<number | null>(null);
  let thumb = $state<ThumbState>({ state: "idle" });
  let display = $state<DisplaySettings>({ ...DISPLAY_DEFAULTS });
  let saveState = $state<SaveState>({ state: "idle" });

  let videoPath = "";
  /** Non nul quand une vidéo est en lecture : la position vient d'elle (`setPlaybackTime`), plus des miniatures. */
  let seekHandler: ((ms: number) => void) | null = null;
  let playbackActive = $state(false);
  let loadEpoch = 0;
  let thumbEpoch = 0;
  let debounce: ReturnType<typeof setTimeout> | null = null;
  /** seconde → image JPEG en base64. L'ordre d'insertion de `Map` sert de FIFO. */
  const cache = new Map<number, string>();

  const activeIndex = $derived(activeIndexAt(currentTrack, currentTimeMs));
  const beforeAfter = $derived.by(() => {
    const ref = selectedCueIndex ?? (activeIndex >= 0 ? activeIndex : null);
    const cue = ref !== null ? originalTrack.cues[ref] : undefined;
    return cue ? computeBeforeAfter(cue, offsetMs, scale) : null;
  });

  function recompute() {
    currentTrack = retimeTrack(originalTrack, { scale, offsetMs });
  }

  // ── Chargement ─────────────────────────────────────────────────────────────

  async function open(src: SyncSource): Promise<void> {
    const my = ++loadEpoch;
    videoPath = src.videoPath;
    status = "loading";
    error = null;
    try {
      let path = src.knownPath ?? null;
      let bytes: Uint8Array | null = null;
      if (path) {
        try {
          bytes = await readBytes(path);
        } catch {
          bytes = null; // cache purgé ou déplacé : on repasse par `download_subtitle`
        }
      }
      if (!bytes) {
        if (!(src.fileId > 0)) throw new Error("Fichier de sous-titre illisible.");
        const dl = await invoke<{ path: string }>("download_subtitle", { fileId: src.fileId });
        if (my !== loadEpoch) return;
        path = dl.path;
        bytes = await readBytes(path);
      }
      if (my !== loadEpoch) return;
      const { text, utf8: isUtf8 } = decodeSubtitleBytes(bytes);
      const track = parseByPath(path ?? "", text);
      if (track.cues.length === 0) throw new Error("Aucune réplique lisible dans ce fichier.");
      baseTrack = track;
      originalTrack = track;
      currentTrack = track;
      past = [];
      future = [];
      lastText = null;
      srtPath = path;
      utf8 = isUtf8;
      offsetMs = 0;
      scale = 1;
      fpsPreset = null;
      selectedCueIndex = null;
      status = "ready";
      // Lecteur déjà en cours (changement de piste dans le Studio) : l'image affichée ne bouge pas.
      if (!playbackActive || currentTimeMs === 0) setTimeMs(track.cues[0].startMs);
    } catch (e) {
      if (my !== loadEpoch) return;
      status = "error";
      error = `Impossible de charger le sous-titre : ${msg(e)}`;
    }
  }

  // ── Position et aperçu ─────────────────────────────────────────────────────

  function putCache(sec: number, b64: string) {
    cache.delete(sec);
    cache.set(sec, b64);
    while (cache.size > THUMB_CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }

  async function loadThumbnail(ms: number): Promise<void> {
    const my = ++thumbEpoch;
    const sec = thumbSecond(ms);
    const hit = cache.get(sec);
    if (hit !== undefined) {
      thumb = { state: "ready", src: hit };
      return;
    }
    if (!videoPath) return;
    thumb = { state: "loading" };
    try {
      const b64 = await invoke<string>("generate_thumbnail", { path: videoPath, timestamp: thumbTimestamp(ms) });
      putCache(sec, b64); // valable même si une demande plus récente a pris le relais
      if (my === thumbEpoch) thumb = { state: "ready", src: b64 };
    } catch (e) {
      if (my === thumbEpoch) thumb = { state: "error", message: `Impossible de générer l'aperçu : ${msg(e)}` };
    }
  }

  /** `debounceMs > 0` : regroupe les demandes d'aperçu rapprochées (boutons ±1 s répétés). */
  function setTimeMs(ms: number, debounceMs = 0): void {
    currentTimeMs = Math.max(0, Math.round(Number.isFinite(ms) ? ms : 0));
    if (seekHandler) {
      // Lecture active : on déplace la vidéo, la position remonte ensuite par `setPlaybackTime` ; pas de miniature.
      thumbEpoch++;
      seekHandler(currentTimeMs);
      return;
    }
    thumbEpoch++; // toute demande en vol devient obsolète
    if (debounce) clearTimeout(debounce);
    debounce = null;
    if (debounceMs > 0) {
      const at = currentTimeMs;
      debounce = setTimeout(() => {
        debounce = null;
        void loadThumbnail(at);
      }, debounceMs);
    } else {
      void loadThumbnail(currentTimeMs);
    }
  }

  /** Branche (ou débranche, avec `null`) la lecture vidéo : `onSeek` reçoit les demandes de déplacement. */
  function attachPlayback(onSeek: ((ms: number) => void) | null): void {
    seekHandler = onSeek;
    playbackActive = onSeek !== null;
    if (onSeek) thumbEpoch++;
  }

  /** Position publiée par la vidéo (à chaque image). Ne déclenche aucune miniature. */
  function setPlaybackTime(ms: number): void {
    if (!Number.isFinite(ms)) return;
    currentTimeMs = Math.max(0, Math.round(ms));
  }

  const stepTime = (deltaMs: number) => setTimeMs(currentTimeMs + deltaMs, THUMB_DEBOUNCE_MS);
  const retryThumbnail = () => void loadThumbnail(currentTimeMs);

  function selectCue(index: number | null): void {
    selectedCueIndex = index !== null && index >= 0 && index < originalTrack.cues.length ? index : null;
  }

  // ── Calage (chaque méthode renvoie un message d'erreur, ou `null` si appliqué) ─────────────────────────

  function setOffset(ms: number): string | null {
    const v = validateOffset(ms);
    if (!v.ok) return v.error;
    offsetMs = Math.round(ms);
    fpsPreset = null;
    recompute();
    return null;
  }

  function setScale(s: number): string | null {
    const v = validateScale(s);
    if (!v.ok) return v.error;
    scale = s;
    fpsPreset = null;
    recompute();
    return null;
  }

  /** La réplique sélectionnée est ramenée à l'image affichée (échelle courante conservée). */
  function syncOnSelectedCue(): string | null {
    if (selectedCueIndex === null) return "Sélectionnez d'abord une réplique dans la liste.";
    const scaled = retimeTrack(originalTrack, { scale });
    const { offsetMs: next } = syncOnCue(scaled, selectedCueIndex, currentTimeMs);
    return setOffset(next);
  }

  function applyTwoPointSync(p1: TwoPointDraft, p2: TwoPointDraft): string | null {
    const input = readTwoPointDrafts(originalTrack, p1, p2);
    if ("error" in input) return input.error;
    const r = computeTwoPointSync(input);
    if ("error" in r) return r.error;
    const o = validateOffset(Math.round(r.offsetMs));
    if (!o.ok) return o.error;
    scale = r.scale;
    offsetMs = Math.round(r.offsetMs);
    fpsPreset = null;
    recompute();
    return null;
  }

  function applyFpsPreset(from: number, to: number, id?: string): string | null {
    const p = fpsSyncPreset(from, to);
    if (!p) return "Cadence inconnue.";
    scale = p.scale;
    offsetMs = p.offsetMs;
    fpsPreset = id ?? `${from}>${to}`;
    recompute();
    return null;
  }

  function reset(): void {
    offsetMs = 0;
    scale = 1;
    fpsPreset = null;
    currentTrack = originalTrack;
  }

  /** Remet un calage entier (historique du Studio). */
  function restoreCalage(c: { offsetMs: number; scale: number; fpsPreset: string | null }): void {
    offsetMs = c.offsetMs;
    scale = c.scale;
    fpsPreset = c.fpsPreset;
    recompute();
  }

  function setDisplay(patch: Partial<DisplaySettings>): void {
    display = { ...display, ...patch };
  }

  // ── Édition des répliques (piste d'origine ; les temps reçus sont CALÉS, convertis par `toTrackTime`) ──────
  // Chaque méthode renvoie un message d'erreur, ou `null` si appliqué. Tout est annulable (`undo` / `redo`).

  const toTrack = (realMs: number) => toTrackTime(realMs, scale, offsetMs);

  function commit(r: EditResult, coalesce: number | string | null = null): string | null {
    if ("error" in r) return r.error;
    const now = Date.now();
    const merge = coalesce !== null && lastText?.key === coalesce && now - lastText.at < TEXT_COALESCE_MS && past.length > 0;
    if (!merge) past = [...past.slice(-(HISTORY_MAX - 1)), originalTrack];
    future = [];
    lastText = coalesce !== null ? { key: coalesce, at: now } : null;
    originalTrack = r.track;
    selectedCueIndex = r.index;
    recompute();
    if (!merge) onStep?.();
    return null;
  }

  function editCueText(index: number, text: string): string | null {
    return commit(updateCueText(originalTrack, index, text), index);
  }

  /** Nouveaux temps CALÉS (tels qu'affichés) ; un côté `undefined` est conservé. */
  function setCueTimes(index: number, startRealMs?: number, endRealMs?: number): string | null {
    return commit(updateCueTimes(
      originalTrack, index,
      startRealMs === undefined ? undefined : toTrack(startRealMs),
      endRealMs === undefined ? undefined : toTrack(endRealMs),
    ));
  }

  /** Nouvelle réplique (vide) à la position de lecture. */
  function insertCueAtPlayhead(text = ""): string | null {
    return commit(insertCue(originalTrack, toTrack(currentTimeMs), text));
  }

  function splitSelectedAtPlayhead(): string | null {
    if (selectedCueIndex === null) return "Sélectionnez d'abord une réplique.";
    return commit(splitCue(originalTrack, selectedCueIndex, toTrack(currentTimeMs)));
  }

  function mergeSelectedWithNext(): string | null {
    if (selectedCueIndex === null) return "Sélectionnez d'abord une réplique.";
    return commit(mergeWithNext(originalTrack, selectedCueIndex));
  }

  function deleteSelected(): string | null {
    if (selectedCueIndex === null) return "Sélectionnez d'abord une réplique.";
    return commit(deleteCue(originalTrack, selectedCueIndex));
  }

  /** Nettoyage de toute la piste : nombre de répliques modifiées (0 = rien à faire, aucune étape ajoutée). */
  function clean(r: CleanResult): number {
    if (r.changed === 0) return 0;
    const keep = selectedCueIndex !== null && selectedCueIndex < r.track.cues.length ? selectedCueIndex : null;
    commit({ track: r.track, index: keep });
    return r.changed;
  }
  const replaceAll = (find: string, replace: string, caseSensitive = false) => clean(replaceAllCues(originalTrack, find, replace, caseSensitive));
  const removeSdh = () => clean(removeHearingImpaired(originalTrack));
  const stripTags = () => clean(stripCueTags(originalTrack));
  const fixDurations = () => clean(fixTiming(originalTrack));

  // ── Styles (ASS) : un SRT est d'abord converti (`convertToAss`) ; tout est annulable ─────────────────────

  const styled = (r: StyleResult, coalesce: string | null = null): string | null =>
    "error" in r ? r.error : commit({ track: r.track, index: selectedCueIndex }, coalesce);

  /** SRT → ASS avec un style « Default » (préréglage `presetId`, classique par défaut). Déjà ASS → rien. */
  function convertToAss(presetId = "classic"): string | null {
    if (originalTrack.ass) return null;
    const preset = STYLE_PRESETS.find((p) => p.id === presetId) ?? STYLE_PRESETS[0];
    const track = toAss(originalTrack);
    const r = updateAssStyle(track, "Default", presetPatch(track, preset));
    return styled("error" in r ? { track } : r);
  }

  /** Modifie un style ; les réglages successifs d'un même style (curseur, couleur) forment une seule étape. */
  function updateStyle(name: string, patch: Partial<Omit<AssStyle, "name">>): string | null {
    return styled(updateAssStyle(originalTrack, name, patch), `style:${name}`);
  }

  function applyPreset(name: string, presetId: string): string | null {
    const preset = STYLE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return "Préréglage inconnu.";
    return styled(updateAssStyle(originalTrack, name, presetPatch(originalTrack, preset)));
  }

  /** Nouveau style copié de `from` : `{ name }` du style créé, ou `{ error }`. */
  function addStyle(from?: string): { name: string } | { error: string } {
    const r = addAssStyle(originalTrack, from);
    if ("error" in r) return { error: r.error };
    styled(r);
    return { name: r.name ?? "" };
  }

  const renameStyle = (from: string, to: string) => styled(renameAssStyle(originalTrack, from, to));
  const deleteStyle = (name: string) => styled(deleteAssStyle(originalTrack, name));
  const setCueStyle = (index: number, name: string) => styled(setAssCueStyle(originalTrack, index, name));

  function step(from: SubtitleTrack[], to: SubtitleTrack[]): [SubtitleTrack[], SubtitleTrack[]] | null {
    const prev = from[from.length - 1];
    if (!prev) return null;
    const next = [...to, originalTrack];
    originalTrack = prev;
    lastText = null;
    if (selectedCueIndex !== null && selectedCueIndex >= prev.cues.length) selectedCueIndex = prev.cues.length ? prev.cues.length - 1 : null;
    recompute();
    return [from.slice(0, -1), next];
  }
  function undo(): void {
    const r = step(past, future);
    if (r) [past, future] = r;
  }
  function redo(): void {
    const r = step(future, past);
    if (r) [future, past] = r;
  }

  /** Revient au fichier chargé (annulable). */
  function discardEdits(): void {
    if (originalTrack === baseTrack) return;
    commit({ track: baseTrack, index: null });
  }

  /** Brouillon d'édition à conserver à la fermeture (`null` sans édition ni historique). */
  function editSnapshot(): EditSnapshot | null {
    if (status !== "ready" || (past.length === 0 && future.length === 0)) return null;
    return { base: baseTrack, track: originalTrack, past, future };
  }

  /** Reprend un brouillon après `open` (ignoré s'il ne correspond plus au fichier chargé). */
  function restoreEdits(s: EditSnapshot | null): boolean {
    if (!s || status !== "ready" || !snapshotMatches(s, baseTrack)) return false;
    originalTrack = s.track;
    past = s.past;
    future = s.future;
    lastText = null;
    recompute();
    return true;
  }

  // ── Enregistrement disque (Phase 7) ────────────────────────────────────────────────────────────────
  // Ne modifie ni la piste ni le statut : la modale reste ouverte, le résultat est dans `saveState`.

  async function saveToDisk(options: SaveOptions, req: SaveRequest = {}): Promise<SaveOutcome> {
    if (status !== "ready" || currentTrack.cues.length === 0) {
      const error = "Aucun sous-titre à enregistrer.";
      saveState = { state: "error", message: error };
      return { ok: false, error };
    }
    if (saveState.state === "saving") return { ok: false, error: "Enregistrement déjà en cours." };
    saveState = { state: "saving" };
    try {
      const ass = !!originalTrack.ass;
      const ctx: SaveContext = { ...req, forced: options.forced, sdh: options.sdh, ext: ass ? "ass" : "srt" };
      const candidates = savePathCandidates(videoPath, options.language, options.outputPath, options.customDir, ctx);
      const existing = (await invoke<string[] | undefined>("check_paths_exist", { paths: candidates })) ?? [];
      let overwrite = options.overwrite;
      let plan = buildSavePlan(videoPath, options.language, options.outputPath, options.customDir, existing, overwrite, ctx);
      if (!overwrite && plan.collisionNumber !== undefined && req.confirmReplace) {
        const base = buildSavePlan(videoPath, options.language, options.outputPath, options.customDir, existing, true, ctx);
        if (await req.confirmReplace(fileNameOf(base.targetPath))) {
          overwrite = true;
          plan = base;
        }
      }
      const r = await invoke<{ path: string; overwritten: boolean }>("save_synced_subtitle", {
        path: plan.targetPath,
        content: ass ? serializeAss(currentTrack) : serializeSrt(currentTrack),
        overwrite: overwrite && plan.willOverwrite,
        videoPath,
      });
      saveState = { state: "saved", path: r.path, overwritten: r.overwritten };
      return { ok: true, path: r.path, overwritten: r.overwritten };
    } catch (e) {
      const error = msg(e);
      saveState = { state: "error", message: error };
      return { ok: false, error };
    }
  }

  function close(): void {
    seekHandler = null;
    playbackActive = false;
    loadEpoch++;
    thumbEpoch++;
    if (debounce) clearTimeout(debounce);
    debounce = null;
  }

  return {
    get status() { return status; },
    get error() { return error; },
    get originalTrack() { return originalTrack; },
    get currentTrack() { return currentTrack; },
    get srtPath() { return srtPath; },
    get utf8() { return utf8; },
    get offsetMs() { return offsetMs; },
    get scale() { return scale; },
    get fpsPreset() { return fpsPreset; },
    get currentTimeMs() { return currentTimeMs; },
    get selectedCueIndex() { return selectedCueIndex; },
    get activeIndex() { return activeIndex; },
    get beforeAfter() { return beforeAfter; },
    get thumb() { return thumb; },
    get display() { return display; },
    get saveState() { return saveState; },
    get videoPath() { return videoPath; },
    /** Les répliques ont été modifiées (texte, temps, ajout, suppression, nettoyage). */
    get edited() { return originalTrack !== baseTrack; },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    /** Étapes à annuler et à rétablir (Studio : reprises dans l'historique commun). */
    get undoDepth() { return past.length; },
    get redoDepth() { return future.length; },
    get baseTrack() { return baseTrack; },
    /** Sous-titre stylé (ASS, ou SRT converti) : styles éditables, enregistré en `.ass`. */
    get styled() { return !!originalTrack.ass; },
    get dirty() { return isDirty(offsetMs, scale) || originalTrack !== baseTrack; },
    /** Ajout au fichier par simple décalage : impossible avec une échelle ou des répliques modifiées (le fichier d'origine ne les contient pas). */
    get canAdd() { return status === "ready" && !!srtPath && originalTrack === baseTrack && canAddToFile(offsetMs, scale); },
    /** Taille actuelle du cache d'aperçus (tests). */
    get thumbCacheSize() { return cache.size; },
    open,
    get playbackActive() { return playbackActive; },
    attachPlayback,
    setPlaybackTime,
    setTimeMs,
    stepTime,
    loadThumbnail,
    retryThumbnail,
    selectCue,
    setOffset,
    setScale,
    syncOnSelectedCue,
    applyTwoPointSync,
    applyFpsPreset,
    reset,
    restoreCalage,
    setStepListener(fn: (() => void) | null) { onStep = fn; },
    setDisplay,
    editCueText,
    setCueTimes,
    insertCueAtPlayhead,
    splitSelectedAtPlayhead,
    mergeSelectedWithNext,
    deleteSelected,
    replaceAll,
    removeSdh,
    stripTags,
    fixDurations,
    undo,
    redo,
    discardEdits,
    editSnapshot,
    restoreEdits,
    convertToAss,
    updateStyle,
    applyPreset,
    addStyle,
    renameStyle,
    deleteStyle,
    setCueStyle,
    saveToDisk,
    close,
  };
}

export type SyncStore = ReturnType<typeof createSyncStore>;
