// Action sur la SOURCE après coup, depuis le rapport de vérification : déplacer ou mettre à la
// corbeille sans relancer l'encodage. Le front n'est qu'un déclencheur : toutes les vérifications
// de sûreté (rapport OK, sortie présente…) sont refaites côté Rust.
import { invoke } from "@tauri-apps/api/core";
import { filesStore } from "../files/files.store.svelte";
import { appLog } from "../app/appLog";
import type { SourceActionResult } from "../types";
import { sourceActionFeedback, type LaterSourceAction } from "./sourceAction";

/**
 * Applique `action` à la source du fichier `path` (chemin de la SOURCE = clé du fichier dans la
 * liste). Met à jour `result.source_action` pour que le rapport et la table reflètent le nouvel
 * état. Renvoie le résultat, ou `null` si l'appel a échoué (erreur déjà écrite dans le journal).
 */
export async function applySourceActionLater(
  path: string,
  action: LaterSourceAction,
  moveDir: string,
  /** Accepte un fichier encodé sans vérification : le backend contrôle alors la sortie avant d'agir. */
  unverified = false,
): Promise<SourceActionResult | null> {
  const file = filesStore.files.find((f) => f.path === path);
  const result = file?.result;
  if (!file || !result?.output_path || (!result.verify && !unverified)) {
    appLog("Aucun rapport de vérification pour ce fichier.", "warn");
    return null;
  }

  // `result.path` est la SOURCE : c'est bien la sortie que le backend doit contrôler.
  let res: SourceActionResult;
  try {
    res = await invoke<SourceActionResult>("apply_source_action", {
      sourcePath: file.path,
      outputPath: result.output_path,
      action,
      moveDir,
      verifyStatus: result.verify?.status ?? "none",
    });
  } catch (e) {
    appLog(`${file.filename} : ${typeof e === "string" ? e : String((e as Error)?.message ?? e)}`, "error");
    return null;
  }

  // Seule une action réellement faite (ou une tentative échouée) remplace l'état affiché.
  filesStore.files = filesStore.files.map((f) =>
    f.path === path && f.result ? { ...f, result: { ...f.result, source_action: res } } : f,
  );

  const fb = sourceActionFeedback(res);
  appLog(fb.log, fb.level);
  return res;
}
