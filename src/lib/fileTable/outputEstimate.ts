// outputEstimate.ts — taille de sortie ESTIMÉE par fichier, avant encodage (liste et grille de la file). Logique pure.
//
// La commande `estimate_batch` calcule un ratio de taille (sortie / source) pour UN jeu de réglages : celui du premier
// job en mode encodage. Pour estimer chaque fichier, on regroupe donc les fichiers par réglages effectifs (codec, CQ,
// preset NVENC, mode vidéo) et on demande un ratio par groupe : mêmes règles que le total de la barre du bas
// (fichiers aux mêmes réglages → sessions du codec → valeur indicative d'après le codec et le CQ).
// Mode copie : la vidéo est copiée telle quelle, la sortie garde à peu près la taille de la source.

import type { EstimateJobInput, RatioEstimate } from "#lib/stores/encoding/diskSpace";
import type { VideoCodec } from "#lib/stores/types";
import { formatSize } from "#lib/utils";

/** Réglages qui déterminent le ratio de taille (lus via `encoder.settingsFor`). */
export interface EstimateSettings {
  videoMode: string;
  crf: number;
  preset?: string | null;
  videoCodec: VideoCodec;
}

/** Clé de regroupement : les fichiers en copie partagent tous la même (CQ, preset et codec sans effet). */
export function estimateKey(s: EstimateSettings): string {
  if (s.videoMode === "copy") return "copy";
  return `encode|${s.videoCodec}|${s.crf}|${s.preset ?? "p5"}`;
}

/** Job représentatif d'un groupe : le ratio ne dépend que des réglages, pas de la taille ni de la durée. */
export function estimateJobFor(s: EstimateSettings): EstimateJobInput {
  return {
    size_mb: 0,
    video_mode: s.videoMode,
    crf: s.crf,
    preset: s.preset ?? "p5",
    video_codec: s.videoCodec,
    duration_secs: 0,
  };
}

/** Un job par jeu de réglages distinct (hors copie, qui n'a pas besoin d'estimation). */
export function distinctEstimateJobs(settings: readonly EstimateSettings[]): Map<string, EstimateJobInput> {
  const out = new Map<string, EstimateJobInput>();
  for (const s of settings) {
    const key = estimateKey(s);
    if (key !== "copy" && !out.has(key)) out.set(key, estimateJobFor(s));
  }
  return out;
}

export type FileEstimate =
  | { kind: "copy"; sourceMb: number }
  | { kind: "encode"; sourceMb: number; expectedMb: number; gainPct: number; basis: string };

/** Ce que l'historique a permis d'estimer, en une phrase (infobulles). */
export function estimateBasis(r: RatioEstimate): string {
  if (r.from_defaults) return "valeur indicative d'après le codec et le CQ (aucun encodage comparable dans l'historique)";
  const n = r.files_used;
  const files = `${n} fichier${n > 1 ? "s" : ""}`;
  return r.exact_settings
    ? `moyenne de ${files} encodé${n > 1 ? "s" : ""} avec les mêmes réglages`
    : `moyenne de ${files} encodé${n > 1 ? "s" : ""} avec ce codec (réglages différents)`;
}

/**
 * Estimation d'un fichier prêt : `null` si la taille source est inconnue ou si le ratio du groupe n'est pas (encore)
 * connu. Le gain est négatif quand la sortie est plus petite (« −52 % »).
 */
export function fileEstimate(sourceMb: number, s: EstimateSettings, ratio: RatioEstimate | null | undefined): FileEstimate | null {
  if (!(sourceMb > 0)) return null;
  if (s.videoMode === "copy") return { kind: "copy", sourceMb };
  if (!ratio || !(ratio.expected > 0)) return null;
  const expectedMb = sourceMb * ratio.expected;
  return { kind: "encode", sourceMb, expectedMb, gainPct: (ratio.expected - 1) * 100, basis: estimateBasis(ratio) };
}

/** « −52 % » / « +4 % » (arrondi à l'unité : c'est une estimation). */
export function formatGain(gainPct: number): string {
  const v = Math.round(gainPct);
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)} %`;
}

/** Libellé court de la sortie estimée : « ≈ 812,4 Mo » ou « copie ». */
export function estimateSizeLabel(e: FileEstimate): string {
  return e.kind === "copy" ? "copie" : `≈ ${formatSize(e.expectedMb)}`;
}

/** Infobulle complète : source → sortie, gain, et sur quoi repose le chiffre. */
export function estimateTitle(e: FileEstimate): string {
  if (e.kind === "copy") {
    return `Source : ${formatSize(e.sourceMb)}\nVidéo copiée telle quelle (remux) : la sortie garde à peu près la taille de la source.`;
  }
  return `Source : ${formatSize(e.sourceMb)} → sortie estimée : ${formatSize(e.expectedMb)} (${formatGain(e.gainPct)})\nEstimation : ${e.basis}.`;
}
