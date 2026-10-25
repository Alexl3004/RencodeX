// useRunningTasks.svelte.ts — branche `runningTasks` (logique pure) sur l'état réactif de l'encodeur.
// À appeler à l'initialisation d'un composant (FilesSummary, TopBar) : chacun obtient ses propres
// valeurs dérivées, toutes calculées depuis la même source.
import { encoder } from "#lib/stores/encoder.svelte";
import { runningTasks, tasksLabel, type RunningTask } from "./runningTasks";

export function useRunningTasks() {
  const tasks = $derived<RunningTask[]>(
    runningTasks({
      files: encoder.files,
      analysis: encoder.analysis,
      encoding: encoder.encoding,
      encodePaused: encoder.paused,
      encodeProgress: encoder.progress,
      extracting: encoder.extractingSubs,
      extractPaused: encoder.extractPaused,
      extractProgress: encoder.subExtractProgress,
    }),
  );
  const label = $derived(tasksLabel(tasks));
  const allPaused = $derived(tasks.length > 0 && tasks.every((t) => t.paused));
  return {
    get tasks() { return tasks; },
    /** « 2 tâches en cours » / « En pause ». */
    get label() { return label; },
    get allPaused() { return allPaused; },
  };
}
