// outputTrackViews.ts — pistes de la SORTIE d'un fichier (après sélection des langues, éditions, règles de codec des
// sous-titres) : même contexte que l'onglet Pistes. Partagé par le Résumé de l'inspecteur et l'aperçu rapide.

import { encoder } from "#lib/stores/encoder.svelte";
import { langName } from "#lib/stores/naming";
import type { AppFile } from "#lib/stores/types";
import { buildTrackContext, derivePistesViews } from "./pistesContext";

export function outputTrackViews(f: AppFile) {
  return derivePistesViews(buildTrackContext(f, {
    edits: encoder.trackEdits[f.path],
    audioLangOv: encoder.audioOverrides[f.path],
    subLangOv: encoder.subOverrides[f.path],
    regionOv: encoder.regionOverrides[f.path],
    audioSel: encoder.audioSelFor(f),
    subSel: encoder.subSelFor(f),
    settings: encoder.settingsFor(f.preset_id),
    subtitleCodecRules: encoder.subtitleCodecRules,
    langLabel: langName,
  })).after;
}
