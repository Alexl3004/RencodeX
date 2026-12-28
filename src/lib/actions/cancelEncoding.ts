// cancelEncoding.ts — « Annuler l'encodage » depuis l'interface (bandeau du bas, menu contextuel, barre des tâches) :
// demande confirmation (ClearConfirmModal) avant d'arrêter le lot. Le store garde `cancelEncoding()` sans question
// pour les appels internes.

import { encoder } from "#lib/stores/encoder.svelte";
import { filesStore } from "#lib/stores/files/files.store.svelte";
import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
import { originalsNote } from "#lib/stores/encoding/sourceAction";
import { clearConfirm } from "#lib/stores/app/clearConfirm.svelte";

export async function confirmCancelEncoding(): Promise<void> {
  if (!encoder.encoding) return;
  const left = filesStore.files.filter((f) => f.status === "queued" || f.status === "encoding").length;
  const batch = batchRun.paths;
  const note = originalsNote(filesStore.files.filter((f) => batch?.has(f.path)).map((f) => f.result));
  if (!(await clearConfirm.ask("encoding", Math.max(1, left), note))) return;
  if (encoder.encoding) await encoder.cancelEncoding(); // le lot a pu finir pendant la question
}
