// measuredSize.ts — tailles de sortie mesurées (logique pure). Une mesure vaut pour UN fichier (chemin et taille de la
// source) et UN jeu de réglages (codec, CQ, preset). La plus fiable gagne : encodage complet, puis essai sur un extrait.

import { estimateKey, type EstimateSettings } from "./outputEstimate";

export type MeasureSource = "encode" | "sample";

export interface MeasuredSize { path: string; sourceMb: number; key: string; outMb: number; from: MeasureSource }

/** Au-delà, les plus anciennes sont oubliées. */
export const MAX_MEASURES = 500;

const keyOf = (settings: EstimateSettings) => estimateKey({ settings, compact: false });
/** Même contenu : la source n'a pas été remplacée depuis (à 0,1 Mo près). */
const sameSource = (a: number, b: number) => Math.abs(a - b) < 0.1;

export function findMeasure(list: readonly MeasuredSize[], path: string, sourceMb: number, settings: EstimateSettings): MeasuredSize | null {
  if (settings.videoMode === "copy") return null;
  const key = keyOf(settings);
  return list.find((m) => m.path === path && m.key === key && sameSource(m.sourceMb, sourceMb)) ?? null;
}

/** Ajoute une mesure ; un essai ne remplace jamais le résultat d'un encodage complet. */
export function addMeasure(
  list: readonly MeasuredSize[], path: string, sourceMb: number, settings: EstimateSettings, outMb: number, from: MeasureSource,
): readonly MeasuredSize[] {
  if (settings.videoMode === "copy" || !(outMb > 0) || !(sourceMb > 0)) return list;
  const old = findMeasure(list, path, sourceMb, settings);
  if (old?.from === "encode" && from === "sample") return list;
  const key = keyOf(settings);
  return [...list.filter((m) => !(m.path === path && m.key === key)), { path, sourceMb, key, outMb, from }].slice(-MAX_MEASURES);
}

/** Relit le stockage local ; tout contenu inattendu est ignoré. */
export function parseMeasures(raw: string | null): readonly MeasuredSize[] {
  try {
    const v: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(v)
      ? v.filter((m): m is MeasuredSize => typeof m?.path === "string" && typeof m.key === "string" && m.sourceMb > 0 && m.outMb > 0 && (m.from === "encode" || m.from === "sample"))
      : [];
  } catch { return []; }
}
