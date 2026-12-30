// sampleEncode.svelte.ts — état de l'essai d'encodage (un essai à la fois, pour un fichier).
// Le job est celui du vrai encodage (`encoder.previewJobs`, mêmes réglages) ; Rust encode les passages choisis
// (`mode` : 30 s au milieu par défaut, 3 répartis ou choisis) dans un dossier temporaire (`sample_encode`) et émet
// `sample-encode-progress`. Rien n'est modifié dans la file. Le mode est retenu pour la session.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { encoder } from "#lib/stores/encoder.svelte";
import { revealPath } from "#lib/revealPath";
import { essaiPlayerKey, mediaPlayer } from "#lib/stores/app/mediaPlayer.svelte";
import { syncView } from "#lib/stores/app/syncView.svelte";
import { jobSettings } from "#lib/fileTable/outputEstimate";
import { measuredSizes } from "./measuredSizes.svelte";
import { modeStarts, type SampleEncodeResult, type SampleMode } from "./sampleEncode";

const MB = 1_048_576;

export type SampleState =
  | { path: string; status: "running"; pct: number }
  | { path: string; status: "done"; result: SampleEncodeResult }
  | { path: string; status: "error"; message: string };

function createSampleEncode() {
  let state = $state<SampleState | null>(null);
  let mode = $state<SampleMode>({ kind: "middle" });

  /** État du test pour ce fichier (`null` si aucun test le concerne). */
  function forPath(path: string): SampleState | null {
    return state && state.path === path ? state : null;
  }

  async function start(path: string): Promise<void> {
    if (state?.status === "running" || encoder.encoding) return;
    const job = encoder.previewJobs([path])[0];
    if (!job) {
      state = { path, status: "error", message: "Le fichier n'est pas prêt à être encodé." };
      return;
    }
    state = { path, status: "running", pct: 0 };
    const unlisten = await listen<{ jobId: string; pct: number }>("sample-encode-progress", (e) => {
      if (state?.status === "running" && state.path === path && e.payload.jobId === job.job_id) {
        state = { path, status: "running", pct: e.payload.pct };
      }
    });
    try {
      const starts = modeStarts(mode, job.duration_secs);
      const result = await invoke<SampleEncodeResult>("sample_encode", { job, starts });
      state = { path, status: "done", result };
      measuredSizes.record(path, result.sourceBytes / MB, jobSettings(job), result.estimatedBytes / MB, "sample");
    } catch (e) {
      const message = String(e);
      // Annulé par l'utilisateur : on revient simplement à l'état initial.
      state = message === "Essai annulé." ? null : { path, status: "error", message };
    } finally {
      unlisten();
    }
  }

  function cancel(): void {
    if (state?.status === "running") void invoke("cancel_sample_encode");
  }

  /** Lit l'extrait dans le lecteur agrandi (colonne centrale, comme le Studio), depuis son début ; l'aperçu de
   *  l'inspecteur n'est pas remplacé. */
  function playInApp(): void {
    if (state?.status !== "done") return;
    const key = essaiPlayerKey(state.path);
    mediaPlayer.setChoice(key, { source: "sample" });
    mediaPlayer.hand({ path: key, ms: 0, playing: true });
    syncView.open({ kind: "player", path: state.path, sample: true });
  }

  /** Ouvre l'extrait dans le lecteur par défaut de Windows. */
  async function open(): Promise<void> {
    if (state?.status !== "done") return;
    try {
      await invoke("open_sample_encode", { path: state.result.path });
    } catch (e) {
      encoder.log(String(e), "warn");
    }
  }

  function reveal(): void {
    if (state?.status === "done") void revealPath(state.result.path);
  }

  /** Ferme la carte (résultat ou erreur) ; l'extrait est supprimé au prochain test ou à la fermeture. */
  function dismiss(): void {
    if (state && state.status !== "running") state = null;
  }

  return {
    get state() { return state; },
    get running() { return state?.status === "running"; },
    /** Passages de l'essai (retenus pour la session). */
    get mode() { return mode; },
    setMode(m: SampleMode) { mode = m; },
    forPath, start, cancel, playInApp, open, reveal, dismiss,
  };
}

export const sampleEncode = createSampleEncode();
