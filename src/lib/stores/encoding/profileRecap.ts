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

/** Libellés des lignes (source unique : récap réel ET fantôme sans cible). */
export const RECAP_LABELS = {
  video: "Vidéo", speed: "Vitesse", aq: "AQ", multipass: "Multipass", dv: "Dolby Vision",
  audio: "Audio", container: "Conteneur", trackTitles: "Titres pistes",
} as const;

/** Libellés du récap complet (mode encodage vidéo), dans l'ordre d'affichage : repris par le fantôme. */
export const RECAP_GHOST_LABELS: readonly string[] = [
  RECAP_LABELS.video, RECAP_LABELS.speed, RECAP_LABELS.aq, RECAP_LABELS.multipass, RECAP_LABELS.dv,
  RECAP_LABELS.audio, RECAP_LABELS.container, RECAP_LABELS.trackTitles,
];

/** Lignes « libellé : valeur » du profil. Les réglages vidéo n'apparaissent pas en mode copie. */
export function profileRecap(s: EncodeSettings): RecapItem[] {
  const out: RecapItem[] = [];
  if (s.videoMode === "copy") {
    out.push({ label: RECAP_LABELS.video, value: "Copie (remux)" });
  } else {
    const h264 = s.videoCodec === "h264";
    out.push({ label: RECAP_LABELS.video, value: `${h264 ? "H.264" : "HEVC"} NVENC · CQ ${s.crf} (${crfBand(s.crf, s.videoCodec)})` });
    out.push({ label: RECAP_LABELS.speed, value: `${s.preset.toUpperCase()} · ${SPEED_LABELS[s.preset] ?? s.preset}` });
    const aq = [s.spatialAq && "spatiale", s.temporalAq && "temporelle"].filter(Boolean).join(" + ");
    out.push({ label: RECAP_LABELS.aq, value: aq ? `${aq} · force ${s.aqStrength}` : "Désactivée" });
    out.push({ label: RECAP_LABELS.multipass, value: MULTIPASS_LABELS[s.multipass] ?? s.multipass });
    // H.264 : sortie SDR 8 bits, la préservation Dolby Vision est sans objet.
    out.push({ label: RECAP_LABELS.dv, value: h264 ? "Non applicable (H.264)" : s.preserveDv ? "Préservé" : "Non préservé" });
  }
  out.push({ label: RECAP_LABELS.audio, value: audioSummary(s.audioCodecRules, s.audioBitrate).replace(/^Audio /, "") });
  out.push({ label: RECAP_LABELS.container, value: s.container.toUpperCase() });
  out.push({ label: RECAP_LABELS.trackTitles, value: trackTitleModeLabel(s.trackTitleMode).replace(/^Titres pistes /, "") });
  return out;
}

/** Ligne « Encodage » du Résumé (maquette L2-01) : « H.265 NVENC · CQ 22 · P6 (lent) » puis
 *  « 10 bits · AQ spatiale 8 · 2 passes » ; copie : « Copie vidéo (remux) » seule. */
export function encodeSummary(s: EncodeSettings): { line: string; sub: string } {
  if (s.videoMode === "copy") return { line: "Copie vidéo (remux)", sub: "" };
  const h264 = s.videoCodec === "h264";
  const speed = SPEED_LABELS[s.preset];
  const aq = [s.spatialAq && "spatiale", s.temporalAq && "temporelle"].filter(Boolean).join(" + ");
  return {
    line: `${h264 ? "H.264" : "H.265"} NVENC · CQ ${s.crf} · ${s.preset.toUpperCase()}${speed ? ` (${speed.toLowerCase()})` : ""}`,
    sub: [
      h264 ? "8 bits" : "10 bits",
      aq ? `AQ ${aq} ${s.aqStrength}` : "",
      s.multipass === "disabled" ? "1 passe" : `2 passes${s.multipass === "qres" ? " (¼ résolution)" : ""}`,
    ].filter(Boolean).join(" · "),
  };
}

/** Version d'une seule ligne : « CQ 23 · P5 · AQ spatiale · ¼ résolution · DV · AAC 192k · MKV ». */
export function profileRecapLine(s: EncodeSettings): string {
  const parts: string[] = [];
  if (s.videoMode === "copy") {
    parts.push("Copie vidéo");
  } else {
    if (s.videoCodec === "h264") parts.push("H.264");
    parts.push(`CQ ${s.crf}`, s.preset.toUpperCase());
    const aq = [s.spatialAq && "spatiale", s.temporalAq && "temporelle"].filter(Boolean).join("+");
    if (aq) parts.push(`AQ ${aq}`);
    if (s.multipass !== "disabled") parts.push(MULTIPASS_LABELS[s.multipass] ?? s.multipass);
    if (s.preserveDv && s.videoCodec !== "h264") parts.push("DV");
  }
  parts.push(audioSummary(s.audioCodecRules, s.audioBitrate).replace(/^Audio /, ""), s.container.toUpperCase());
  return parts.join(" · ");
}
