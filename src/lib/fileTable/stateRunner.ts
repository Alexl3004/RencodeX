// Exécution des actions d'état qui portent sur un ou plusieurs fichiers : « Encoder / Relancer »,
// « Réessayer », « Ouvrir la destination ». Partagée par le menu clic droit et les raccourcis clavier,
// pour que les deux fassent exactement la même chose.
import { revealPath } from "#lib/revealPath";
import { encoder } from "#lib/stores/encoder.svelte";
import { appLog } from "#lib/stores/app/appLog";
import { REVEAL_MAX_FOLDERS, revealTargets, type StateActionId } from "./contextActions";

/** Actions que ce module sait exécuter. */
export type RunnableStateActionId = Extract<StateActionId, "encode" | "retry" | "retry-analysis" | "open-output" | "reencode-same">;

export function isRunnable(id: StateActionId): id is RunnableStateActionId {
  return id === "encode" || id === "retry" || id === "retry-analysis" || id === "open-output" || id === "reencode-same";
}

/** Ouvre le(s) dossier(s) de destination : un seul par dossier, au plus `REVEAL_MAX_FOLDERS` d'un coup. */
function openOutputs(paths: string[]) {
  const outputs = paths
    .map((p) => encoder.files.find((f) => f.path === p)?.result?.path)
    .filter((o): o is string => !!o);
  const { targets, skipped } = revealTargets(outputs);
  for (const out of targets) {
    void revealPath(out);
  }
  if (skipped > 0) {
    appLog(
      `${skipped} autre${skipped > 1 ? "s" : ""} dossier${skipped > 1 ? "s" : ""} non ouvert${skipped > 1 ? "s" : ""} ` +
        `(${REVEAL_MAX_FOLDERS} fenêtres au maximum à la fois)`,
      "info",
    );
  }
}

/** Réencode des fichiers terminés, avec un autre préréglage au besoin. Lot annulé dans la revue : la sélection reste. */
export async function reencode(paths: string[], opts: { presetId?: string | null }): Promise<void> {
  if (await encoder.reencodeMany(paths, opts)) encoder.clearStateSelection();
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
    case "reencode-same":
      void reencode(paths, {});
      break;
    case "retry-analysis":
      void encoder.retryAnalysis(paths);
      break;
    case "open-output":
      openOutputs(paths);
      break;
  }
}
