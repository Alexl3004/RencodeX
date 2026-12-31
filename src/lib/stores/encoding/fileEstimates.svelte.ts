// fileEstimates.svelte.ts — ratios de taille par jeu de réglages, pour l'estimation de sortie PAR FICHIER (liste et
// grille de la file). La logique pure (regroupement, calcul, libellés) est dans #lib/fileTable/outputEstimate.
//
// Un appel `estimate_batch` par jeu de réglages distinct des fichiers prêts, avec le même anti-rebond (300 ms) que le
// total de la barre du bas ; rien pendant un encodage (l'estimation sert avant le lancement), sauf tant que la revue du lot
// est ouverte : les préréglages s'y changent encore. Jamais bloquant : une erreur laisse simplement le groupe sans
// estimation. `start()` est appelé une fois par la file (FileTable).

import { encoder } from "#lib/stores/encoder.svelte";
import { startRecapUi } from "./startRecapUi.svelte";
import { estimateBatch, type RatioEstimate } from "./diskSpace";
import { distinctEstimateJobs, estimateKey, fileEstimate, type EstimateTarget, type FileEstimate } from "#lib/fileTable/outputEstimate";
import { isCompactSource } from "#lib/stores/files/copyHint";
import { measuredSizes } from "./measuredSizes.svelte";
import type { EncodeSettings } from "#lib/stores/encoding/filePreset";
import type { AppFile } from "#lib/stores/types";

/** Réglages réellement appliqués au fichier, CQ propre d'un réencodage compris (comme `buildJob`). */
export function effectiveSettings(f: AppFile): EncodeSettings {
  const s = encoder.fileSettings(f);
  return f.crf_override === undefined ? s : { ...s, crf: f.crf_override };
}
const targetOf = (f: AppFile): EstimateTarget => ({ settings: effectiveSettings(f), compact: isCompactSource(f) });

function createFileEstimates() {
  /** Ratio par clé de réglages (`estimateKey`) ; absent = pas encore calculé ou pas d'estimation possible. */
  let ratios = $state<Record<string, RatioEstimate | null>>({});

  function start(): () => void {
    return $effect.root(() => {
      const jobs = $derived(
        distinctEstimateJobs(
          encoder.files.filter((f) => f.status === "ready").map(targetOf),
        ),
      );
      let seq = 0;
      $effect(() => {
        const wanted = jobs;
        const busy = encoder.encoding && !startRecapUi.current;
        const mine = ++seq;
        if (busy || wanted.size === 0) return;
        const timer = setTimeout(async () => {
          const entries = await Promise.all(
            [...wanted].map(async ([key, job]) => [key, (await estimateBatch([job]))?.ratio ?? null] as const),
          );
          if (mine === seq) ratios = Object.fromEntries(entries);
        }, 300);
        return () => clearTimeout(timer);
      });
    });
  }

  /** Estimation de sortie d'un fichier PRÊT (`null` sinon, ou tant que son groupe n'est pas estimé). */
  function forFile(file: AppFile): FileEstimate | null {
    if (file.status !== "ready") return null;
    const t = targetOf(file);
    return fileEstimate(file.size_mb, t.settings, ratios[estimateKey(t)], measuredSizes.find(file.path, file.size_mb, t.settings));
  }

  return { start, forFile };
}

export const fileEstimates = createFileEstimates();
