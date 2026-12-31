// useBatchEstimate.svelte.ts — estimation « durée / taille de sortie » du lot avant lancement.
// Ex-logique de FilesSummary, extraite pour que la bande du bas (ProgressStrip) l'affiche dans sa
// zone « Avancement » au repos. À appeler à l'initialisation d'un composant (contient un $effect).
//
// Anti-rebond de 300 ms, ignorée pendant un encodage, jamais bloquante : une erreur d'estimation
// donne simplement `view === null`.
import { encoder } from "#lib/stores/encoder.svelte";
import {
  estimateBatch,
  describeBatchEstimate,
  type BatchEstimate,
  type EstimateJobInput,
} from "#lib/stores/encoding/diskSpace";
import { isCompactSource } from "#lib/stores/files/copyHint";
import { effectiveSettings } from "./fileEstimates.svelte";
import { measuredSizes } from "./measuredSizes.svelte";
import type { AppFile } from "#lib/stores/types";

export function useBatchEstimate(getFiles: () => AppFile[]) {
  const jobs = $derived<EstimateJobInput[]>(
    getFiles()
      .filter((f) => f.status === "ready")
      .map((f) => {
        // Réglages effectifs de chaque fichier (préréglage propre ou global)
        const s = effectiveSettings(f);
        return {
          size_mb: f.size_mb,
          video_mode: s.videoMode,
          crf: s.crf,
          preset: s.preset ?? "p5",
          video_codec: s.videoCodec,
          duration_secs: f.duration_secs,
          source_compact: isCompactSource(f),
          measured_mb: measuredSizes.find(f.path, f.size_mb, s)?.outMb ?? null,
        };
      }),
  );

  let estimate = $state<BatchEstimate | null>(null);
  let seq = 0;

  $effect(() => {
    const j = jobs;
    const busy = encoder.encoding;
    const mine = ++seq;
    if (busy || j.length === 0) {
      estimate = null;
      return;
    }
    const timer = setTimeout(async () => {
      const result = await estimateBatch(j);
      if (mine === seq) estimate = result;
    }, 300);
    return () => clearTimeout(timer);
  });

  const view = $derived(estimate ? describeBatchEstimate(estimate) : null);

  return {
    /** `null` tant qu'il n'y a rien à estimer ; sinon libellés + infobulles (voir describeBatchEstimate). */
    get view() { return view; },
    /** Estimation brute (octets source / attendus), pour le gain affiché (« −55 % ») ; lecture seule. */
    get raw() { return estimate; },
  };
}
