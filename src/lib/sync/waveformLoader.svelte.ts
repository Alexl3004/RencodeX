// waveformLoader.svelte.ts — charge la forme d'onde d'une piste audio (commande `audio_peaks`) pour la frise du Studio.
// Le backend lit le fichier une fois pour toutes ses pistes et envoie les pics au fil du calcul : la frise se remplit
// de gauche à droite (`progress`). Cache en mémoire par fichier et piste (le backend garde aussi un cache disque).
// Une demande pour une autre piste du même fichier se branche sur le calcul en cours.

import { Channel, invoke } from "@tauri-apps/api/core";
import { PEAKS_PER_SEC } from "./waveform";

const memo = new Map<string, Uint8Array>();
const MEMO_MAX = 8;

type Chunk = { offset: number; peaks: number[] };

export function createWaveformLoader() {
  let peaks = $state<Uint8Array | null>(null);
  let progress = $state<number | null>(null);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let wanted = "";

  /** `audioCount` : pistes audio du fichier (calculées ensemble) ; `durationSecs` : pour la progression. */
  async function load(path: string, audioRank: number | null, audioCount = 1, durationSecs = 0) {
    const key = audioRank === null ? "" : `${path}|${audioRank}`;
    if (key === wanted) return;
    wanted = key;
    error = null;
    progress = null;
    if (!key || audioRank === null) { peaks = null; loading = false; return; }
    const hit = memo.get(key);
    if (hit) { peaks = hit; loading = false; return; }
    peaks = null;
    loading = true;
    const total = Math.max(1, Math.ceil(durationSecs * PEAKS_PER_SEC));
    let buf = new Uint8Array(total);
    let filled = 0;
    const onProgress = new Channel<Chunk>();
    onProgress.onmessage = (c) => {
      if (wanted !== key) return;
      const end = c.offset + c.peaks.length;
      if (end > buf.length) { const b = new Uint8Array(end); b.set(buf); buf = b; }
      buf.set(c.peaks, c.offset);
      filled = Math.max(filled, end);
      peaks = buf.subarray(0, filled);
      progress = Math.min(0.99, filled / total);
    };
    try {
      const out = await invoke<ArrayBuffer>("audio_peaks", { path, audioRank, audioCount, onProgress });
      const arr = new Uint8Array(out);
      memo.set(key, arr);
      if (memo.size > MEMO_MAX) memo.delete(memo.keys().next().value as string);
      if (wanted === key) { peaks = arr; progress = null; }
    } catch (e) {
      if (wanted === key && !String(e).includes("annulé")) error = String(e);
    } finally {
      if (wanted === key) loading = false;
    }
  }

  function dispose() {
    wanted = "";
    void invoke("cancel_audio_peaks").catch(() => {});
  }

  return {
    get peaks() { return peaks; },
    /** 0..1 pendant le calcul (pics partiels), `null` sinon. */
    get progress() { return progress; },
    get loading() { return loading; },
    get error() { return error; },
    load,
    dispose,
  };
}
