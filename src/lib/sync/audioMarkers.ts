// audioMarkers.ts — mesure d'un décalage audio par repères (logique pure, testée).
//
// Pendant l'aperçu (piste ENTENDUE avec le décalage en cours), on marque l'instant où l'on VOIT l'événement (lèvres,
// claquement) puis celui où on l'ENTEND. L'écart dit de combien le son est en retard (positif) ou en avance (négatif) ;
// pour le corriger, on retire cet écart au décalage en cours (décalage positif = audio plus tard).

export interface AudioMarkers {
  imageMs: number | null;
  soundMs: number | null;
}

export const NO_MARKERS: AudioMarkers = { imageMs: null, soundMs: null };

/** Écart entendu (ms) : son − image ; `null` tant qu'un repère manque. */
export function markerGap(m: AudioMarkers): number | null {
  if (m.imageMs === null || m.soundMs === null) return null;
  return m.soundMs - m.imageMs;
}

/** Décalage proposé pour que le son tombe sur l'image : `courant − écart`. */
export function proposedDelay(m: AudioMarkers, currentDelayMs: number): number | null {
  const gap = markerGap(m);
  return gap === null ? null : currentDelayMs - gap;
}

/** Phrase lisible de l'écart : « Le son arrive 240 ms après l'image. » */
export function describeGap(gap: number): string {
  if (gap === 0) return "Le son tombe pile sur l'image.";
  const abs = Math.abs(gap);
  const body = abs >= 1000 ? `${String(Math.round(abs / 10) / 100).replace(".", ",")} s` : `${abs} ms`;
  return gap > 0 ? `Le son arrive ${body} après l'image.` : `Le son arrive ${body} avant l'image.`;
}

/** Boucle de réécoute autour d'une position : [pos − moitié, pos + moitié], bornée au fichier. */
export function loopAround(posMs: number, lengthMs: number, durationMs: number): { startMs: number; endMs: number } {
  const half = lengthMs / 2;
  const start = Math.max(0, Math.round(posMs - half));
  const end = durationMs > 0 ? Math.min(durationMs, start + lengthMs) : start + lengthMs;
  return { startMs: start, endMs: Math.round(end) };
}
