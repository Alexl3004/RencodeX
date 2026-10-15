// Enregistrement de l'export du rapport de vérification : dialogue natif + écriture,
// comme exportData() de l'onglet Statistiques. Séparé de verifyExport.ts pour garder
// la génération pure (testable sans Tauri).
import { save } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import { toasts } from "../app/toasts.svelte";
import type { EncodeSummary, FileResult } from "../types";
import {
  VERIFY_EXPORT_MIME_LABEL, buildVerifyExport, verifyExportFilename, type VerifyExportFormat,
} from "./verifyExport";

/** Retourne true si le fichier a été écrit (false = dialogue annulé ou erreur). */
export async function saveVerifyExport(
  format: VerifyExportFormat,
  summary: EncodeSummary,
  nameOf?: (r: FileResult) => string,
): Promise<boolean> {
  try {
    const now = new Date();
    const content = buildVerifyExport(format, summary, { nameOf, now });
    const path = await save({
      defaultPath: verifyExportFilename(format, now),
      filters: [{ name: VERIFY_EXPORT_MIME_LABEL[format], extensions: [format] }],
    });
    if (!path) return false;
    await writeTextFile(path, content);
    toasts.success(`Rapport de vérification exporté (${VERIFY_EXPORT_MIME_LABEL[format]})`, { duration: 3000 });
    return true;
  } catch (e) {
    toasts.fail(e, { title: "Export du rapport impossible" });
    return false;
  }
}
