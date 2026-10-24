// restoreBackup.ts — « Restaurer » une sauvegarde : l'aperçu d'import vit dans Paramètres › Export et import (onglet Importer).
// Une seule fenêtre à la fois : on dépose le JSON (importHandoff), on ferme Sauvegardes, puis on ouvre Transfert, qui
// reprend le JSON à son montage. Hors des wrappers : une fenêtre n'ouvre jamais une autre fenêtre elle-même.
import { windows } from "#lib/stores/app/windows.svelte";
import { setImportHandoff, takeImportHandoff } from "#lib/stores/app/importHandoff";

/** `true` si Transfert s'est ouvert ; `false` si l'ouverture a été refusée (le relais est alors vidé). */
export async function restoreBackupIntoTransfer(json: string): Promise<boolean> {
  setImportHandoff(json);
  windows.close("settings-backups");
  const opened = await windows.open({ id: "settings-transfer" });
  if (!opened) takeImportHandoff();
  return opened;
}
