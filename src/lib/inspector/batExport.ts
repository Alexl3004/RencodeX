// batExport.ts — écriture du .bat : dialogue natif Tauri « Enregistrer sous » + écriture du fichier.
// Même méthode que verifyExportSave.ts / TrackPanel (plugin-dialog + plugin-fs, déjà dans le projet,
// aucune nouvelle commande Tauri). Séparé de commandModel.ts pour garder celui-ci pur et testable.

import { appLog, appLogFail } from "#lib/stores/app/appLog";

/** Retourne true si le fichier a été écrit (false = dialogue annulé ou erreur, déjà journalisée). */
export async function saveBatFile(content: string, defaultName: string): Promise<boolean> {
  try {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const { writeTextFile } = await import("@tauri-apps/plugin-fs");
    const path = await save({
      defaultPath: defaultName,
      filters: [{ name: "Script batch Windows", extensions: ["bat"] }],
    });
    if (!path) return false;
    await writeTextFile(path, content);
    appLog(`Commandes FFmpeg exportées : ${path}`, "success");
    return true;
  } catch (e) {
    appLogFail(e, "Export du .bat impossible");
    return false;
  }
}
