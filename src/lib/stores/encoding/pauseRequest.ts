// pauseRequest.ts — une pause demandée entre deux fichiers n'est pas perdue.
// Le moteur suspend le processus FFmpeg en cours ; entre deux fichiers (finalisation, démarrage du suivant) il n'y en a
// aucun et il refuse. La demande est alors retenue, et réessayée jusqu'à ce qu'un processus soit là ou que le lot finisse.

export const PAUSE_RETRY_MS = 100;

export type PauseOutcome = "paused" | "dropped";

/**
 * Réessaie `tryPause` jusqu'à la réussite. `wanted` est relu avant et après chaque essai : faux (lot fini ou annulé,
 * pause déjà obtenue par ailleurs) → la demande est abandonnée.
 */
export async function requestPause(
  tryPause: () => Promise<boolean>,
  wanted: () => boolean,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<PauseOutcome> {
  while (wanted()) {
    if (await tryPause()) return wanted() ? "paused" : "dropped";
    await wait(PAUSE_RETRY_MS);
  }
  return "dropped";
}
