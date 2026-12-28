// waveformLoader.svelte.ts — charge la forme d'onde d'une piste audio (commande `audio_peaks`) pour la frise du Studio.
// Le backend lit le fichier une fois pour toutes ses pistes et envoie les pics au fil du calcul : la frise se remplit
// de gauche à droite (`progress`). Cache en mémoire par fichier et piste (le backend garde aussi un cache disque).
// Une demande pour une autre piste du même fichier se branche sur le calcul en cours.
// Pendant ce parcours, `focus(ms)` fait calculer à part la partie visible (`audio_peaks_window`) : l'onde apparaît tout
// de suite autour de la tête de lecture, où qu'elle soit.

import { Channel, invoke } from "@tauri-apps/api/core";
import { PEAKS_PER_SEC, addSpan, waveRef, windowToLoad, type PeakSpan } from "./waveform";

const memo = new Map<string, Uint8Array>();
const MEMO_MAX = 8;

/** Délai avant la première fenêtre : une onde en cache arrive avant, rien à calculer. */
const CACHE_GRACE_MS = 60;

type Chunk = { offset: number; peaks: number[] };
/** Calcul en cours : tampon de toute la piste et parties déjà connues. */
type Job = { path: string; rank: number; secs: number; buf: Uint8Array; spans: PeakSpan[]; ready: boolean; busy: boolean; failed: boolean };

export function createWaveformLoader() {
  let peaks = $state<Uint8Array | null>(null);
  let progress = $state<number | null>(null);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let level = $state<number | null>(null);
  let wanted = "";
  let job: Job | null = null;
  let focusSecs = 0;

  /** Range des pics dans le tampon et publie la vue. Le parcours complet a le dernier mot sur une fenêtre. */
  function store(j: Job, offset: number, data: ArrayLike<number>) {
    const end = offset + data.length;
    if (end > j.buf.length) { const b = new Uint8Array(end); b.set(j.buf); j.buf = b; }
    j.buf.set(data, offset);
    j.spans = addSpan(j.spans, { start: offset, end });
    peaks = j.buf.subarray(0);
    level = waveRef(j.buf, j.spans);
  }

  /** Calcule la partie visible si elle manque encore ; une seule fenêtre à la fois, toujours à la dernière position. */
  async function fillWindow() {
    const j = job;
    if (!j || !j.ready || j.busy || j.failed) return;
    const w = windowToLoad(j.spans, focusSecs, j.secs);
    if (!w) return;
    j.busy = true;
    try {
      const out = await invoke<ArrayBuffer>("audio_peaks_window", { path: j.path, audioRank: j.rank, startMs: w.start * 1000, durationMs: w.secs * 1000 });
      if (job !== j) return;
      const got = new Uint8Array(out).subarray(0, w.secs * PEAKS_PER_SEC);
      // Fenêtre plus courte que demandé (fin de l'audio) : le manque est du silence, à ne pas redemander.
      const full = new Uint8Array(w.secs * PEAKS_PER_SEC);
      full.set(got);
      store(j, w.start * PEAKS_PER_SEC, full);
    } catch {
      j.failed = true; // le parcours complet remplira la frise
    } finally {
      j.busy = false;
    }
    if (job === j) void fillWindow();
  }

  /** Instant de l'audio au centre de la frise (ms). */
  function focus(ms: number) {
    focusSecs = ms / 1000;
    if (job) void fillWindow();
  }

  /** `audioCount` : pistes audio du fichier (calculées ensemble) ; `durationSecs` : pour la progression. */
  async function load(path: string, audioRank: number | null, audioCount = 1, durationSecs = 0) {
    const key = audioRank === null ? "" : `${path}|${audioRank}`;
    if (key === wanted) return;
    wanted = key;
    job = null;
    level = null;
    error = null;
    progress = null;
    if (!key || audioRank === null) { peaks = null; loading = false; return; }
    const hit = memo.get(key);
    if (hit) { peaks = hit; loading = false; return; }
    peaks = null;
    loading = true;
    const total = Math.max(1, Math.ceil(durationSecs * PEAKS_PER_SEC));
    const j: Job = { path, rank: audioRank, secs: durationSecs, buf: new Uint8Array(total), spans: [], ready: false, busy: false, failed: false };
    job = j;
    setTimeout(() => { j.ready = true; if (job === j) void fillWindow(); }, CACHE_GRACE_MS);
    const onProgress = new Channel<Chunk>();
    onProgress.onmessage = (c) => {
      if (wanted !== key) return;
      store(j, c.offset, c.peaks);
      progress = Math.min(0.99, (c.offset + c.peaks.length) / total);
    };
    try {
      const out = await invoke<ArrayBuffer>("audio_peaks", { path, audioRank, audioCount, onProgress });
      const arr = new Uint8Array(out);
      memo.set(key, arr);
      if (memo.size > MEMO_MAX) memo.delete(memo.keys().next().value as string);
      if (wanted === key) { peaks = arr; level = null; progress = null; }
    } catch (e) {
      if (wanted === key && !String(e).includes("annulé")) error = String(e);
    } finally {
      if (wanted === key) { loading = false; job = null; }
    }
  }

  function dispose() {
    wanted = "";
    job = null;
    void invoke("cancel_audio_peaks").catch(() => {});
  }

  return {
    get peaks() { return peaks; },
    /** 0..1 pendant le calcul (pics partiels), `null` sinon. */
    get progress() { return progress; },
    get loading() { return loading; },
    get error() { return error; },
    /** Niveau de référence des parties connues pendant le calcul, `null` une fois la piste entière connue. */
    get level() { return level; },
    focus,
    load,
    dispose,
  };
}
