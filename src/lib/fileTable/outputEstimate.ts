// outputEstimate.ts — taille de sortie ESTIMÉE par fichier, avant encodage (liste et grille de la file). Logique pure.
//
// La commande `estimate_batch` calcule un ratio de taille (sortie / source) pour UN jeu de réglages : celui du premier
// job en mode encodage. Pour estimer chaque fichier, on regroupe donc les fichiers par réglages effectifs (codec, CQ,
// preset NVENC, mode vidéo) et on demande un ratio par groupe : mêmes règles que le total de la barre du bas
// (fichiers aux mêmes réglages → sessions du codec → valeur indicative d'après le codec et le CQ).
// Mode copie : la vidéo est copiée telle quelle, la sortie garde à peu près la taille de la source.

import type { EstimateJobInput, RatioEstimate } from "#lib/stores/encoding/diskSpace";
import type { EncodeJob, VideoCodec } from "#lib/stores/types";
import type { MeasuredSize, MeasureSource } from "./measuredSize";
import { formatSize } from "#lib/utils";

/** Réglages qui déterminent le ratio de taille (lus via `encoder.settingsFor`). */
export interface EstimateSettings {
  videoMode: string;
  crf: number;
  preset?: string | null;
  videoCodec: VideoCodec;
}

/** Les mêmes réglages, lus dans un job du lot. */
export const jobSettings = (j: Pick<EncodeJob, "video_mode" | "crf" | "preset" | "video_codec">): EstimateSettings =>
  ({ videoMode: j.video_mode, crf: j.crf, preset: j.preset, videoCodec: j.video_codec });

/** Réglages et source d'un fichier : tout ce qui distingue deux estimations. */
export interface EstimateTarget {
  settings: EstimateSettings;
  /** Source HEVC / AV1 à faible débit (`isCompactSource`). */
  compact: boolean;
}

/** Clé de regroupement : réglages et genre de source ; les fichiers en copie partagent tous la même (CQ, preset et codec sans effet). */
export function estimateKey({ settings: s, compact }: EstimateTarget): string {
  if (s.videoMode === "copy") return "copy";
  return `encode|${s.videoCodec}|${s.crf}|${s.preset ?? "p5"}${compact ? "|compact" : ""}`;
}

/** Job représentatif d'un groupe : le ratio dépend des réglages et du genre de source, pas de la taille ni de la durée. */
export function estimateJobFor({ settings: s, compact }: EstimateTarget): EstimateJobInput {
  return {
    size_mb: 0,
    video_mode: s.videoMode,
    crf: s.crf,
    preset: s.preset ?? "p5",
    video_codec: s.videoCodec,
    duration_secs: 0,
    source_compact: compact,
  };
}

/** Un job par jeu de réglages distinct (hors copie, qui n'a pas besoin d'estimation). */
export function distinctEstimateJobs(targets: readonly EstimateTarget[]): Map<string, EstimateJobInput> {
  const out = new Map<string, EstimateJobInput>();
  for (const t of targets) {
    const key = estimateKey(t);
    if (key !== "copy" && !out.has(key)) out.set(key, estimateJobFor(t));
  }
  return out;
}

export type FileEstimate =
  | { kind: "copy"; sourceMb: number }
  /** Source déjà compacte, rien de comparable dans l'historique : pas de chiffre. */
  | { kind: "lowGain"; sourceMb: number }
  | {
      kind: "encode"; sourceMb: number; expectedMb: number; gainPct: number; basis: string;
      /** Taille mesurée sur CE fichier (encodage déjà fait ou essai) ; absent = moyenne. */
      measured?: MeasureSource;
      /** Un seul fichier comparable, ou aucun : ordre de grandeur. */
      rough: boolean;
    };

const MEASURE_BASIS: Record<MeasureSource, string> = {
  encode: "taille obtenue au dernier encodage de ce fichier avec ces réglages",
  near: "ordre de grandeur, d'après ce fichier déjà mesuré à un autre niveau de qualité",
  sample: "essai fait sur un extrait de ce fichier avec ces réglages",
};

/** Une ligne sous la taille prévue : d'où vient le chiffre quand ce n'est pas une vraie moyenne. */
export function estimateNote(e: FileEstimate | null | undefined): string {
  if (e?.kind !== "encode") return "";
  if (e.measured === "near") return "Ordre de grandeur, d'après ce fichier à une autre qualité.";
  if (e.measured) return e.measured === "encode" ? "Mesurée au dernier encodage de ce fichier." : "Mesurée par l'essai, sur un extrait.";
  return e.rough ? "Ordre de grandeur : trop peu de vidéos comparables déjà encodées." : "";
}

/** Ce que l'historique a permis d'estimer, en une phrase (infobulles). */
export function estimateBasis(r: RatioEstimate): string {
  if (r.from_defaults) return "valeur indicative d'après le codec et le CQ (aucun encodage comparable dans l'historique)";
  const n = r.files_used;
  if (n === 1) return `ordre de grandeur, d'après un seul fichier encodé avec ${r.exact_settings ? "les mêmes réglages" : "ce codec (réglages différents)"}`;
  const files = `${n} fichier${n > 1 ? "s" : ""}`;
  return r.exact_settings
    ? `moyenne de ${files} encodé${n > 1 ? "s" : ""} avec les mêmes réglages`
    : `moyenne de ${files} encodé${n > 1 ? "s" : ""} avec ce codec (réglages différents)`;
}

/**
 * Estimation d'un fichier prêt : `null` si la taille source est inconnue ou si le ratio du groupe n'est pas (encore)
 * connu. Le gain est négatif quand la sortie est plus petite (« −52 % »).
 */
export function fileEstimate(sourceMb: number, s: EstimateSettings, ratio: RatioEstimate | null | undefined, measure?: MeasuredSize | null): FileEstimate | null {
  if (!(sourceMb > 0)) return null;
  if (s.videoMode === "copy") return { kind: "copy", sourceMb };
  if (measure) {
    return { kind: "encode", sourceMb, expectedMb: measure.outMb, gainPct: (measure.outMb / sourceMb - 1) * 100, basis: MEASURE_BASIS[measure.from], measured: measure.from, rough: measure.from === "near" };
  }
  if (!ratio || !(ratio.expected > 0)) return null;
  if (ratio.low_gain) return { kind: "lowGain", sourceMb };
  const expectedMb = sourceMb * ratio.expected;
  return { kind: "encode", sourceMb, expectedMb, gainPct: (ratio.expected - 1) * 100, basis: estimateBasis(ratio), rough: ratio.from_defaults === true || ratio.files_used <= 1 };
}

/** « −52 % » / « +4 % » (arrondi à l'unité : c'est une estimation). */
export function formatGain(gainPct: number): string {
  const v = Math.round(gainPct);
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)} %`;
}

/** Ce qui remplace un pourcentage quand la source est déjà compacte. */
export const LOW_GAIN_LABEL = "gain faible probable";

/** Libellé court de la sortie estimée : « ≈ 812,4 Mo », « copie » ou « gain faible probable ». */
export function estimateSizeLabel(e: FileEstimate): string {
  if (e.kind === "lowGain") return LOW_GAIN_LABEL;
  return e.kind === "copy" ? "copie" : `≈ ${formatSize(e.expectedMb)}`;
}

/** Infobulle complète : source → sortie, gain, et sur quoi repose le chiffre. */
export function estimateTitle(e: FileEstimate): string {
  if (e.kind === "copy") {
    return `Source : ${formatSize(e.sourceMb)}\nVidéo copiée telle quelle (remux) : la sortie garde à peu près la taille de la source.`;
  }
  if (e.kind === "lowGain") {
    return `Source : ${formatSize(e.sourceMb)}\nVidéo déjà compacte : la réencoder ne fera presque rien gagner. La copier sans réencoder garde sa qualité.`;
  }
  return `Source : ${formatSize(e.sourceMb)} → sortie estimée : ${formatSize(e.expectedMb)} (${formatGain(e.gainPct)})\nEstimation : ${e.basis}.`;
}
