// summaryText.ts — phrases courtes du Résumé (« fiche média »), logique pure : ce que la sortie contiendra, en français
// courant. « Français 5.1, Japonais 2.0 », « Français ×2 (Anglais retiré) », « H.265 · 1080p · 10 bits ».

import type { TrackView } from "./tracksModel";
import { langLabelWithRegion } from "./pisteCardModel";

type View = Pick<TrackView, "kind" | "lang" | "langLabel" | "region" | "included" | "isCommentary" | "isAudioDescription"> & { output: { text: string } };

export interface KeptText {
  /** Pistes gardées ; « Aucune » / « Aucun » si tout est retiré ou absent. */
  kept: string;
  /** « Anglais retiré », « Anglais, Italien retirés » ; "" si rien ne l'est. */
  removed: string;
}

/** Regroupe les libellés identiques, dans l'ordre de sortie : « Français ×2, Anglais ». */
function grouped(labels: readonly string[]): string {
  const n = new Map<string, number>();
  for (const l of labels) n.set(l, (n.get(l) ?? 0) + 1);
  return [...n].map(([l, c]) => (c > 1 ? `${l} ×${c}` : l)).join(", ");
}

const nameOf = (v: View) =>
  !v.lang.trim() || v.lang.trim().toLowerCase() === "und" ? "Langue inconnue" : langLabelWithRegion(v.langLabel, v.region);

/** Canaux de la sortie, tels qu'écrits dans le libellé de codec (« AAC · 5.1 » → « 5.1 »). */
const channelsOf = (v: View) => /\b\d\.\d\b/.exec(v.output.text)?.[0] ?? "";

/** Pistes gardées et retirées d'un type. `external` : langues des sous-titres ajoutés depuis un fichier. */
export function keptText(views: readonly View[], kind: "audio" | "subtitle", external: readonly string[] = []): KeptText {
  const of = views.filter((v) => v.kind === kind);
  const labels = of.filter((v) => v.included).map((v) => {
    const role = v.isCommentary ? "(commentaires)" : v.isAudioDescription ? "(audiodescription)" : "";
    return [nameOf(v), kind === "audio" ? channelsOf(v) : "", role].filter(Boolean).join(" ");
  });
  const removed = [...new Set(of.filter((v) => !v.included).map(nameOf))];
  const added = external.length ? `${grouped(external)} (fichier ajouté)` : "";
  return {
    kept: [grouped(labels), added].filter(Boolean).join(", ") || (kind === "audio" ? "Aucune" : "Aucun"),
    removed: removed.length ? `${removed.join(", ")} retiré${removed.length > 1 ? "s" : ""}` : "",
  };
}

/** Nom courant d'un codec vidéo, le même pour la source et la sortie : « HEVC » → « H.265 », « AVC » / « H264 » → « H.264 ». */
export const videoCodecName = (codec: string): string =>
  /^(hevc|h\.?265)$/i.test(codec.trim()) ? "H.265" : /^(avc|h\.?264)$/i.test(codec.trim()) ? "H.264" : codec;

/** Vidéo de la sortie. Copie : le codec de la source, « sans réencodage ». NVENC H.265 sort toujours en 10 bits. */
export function videoText(target: "H.265" | "H.264" | null, sourceCodec: string, resolution: string): { text: string; note: string } {
  const res = resolution && resolution !== "—" ? resolution : "";
  return target
    ? { text: [target, res, target === "H.265" ? "10 bits" : "8 bits"].filter(Boolean).join(" · "), note: "" }
    : { text: [videoCodecName(sourceCodec), res].filter(Boolean).join(" · "), note: "sans réencodage" };
}

/** Vidéo d'une sélection : « H.265 ×5, copie ×1 ». */
export const videoCounts = (targets: readonly ("H.265" | "H.264" | null)[]): string =>
  [...targets.reduce((m, t) => m.set(t ?? "copie", (m.get(t ?? "copie") ?? 0) + 1), new Map<string, number>())]
    .sort((a, b) => b[1] - a[1]).map(([l, c]) => `${l} ×${c}`).join(", ");

export interface SizeTotal {
  sourceMb: number;
  /** Total de sortie ; `null` s'il manque une estimation. */
  outMb: number | null;
  /** Tous les fichiers sont terminés : tailles réelles. */
  real: boolean;
}

/** Totaux d'une sélection : tailles réelles des fichiers terminés, estimations des autres. */
export function sizeTotal(items: readonly { sourceMb: number; outMb: number | null; done: boolean }[]): SizeTotal {
  return {
    sourceMb: items.reduce((n, x) => n + (x.sourceMb > 0 ? x.sourceMb : 0), 0),
    outMb: items.length > 0 && items.every((x) => x.outMb !== null) ? items.reduce((n, x) => n + (x.outMb ?? 0), 0) : null,
    real: items.length > 0 && items.every((x) => x.done),
  };
}

/** Temps restant arrondi : « 1 h 05 min », « 40 min », « 25 s ». */
export function roughClock(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}
