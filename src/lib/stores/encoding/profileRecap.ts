// profileRecap.ts
// Récapitulatif lisible du profil d'encodage effectif d'un fichier (préréglage propre au fichier,
// sinon réglages globaux), pour le panneau de pistes. Pur → testable seul.

import type { EncodeSettings } from "./filePreset";
import { audioSummary, crfBand, MULTIPASS_LABELS, SPEED_LABELS } from "./presetCompare";
import { trackTitleModeLabel } from "./outputMetadata";

export interface RecapItem {
  label: string;
  value: string;
}

/** Lignes « libellé : valeur » du profil. Les réglages vidéo n'apparaissent pas en mode copie. */
export function profileRecap(s: EncodeSettings): RecapItem[] {
  const out: RecapItem[] = [];
  if (s.videoMode === "copy") {
    out.push({ label: "Vidéo", value: "Copie (remux)" });
  } else {
    const h264 = s.videoCodec === "h264";
    out.push({ label: "Vidéo", value: `${h264 ? "H.264" : "HEVC"} NVENC · CRF ${s.crf} (${crfBand(s.crf, s.videoCodec)})` });
    out.push({ label: "Vitesse", value: `${s.preset.toUpperCase()} · ${SPEED_LABELS[s.preset] ?? s.preset}` });
    const aq = [s.spatialAq && "spatiale", s.temporalAq && "temporelle"].filter(Boolean).join(" + ");
    out.push({ label: "AQ", value: aq ? `${aq} · force ${s.aqStrength}` : "Désactivée" });
    out.push({ label: "Multipass", value: MULTIPASS_LABELS[s.multipass] ?? s.multipass });
    // H.264 : sortie SDR 8 bits, la préservation Dolby Vision est sans objet.
    out.push({ label: "Dolby Vision", value: h264 ? "Non applicable (H.264)" : s.preserveDv ? "Préservé" : "Non préservé" });
  }
  out.push({ label: "Audio", value: audioSummary(s.audioCodecRules, s.audioBitrate).replace(/^Audio /, "") });
  out.push({ label: "Conteneur", value: s.container.toUpperCase() });
  out.push({ label: "Titres pistes", value: trackTitleModeLabel(s.trackTitleMode).replace(/^Titres pistes /, "") });
  return out;
}

/** Version d'une seule ligne : « CRF 23 · P5 · AQ spatiale · ¼ résolution · DV · AAC 192k · MKV ». */
export function profileRecapLine(s: EncodeSettings): string {
  const parts: string[] = [];
  if (s.videoMode === "copy") {
    parts.push("Copie vidéo");
  } else {
    if (s.videoCodec === "h264") parts.push("H.264");
    parts.push(`CRF ${s.crf}`, s.preset.toUpperCase());
    const aq = [s.spatialAq && "spatiale", s.temporalAq && "temporelle"].filter(Boolean).join("+");
    if (aq) parts.push(`AQ ${aq}`);
    if (s.multipass !== "disabled") parts.push(MULTIPASS_LABELS[s.multipass] ?? s.multipass);
    if (s.preserveDv && s.videoCodec !== "h264") parts.push("DV");
  }
  parts.push(audioSummary(s.audioCodecRules, s.audioBitrate).replace(/^Audio /, ""), s.container.toUpperCase());
  return parts.join(" · ");
}
