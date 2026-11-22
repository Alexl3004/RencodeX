// playerSample.ts — l'extrait de l'essai d'encodage dans le lecteur (source « Extrait »).
// L'extrait met bout à bout un ou plusieurs passages de la source : passer de l'un à l'autre garde la même scène,
// morceau par morceau. Fonctions pures (testées) ; le lecteur (MediaPlayer) les applique au changement de fichier lu.

import type { PlayerSource } from "#lib/stores/app/mediaPlayer.svelte";

/** Un passage : début dans la source et durée (ms). */
export interface SamplePassMs {
  startMs: number;
  clipMs: number;
}

export interface SampleWindow {
  /** Chemin de l'extrait encodé. */
  path: string;
  /** Passages, dans l'ordre de l'extrait (bout à bout). */
  passes: SamplePassMs[];
}

/** Durée totale de l'extrait (ms). */
export function sampleTotalMs(w: SampleWindow): number {
  return w.passes.reduce((t, p) => t + p.clipMs, 0);
}

/**
 * Position source → extrait : même scène si elle est dans un passage ; sinon début du passage le plus proche
 * (distance au passage, avant ou après).
 */
export function toSampleMs(sourceMs: number, w: SampleWindow): number {
  let offset = 0;
  let best = { dist: Infinity, at: 0 };
  for (const p of w.passes) {
    const rel = sourceMs - p.startMs;
    if (rel >= 0 && rel < p.clipMs) return offset + rel;
    const dist = rel < 0 ? -rel : rel - p.clipMs;
    if (dist < best.dist) best = { dist, at: offset };
    offset += p.clipMs;
  }
  return best.at;
}

/** Position extrait → source (passage qui contient la position). */
export function toSourceMs(sampleMs: number, w: SampleWindow): number {
  let offset = 0;
  for (const p of w.passes) {
    if (sampleMs < offset + p.clipMs) return p.startMs + Math.max(0, sampleMs - offset);
    offset += p.clipMs;
  }
  const last = w.passes[w.passes.length - 1];
  return last ? last.startMs + last.clipMs : 0;
}

/**
 * Position à rejoindre quand le fichier lu change. Source ↔ sortie : même position (même durée). Vers / depuis
 * l'extrait : conversion par passage. Sans extrait connu, la position est gardée telle quelle.
 */
export function mapPlayerPosition(ms: number, from: PlayerSource, to: PlayerSource, w: SampleWindow | null): number {
  if (from === to || !w || w.passes.length === 0) return ms;
  if (to === "sample") return toSampleMs(ms, w);
  if (from === "sample") return toSourceMs(ms, w);
  return ms;
}
