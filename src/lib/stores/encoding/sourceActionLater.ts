// Action sur la SOURCE après coup, depuis le rapport de vérification : déplacer ou mettre à la
// corbeille sans relancer l'encodage. Le front n'est qu'un déclencheur : toutes les vérifications
// de sûreté (rapport OK, sortie présente…) sont refaites côté Rust.
import { invoke } from "@tauri-apps/api/core";
import { filesStore } from "../files/files.store.svelte";
import { toasts } from "../app/toasts.svelte";
import type { SourceActionResult } from "../types";
import { sourceActionFeedback, type LaterSourceAction } from "./sourceAction";

/**
 * Applique `action` à la source du fichier `path` (chemin de la SOURCE = clé du fichier dans la
 * liste). Met à jour `result.source_action` pour que le rapport et la table reflètent le nouvel
 * état. Renvoie le résultat, ou `null` si l'appel a échoué (toast d'erreur déjà affiché).
 */
export async function applySourceActionLater(
  path: string,
  action: LaterSourceAction,
  moveDir: string,
): Promise<SourceActionResult | null> {
  const file = filesStore.files.find((f) => f.path === path);
  const result = file?.result;
  if (!file || !result?.path || !result.verify) {
    toasts.warn("Aucun rapport de vérification pour ce fichier.");
    return null;
  }

  let res: SourceActionResult;
  try {
    res = await invoke<SourceActionResult>("apply_source_action", {
      sourcePath: file.path,
      outputPath: result.path,
      action,
      moveDir,
      verifyStatus: result.verify.status,
    });
  } catch (e) {
    toasts.error(typeof e === "string" ? e : String((e as Error)?.message ?? e));
    return null;
  }

  // Seule une action réellement faite (ou une tentative échouée) remplace l'état affiché.
  filesStore.files = filesStore.files.map((f) =>
    f.path === path && f.result ? { ...f, result: { ...f.result, source_action: res } } : f,
  );

  const fb = sourceActionFeedback(res);
  if (fb.level === "success") toasts.success(fb.toast);
  else toasts.warn(fb.toast);
  return res;
}
