// measuredSize.ts — tailles de sortie mesurées (logique pure). Une mesure vaut pour UN fichier (chemin et taille de la
// source) et UN jeu de réglages (codec, CQ, preset). La plus fiable gagne : encodage complet, puis essai sur un extrait.

import { estimateKey, type EstimateSettings } from "./outputEstimate";

/** `near` : déduite d'une mesure du même fichier à un autre CQ. */
export type MeasureSource = "encode" | "sample" | "near";

export interface MeasuredSize { path: string; sourceMb: number; key: string; outMb: number; from: MeasureSource }

/** Au-delà, les plus anciennes sont oubliées. */
export const MAX_MEASURES = 500;

const keyOf = (settings: EstimateSettings) => estimateKey({ settings, compact: false });
/** Même contenu : la source n'a pas été remplacée depuis (à 0,1 Mo près). */
const sameSource = (a: number, b: number) => Math.abs(a - b) < 0.1;

export function findMeasure(list: readonly MeasuredSize[], path: string, sourceMb: number, settings: EstimateSettings): MeasuredSize | null {
  if (settings.videoMode === "copy") return null;
  const key = keyOf(settings);
  const own = list.filter((m) => m.path === path && sameSource(m.sourceMb, sourceMb));
  const exact = own.find((m) => m.key === key);
  if (exact) return exact;
  // Même fichier, même codec, autre CQ : bien plus parlant que la moyenne d'autres vidéos. +6 de CQ ≈ débit divisé par deux.
  const near = own.map((m) => ({ m, crf: crfOf(m.key, settings.videoCodec) })).filter((x) => x.crf !== null)
    .sort((a, b) => Math.abs(a.crf! - settings.crf) - Math.abs(b.crf! - settings.crf))[0];
  return near ? { ...near.m, key, outMb: near.m.outMb * 2 ** ((near.crf! - settings.crf) / 6), from: "near" } : null;
}

/** CQ d'une clé « encode|codec|cq|preset » de ce codec ; `null` pour un autre codec. */
function crfOf(key: string, codec: string): number | null {
  const [, c, crf] = key.split("|");
  return c === codec && Number.isFinite(Number(crf)) ? Number(crf) : null;
}

/** Ajoute une mesure ; un essai ne remplace jamais le résultat d'un encodage complet. */
export function addMeasure(
  list: readonly MeasuredSize[], path: string, sourceMb: number, settings: EstimateSettings, outMb: number, from: MeasureSource,
): readonly MeasuredSize[] {
  if (settings.videoMode === "copy" || !(outMb > 0) || !(sourceMb > 0)) return list;
  const key = keyOf(settings);
  const old = list.find((m) => m.path === path && m.key === key && sameSource(m.sourceMb, sourceMb));
  if (old?.from === "encode" && from === "sample") return list;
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
