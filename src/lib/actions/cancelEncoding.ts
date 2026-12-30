// cancelEncoding.ts — « Annuler l'encodage » depuis l'interface (bandeau du bas, menu contextuel, barre des tâches) :
// demande confirmation (ClearConfirmModal) avant d'arrêter le lot. Le store garde `cancelEncoding()` sans question
// pour les appels internes.

import { encoder } from "#lib/stores/encoder.svelte";
import { filesStore } from "#lib/stores/files/files.store.svelte";
import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
import { originalsNote } from "#lib/stores/encoding/sourceAction";
import { clearConfirm, type LiveQuestion } from "#lib/stores/app/clearConfirm.svelte";
import { notice } from "#lib/stores/app/notice.svelte";

/** L'encodage continue pendant la question : ce que la fenêtre doit dire, d'après les fichiers du lot au moment présent. */
export function cancelQuestion(
  batch: readonly { path: string; status: string; name: string }[],
  askedDuring: ReadonlySet<string>,
  running: boolean,
): LiveQuestion {
  const count = batch.filter((f) => f.status === "queued" || f.status === "encoding").length;
  if (!running || count === 0) {
    return { count: 1, over: "L'encodage s'est terminé avant votre réponse : rien n'a été annulé, les nouvelles vidéos sont conservées." };
  }
  const finished = batch.filter((f) => f.status === "done" && askedDuring.has(f.path)).map((f) => f.name);
  if (finished.length === 0) return { count };
  return {
    count,
    news: finished.length === 1 ? `« ${finished[0]} » vient de se terminer : il est conservé.` : `${finished.length} fichiers viennent de se terminer : ils sont conservés.`,
  };
}

export async function confirmCancelEncoding(): Promise<void> {
  if (!encoder.encoding) return;
  const batch = batchRun.paths ?? new Set<string>();
  const startedAt = batchRun.startedAt;
  const inBatch = () => filesStore.files.filter((f) => batch.has(f.path));
  const pending = new Set(inBatch().filter((f) => f.status === "queued" || f.status === "encoding").map((f) => f.path));
  // Un autre lot lancé entre-temps n'est pas celui de la question.
  const running = () => encoder.encoding && batchRun.startedAt === startedAt;
  const live = () => cancelQuestion(inBatch().map((f) => ({ path: f.path, status: f.status, name: f.filename })), pending, running());
  const note = originalsNote(inBatch().map((f) => f.result));
  if (!(await clearConfirm.ask("encoding", Math.max(1, pending.size), note, { live }))) return;
  if (running()) await encoder.cancelEncoding();
  else notice.show("L'encodage s'est terminé avant l'annulation : rien n'a été annulé");
}
