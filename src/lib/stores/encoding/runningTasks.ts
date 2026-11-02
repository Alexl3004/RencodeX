// runningTasks.ts — tâches de fond affichées dans le popover de DockAlerts (bande du bas) :
// analyse des fichiers ajoutés, encodage, extraction de sous-titres.
// Logique pure (aucune dépendance Svelte / Tauri), testable seule.

export type TaskKind = "analyse" | "encode" | "extract";

export interface RunningTask {
  kind: TaskKind;
  /** Nom de la tâche (« Encodage »…). */
  title: string;
  /** Détail court : fichier courant, compteur. */
  detail: string;
  /** Avancement global 0–100 ; null = indéterminé. */
  percent: number | null;
  paused: boolean;
}

interface FileLike { status: string }
interface BatchProgress { file_index: number; file_total: number; file_name: string; percent: number }

export interface TasksInput {
  files: readonly FileLike[];
  /** Lot en cours d'analyse (les fichiers ne sont pas encore dans `files`). */
  analysis?: { done: number; total: number };
  encoding: boolean;
  encodePaused: boolean;
  encodeProgress: BatchProgress | null;
  extracting: boolean;
  extractPaused: boolean;
  extractProgress: BatchProgress | null;
}

const clampPct = (v: number) => Math.min(100, Math.max(0, v));

/** « 2/6 · nom.mkv » (index 0-based en entrée, borné au total). */
function counter(p: BatchProgress): string {
  const total = Math.max(p.file_total, 1);
  const n = Math.min(Math.max(p.file_index + 1, 1), total);
  return p.file_name ? `${n}/${total} · ${p.file_name}` : `${n}/${total}`;
}

export function runningTasks(i: TasksInput): RunningTask[] {
  const tasks: RunningTask[] = [];

  // Lot en cours d'analyse (compteur du store) + lignes « analysing » restantes (anciennes sessions).
  const batchLeft = i.analysis ? Math.max(0, i.analysis.total - i.analysis.done) : 0;
  const analysing = batchLeft + i.files.filter((f) => f.status === "analysing").length;
  if (analysing > 0) {
    tasks.push({
      kind: "analyse",
      title: "Analyse des fichiers",
      detail: `${analysing} fichier${analysing > 1 ? "s" : ""} restant${analysing > 1 ? "s" : ""}`,
      percent: i.analysis && i.analysis.total > 0 ? clampPct((i.analysis.done / i.analysis.total) * 100) : null,
      paused: false,
    });
  }

  if (i.encoding) {
    const p = i.encodeProgress;
    tasks.push({
      kind: "encode",
      title: "Encodage",
      detail: p ? counter(p) : "Démarrage…",
      percent: p && p.file_total > 0 ? clampPct(((p.file_index + p.percent / 100) / p.file_total) * 100) : null,
      paused: i.encodePaused,
    });
  }

  if (i.extracting) {
    const p = i.extractProgress;
    tasks.push({
      kind: "extract",
      title: "Extraction des sous-titres",
      detail: p ? counter(p) : "Démarrage…",
      percent: p && p.file_total > 0 ? clampPct(((p.file_index + p.percent / 100) / p.file_total) * 100) : null,
      paused: i.extractPaused,
    });
  }

  return tasks;
}

/** Libellé du déclencheur : « 1 tâche en cours », « 2 tâches en cours », « En pause » si tout est suspendu. */
export function tasksLabel(tasks: readonly RunningTask[]): string {
  if (tasks.length === 0) return "";
  if (tasks.every((t) => t.paused)) return tasks.length > 1 ? `${tasks.length} tâches en pause` : "Tâche en pause";
  return `${tasks.length} tâche${tasks.length > 1 ? "s" : ""} en cours`;
}
