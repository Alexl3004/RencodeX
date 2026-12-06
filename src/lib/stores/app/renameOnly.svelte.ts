// renameOnly.svelte.ts — mode « renommage seul » : chaque source prend son nom de sortie, sur place (aucune copie,
// aucun encodage). `open` affiche l'aperçu avant / après (RenameOnlyModal, montée dans la page) ; rien ne bouge sur le
// disque avant « Renommer ». Après coup : « Annuler » remet les anciens noms (8 s).

import { invoke } from "@tauri-apps/api/core";
import { filesStore } from "../files/files.store.svelte";
import { planRename, type RenameRow } from "../files/renameOnly";
import { appLog, appLogFail } from "./appLog";
import { notice } from "./notice.svelte";

/** Durée du message « N fichiers renommés · Annuler ». */
const RENAME_UNDO_MS = 15000;

interface RenameResult {
  from: string;
  to: string;
  ok: boolean;
  error: string | null;
}

let rows = $state.raw<RenameRow[] | null>(null);
let busy = $state(false);

async function renameOnDisk(items: { from: string; to: string }[]): Promise<RenameResult[]> {
  return invoke<RenameResult[]>("rename_files_in_place", { items });
}

function applyToList(done: RenameResult[]) {
  filesStore.renamePaths(new Map(done.filter((r) => r.ok).map((r) => [r.from, r.to] as const)));
}

export const renameOnly = {
  get rows() { return rows; },
  get busy() { return busy; },

  /** Ouvre l'aperçu pour ces fichiers (chemins de la liste). */
  open(paths: readonly string[]) {
    const set = new Set(paths);
    const files = filesStore.files.filter((f) => set.has(f.path));
    if (files.length === 0) return;
    rows = planRename(files);
  },

  close() {
    if (!busy) rows = null;
  },

  /** Renomme les lignes « ok », met la liste à jour et propose d'annuler. */
  async run() {
    const todo = (rows ?? []).filter((r) => r.status === "ok");
    if (todo.length === 0 || busy) return;
    busy = true;
    try {
      const res = await renameOnDisk(todo.map(({ from, to }) => ({ from, to })));
      applyToList(res);
      const ok = res.filter((r) => r.ok);
      for (const r of res.filter((x) => !x.ok)) appLog(`Renommage refusé — ${r.from} : ${r.error ?? "erreur inconnue"}`, "error");
      rows = null;
      if (ok.length === 0) {
        notice.show("Aucun fichier renommé : voir le journal");
        return;
      }
      const failed = res.length - ok.length;
      appLog(`✏ ${ok.length} fichier${ok.length > 1 ? "s renommés" : " renommé"} sur place (sans encodage)`, "success");
      notice.show(
        `${ok.length} fichier${ok.length > 1 ? "s renommés" : " renommé"}${failed > 0 ? ` · ${failed} refusé${failed > 1 ? "s" : ""}` : ""}`,
        {
          action: {
            label: "Annuler",
            run: () => {
              void renameOnDisk(ok.map((r) => ({ from: r.to, to: r.from })))
                .then((back) => {
                  applyToList(back);
                  const n = back.filter((r) => r.ok).length;
                  appLog(`↩ Renommage annulé pour ${n} fichier${n > 1 ? "s" : ""}`, "info");
                })
                .catch((e) => appLogFail(e, "Annulation du renommage impossible"));
            },
          },
          // Opération sur le disque : on laisse plus de temps que les 8 s habituelles pour revenir en arrière.
          ms: RENAME_UNDO_MS,
        },
      );
    } catch (e) {
      appLogFail(e, "Renommage impossible");
    } finally {
      busy = false;
    }
  },
};
