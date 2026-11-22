// playerSample.ts — l'extrait de l'essai d'encodage dans le lecteur de l'inspecteur (source « Extrait »).
// L'extrait couvre [startMs, startMs + clipMs] de la source : passer de l'un à l'autre garde la même scène.
// Fonctions pures (testées) ; le lecteur (MediaPlayer) les applique au changement de fichier lu.

import type { PlayerSource } from "#lib/stores/app/mediaPlayer.svelte";

export interface SampleWindow {
  /** Chemin de l'extrait encodé. */
  path: string;
  /** Début de l'extrait dans la source et sa durée (ms). */
  startMs: number;
  clipMs: number;
}

/** Position source → extrait : même scène, bornée à l'extrait ; hors de la fenêtre, début de l'extrait. */
export function toSampleMs(sourceMs: number, w: SampleWindow): number {
  const rel = sourceMs - w.startMs;
  if (rel < 0 || rel >= w.clipMs) return 0;
  return rel;
}

/** Position extrait → source. */
export function toSourceMs(sampleMs: number, w: SampleWindow): number {
  return w.startMs + Math.max(0, Math.min(w.clipMs, sampleMs));
}

/**
 * Position à rejoindre quand le fichier lu change. Source ↔ sortie : même position (même durée). Vers / depuis
 * l'extrait : décalage de la fenêtre. Sans fenêtre connue, la position est gardée telle quelle.
 */
export function mapPlayerPosition(ms: number, from: PlayerSource, to: PlayerSource, w: SampleWindow | null): number {
  if (from === to || !w) return ms;
  if (to === "sample") return toSampleMs(ms, w);
  if (from === "sample") return toSourceMs(ms, w);
  return ms;
}
