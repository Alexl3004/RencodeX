// presetHint.ts — détail court d'un préréglage pour les listes de choix (Select `hint`) : « H.265 · CRF 22 », ou
// « Copie » quand la vidéo n'est pas réencodée. Affichage seulement.

import type { EncodePreset } from "#lib/stores/types";

export function presetHint(p: Pick<EncodePreset, "videoMode" | "videoCodec" | "crf">): string {
  if (p.videoMode === "copy") return "Copie";
  return `${p.videoCodec === "h264" ? "H.264" : "H.265"} · CRF ${p.crf}`;
}
