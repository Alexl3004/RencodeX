// liveFrame.ts — image de la source pendant l'encodage (« Lot en cours ») : une demande tout de suite, puis une toutes les
// 10 s, et JAMAIS deux à la fois, même si le suivi redémarre (fichier suivant, vue rouverte) pendant qu'une image se
// calcule. Chaque image lance un FFmpeg qui occupe plusieurs centaines de Mo en 4K : empilés, ils saturaient la mémoire
// du PC (ALE-174). Logique injectable, testable sans Tauri.

export const LIVE_FRAME_MS = 10_000;

export interface LiveFrameRequest {
  path: string;
  /** Position voulue (secondes), lue au moment de la demande. */
  second: () => number;
  onFrame: (src: string, second: number) => void;
}

export function createLiveFrame(fetcher: (path: string, second: number) => Promise<string>, everyMs = LIVE_FRAME_MS) {
  let busy = false;
  let current: LiveFrameRequest | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  async function grab(): Promise<void> {
    const req = current;
    if (busy || !req) return;
    busy = true;
    try {
      const second = req.second();
      const src = await fetcher(req.path, second);
      if (current === req) req.onFrame(src, second);
    } catch { /* aperçu indisponible : l'image précédente reste */ }
    busy = false;
    // Fichier changé pendant le calcul : sa première image n'attend pas le prochain tour.
    if (current && current !== req) void grab();
  }

  function stop(): void {
    current = null;
    if (timer !== null) { clearInterval(timer); timer = null; }
  }

  return {
    start(req: LiveFrameRequest): void {
      stop();
      current = req;
      timer = setInterval(() => void grab(), everyMs);
      void grab();
    },
    stop,
  };
}
