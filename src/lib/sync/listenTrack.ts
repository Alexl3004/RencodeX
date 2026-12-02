// listenTrack.ts — piste audio ENTENDUE pendant le calage d'un sous-titre, mémorisée par fichier pour la session
// (on cale souvent en plusieurs fois, sur la même langue). État d'écoute seulement : la piste n'est pas modifiée.

const chosen = new Map<string, number>();

/** Rang audio mémorisé pour ce fichier (0 = première piste), borné au nombre de pistes. */
export function listenTrackFor(path: string, audioCount: number): number {
  const r = chosen.get(path) ?? 0;
  return r > 0 && r < audioCount ? r : 0;
}

export function rememberListenTrack(path: string, rank: number): void {
  if (rank > 0) chosen.set(path, rank);
  else chosen.delete(path);
}
