// Exécution des actions d'état qui portent sur un ou plusieurs fichiers : « Encoder / Relancer »,
// « Réessayer », « Ouvrir la destination ». Partagée par le menu clic droit et les raccourcis clavier,
// pour que les deux fassent exactement la même chose.
import { invoke } from "@tauri-apps/api/core";
import { encoder } from "#lib/stores/encoder.svelte";
import { appLog } from "#lib/stores/app/appLog";
import { REVEAL_MAX_FOLDERS, revealTargets, type StateActionId } from "./contextActions";

/** Actions que ce module sait exécuter. */
export type RunnableStateActionId = Extract<StateActionId, "encode" | "retry" | "open-output">;

export function isRunnable(id: StateActionId): id is RunnableStateActionId {
  return id === "encode" || id === "retry" || id === "open-output";
}

/** Ouvre le(s) dossier(s) de destination : un seul par dossier, au plus `REVEAL_MAX_FOLDERS` d'un coup. */
function openOutputs(paths: string[]) {
  const outputs = paths
    .map((p) => encoder.files.find((f) => f.path === p)?.result?.path)
    .filter((o): o is string => !!o);
  const { targets, skipped } = revealTargets(outputs);
  for (const out of targets) {
    invoke("reveal_in_explorer", { path: out }).catch((e) => console.error("reveal_in_explorer", e));
  }
  if (skipped > 0) {
    appLog(
      `${skipped} autre${skipped > 1 ? "s" : ""} dossier${skipped > 1 ? "s" : ""} non ouvert${skipped > 1 ? "s" : ""} ` +
        `(${REVEAL_MAX_FOLDERS} fenêtres au maximum à la fois)`,
      "info",
    );
  }
}

/**
 * Lance `id` sur ces fichiers (chemins sources). Les cases « fichiers non prêts » sont décochées une fois
 * l'encodage lancé : ces fichiers changent d'état et la sélection n'aurait plus de sens.
 */
export function runStateAction(id: RunnableStateActionId, paths: string[]): void {
  switch (id) {
    case "encode":
      encoder.clearStateSelection();
      if (paths.length === 1) void encoder.encodeOnly(paths[0]);
      else void encoder.encodeMany(paths);
      break;
    case "retry":
      if (encoder.encoding) return;
      encoder.clearStateSelection();
      void encoder.retryFailed(paths);
      break;
    case "open-output":
      openOutputs(paths);
      break;
  }
}
