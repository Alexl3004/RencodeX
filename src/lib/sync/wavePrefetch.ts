// wavePrefetch.ts — prépare à l'avance ce que le Studio affichera : la carte graphique (une fois) puis la forme d'onde
// des fichiers prêts, un par un, à la priorité la plus basse. Jamais pendant un encodage, une analyse ou avec le Studio
// ouvert : le calcul en cours est alors interrompu, puis repris plus tard. Sans effet visible.

import { invoke } from "@tauri-apps/api/core";

/** Fichiers préparés au plus par session : une saison, sans lire tout un disque pour une grosse file. */
export const MAX_FILES = 24;
/** Calme attendu avant de commencer (ajouts de fichiers en rafale). */
const START_DELAY_MS = 2_500;

export interface PrefetchFile { path: string; audioCount: number }

/** Prochain fichier à préparer : celui sur lequel l'utilisateur est, sinon l'ordre de la file. Pas de lecteur réseau. */
export function nextToPrepare(files: readonly PrefetchFile[], focused: string | null, done: ReadonlySet<string>): PrefetchFile | null {
  if (done.size >= MAX_FILES) return null;
  const left = files.filter((f) => f.audioCount > 0 && !done.has(f.path) && !f.path.startsWith("\\\\"));
  return left.find((f) => f.path === focused) ?? left[0] ?? null;
}

export function createWavePrefetch() {
  const done = new Set<string>();
  let files: readonly PrefetchFile[] = [];
  let focused: string | null = null;
  let idle = false;
  let running = false;
  let warmed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function schedule() {
    if (!idle || running || timer !== null || !nextToPrepare(files, focused, done)) return;
    timer = setTimeout(() => { timer = null; void run(); }, START_DELAY_MS);
  }

  async function run() {
    if (running) return;
    running = true;
    try {
      if (idle && !warmed) {
        warmed = true;
        await invoke("warm_preview").catch(() => {});
      }
      while (idle) {
        const f = nextToPrepare(files, focused, done);
        if (!f) break;
        // `false` = interrompu : le fichier reste à faire. Une erreur (audio illisible) n'est pas retentée.
        const complete = await invoke<boolean>("prepare_audio_peaks", { path: f.path, audioCount: f.audioCount }).catch(() => true);
        if (complete !== false) done.add(f.path);
        else break;
      }
    } finally {
      running = false;
    }
    schedule();
  }

  return {
    /** État de l'app ; `idle` : rien d'autre n'a besoin du disque (ni encodage, ni analyse, ni Studio). */
    update(next: { files: readonly PrefetchFile[]; focused: string | null; idle: boolean }) {
      files = next.files;
      focused = next.focused;
      idle = next.idle;
      if (!idle) {
        if (timer !== null) { clearTimeout(timer); timer = null; }
        if (running) void invoke("cancel_prepare_audio_peaks").catch(() => {});
        return;
      }
      schedule();
    },
    stop() { this.update({ files: [], focused: null, idle: false }); },
  };
}
