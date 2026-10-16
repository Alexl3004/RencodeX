// concurrency.ts — pool de concurrence pour l'analyse ffprobe. Fonctions pures,
// testables sans Tauri ni runes.

/** Nombre maximal d'analyses ffprobe en vol simultanément : au moins 2, au plus 8,
 * sinon le nombre de cœurs logiques. Sans cette borne, ajouter 200 fichiers d'un coup
 * lancerait 200 process ffprobe quasi simultanés (pic CPU / E-S, surtout sur disque
 * mécanique ou dossier réseau).
 *
 * `navigator` n'existe pas en Node < 21 (CI, tests, SSR) : on le teste avant usage,
 * car ce code s'exécute dès l'import du store. */
export function analysisConcurrency(cores?: number): number {
  const logical =
    cores ?? ((typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 4);
  return Math.max(2, Math.min(logical, 8));
}

/** Exécute `worker` sur chaque item de `items`, avec au plus `limit` en vol
 * simultanément. `worker` ne doit jamais rejeter (catcher ses propres
 * erreurs) sous peine d'interrompre son « runner ». */
export async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  async function runNext(): Promise<void> {
    const i = cursor++;
    if (i >= items.length) return;
    await worker(items[i]);
    return runNext();
  }
  const runners = Array.from(
    { length: Math.min(limit, items.length) },
    () => runNext(),
  );
  await Promise.allSettled(runners);
}
