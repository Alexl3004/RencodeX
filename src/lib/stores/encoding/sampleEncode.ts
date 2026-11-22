// sampleEncode.ts — « Tester 30 s » : forme du résultat renvoyé par Rust (`sample_encode`) et textes de la carte de
// l'inspecteur. Fonctions pures (testées) ; l'état et les appels sont dans sampleEncode.svelte.ts.

import { formatSize, frNum } from "#lib/utils";

/** Résultat de la commande Rust `sample_encode` (octets, secondes, millisecondes). */
export interface SampleEncodeResult {
  path: string;
  startSecs: number;
  clipSecs: number;
  sampleBytes: number;
  sourceClipBytes: number;
  sourceBytes: number;
  estimatedBytes: number;
  encodeMs: number;
  speed: number;
}

const MB = 1_048_576;
const mb = (bytes: number) => bytes / MB;

/** « 1:23:45 » ou « 23:45 » : position de l'extrait dans le fichier. */
export function clock(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Gain en % (négatif = plus petit) ; `null` si la source est inconnue. */
export function gainPercent(before: number, after: number): number | null {
  if (!(before > 0)) return null;
  return Math.round(((after - before) / before) * 100);
}

/** « −77 % » / « +12 % » (signe moins typographique). */
export function gainLabel(pct: number | null): string {
  if (pct === null) return "";
  if (pct === 0) return "0 %";
  return `${pct < 0 ? "−" : "+"}${Math.abs(pct)} %`;
}

export interface SampleSummary {
  /** « Extrait de 0:44:12 à 0:44:42 ». */
  window: string;
  /** « 44:12 – 44:42 » : version courte, à côté du titre de la section. */
  range: string;
  /** « 412 Mo → 96 Mo » (les mêmes secondes dans la source, puis l'extrait). */
  clip: string;
  /** « ≈ 1,9 Go » : fichier complet estimé. */
  full: string;
  /** Gain estimé sur le fichier complet (« −77 % »), vide si inconnu. */
  gain: string;
  /** Le fichier encodé serait plus gros que la source. */
  bigger: boolean;
  /** « ×4,2 temps réel · 7 s ». */
  speed: string;
  /** « ×4,2 » : version courte, dans la ligne de résultat. */
  speedShort: string;
}

export function sampleSummary(r: SampleEncodeResult): SampleSummary {
  const pct = gainPercent(r.sourceBytes, r.estimatedBytes);
  const secs = Math.max(1, Math.round(r.encodeMs / 1000));
  return {
    window: `Extrait de ${clock(r.startSecs)} à ${clock(r.startSecs + r.clipSecs)}`,
    range: `${clock(r.startSecs)} – ${clock(r.startSecs + r.clipSecs)}`,
    clip: `${formatSize(mb(r.sourceClipBytes))} → ${formatSize(mb(r.sampleBytes))}`,
    full: `≈ ${formatSize(mb(r.estimatedBytes))}`,
    gain: gainLabel(pct),
    bigger: pct !== null && pct >= 0,
    speed: `×${frNum(r.speed, 1)} temps réel · ${secs} s`,
    speedShort: `×${frNum(r.speed, 1)}`,
  };
}
