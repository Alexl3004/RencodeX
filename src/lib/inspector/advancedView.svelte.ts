// advancedView.svelte.ts — rubriques de l'onglet « Avancé » pour les fichiers ciblés : libellé et résumé, à partir des stores.
// Partagé par l'inspecteur et la fiche détaillée. `configDraft` : changements de langues pas encore appliqués (multi-sélection) ;
// ils survivent à la fermeture de la rubrique, et ne valent que pour la sélection qui les a créés (`sig`).

import { sampleEncode } from "#lib/stores/encoding/sampleEncode.svelte";
import { modeLabel, sampleSummary } from "#lib/stores/encoding/sampleEncode";
import { filePresetCell } from "#lib/stores/encoding/filePreset";
import { presetLabel } from "#lib/stores/encoding/progressView";
import { resultSummaryKind } from "#lib/stores/encoding/resultSummary";
import { encoder } from "#lib/stores/encoder.svelte";
import type { AppFile } from "#lib/stores/types";
import { rubricLabel, rubricSummary, visibleRubrics, type RubricId, type RubricInput } from "./advancedRubrics";
import { hasPending, targetsSignature, type PendingConfig } from "./configModel";

export const configDraft = $state<{ sig: string; value: PendingConfig }>({ sig: "", value: {} });

export interface RubricRow { id: RubricId; label: string; summary: string }

/** Nom du préréglage qui s'applique à un fichier (le sien, sinon le préréglage par défaut). */
export function presetName(file: AppFile): string {
  const global = presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Personnalisé";
  return filePresetCell(encoder.filePresetState(file), global, null).text;
}

function sampleOf(file: AppFile): RubricInput["sample"] {
  const st = sampleEncode.forPath(file.path);
  if (st?.status === "running") return { pct: st.pct };
  if (st?.status !== "done") return null;
  const s = sampleSummary(st.result);
  return { full: s.full, gain: s.gain };
}

export function rubricRows(files: readonly AppFile[]): RubricRow[] {
  const one = files.length === 1 ? files[0] : null;
  const s = one ? encoder.fileSettings(one) : null;
  const input: RubricInput = {
    files,
    presets: [...new Set(files.map(presetName))],
    encode: s ? (s.videoMode === "copy" ? "copie de la vidéo" : `${s.videoCodec === "h264" ? "H.264" : "H.265"}, CQ ${s.crf}`) : "",
    draft: files.length > 1 && configDraft.sig === targetsSignature(files.map((f) => f.path)) && hasPending(configDraft.value),
    sample: one ? sampleOf(one) : null,
    sampleSpan: modeLabel(sampleEncode.mode),
  };
  const report = !!one && !!resultSummaryKind(one);
  return visibleRubrics(files).map((id) => ({ id, label: rubricLabel(id, files.length, report), summary: rubricSummary(id, input) }));
}
