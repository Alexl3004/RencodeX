import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { toasts } from "$lib/stores/toasts.svelte";

export async function checkForUpdate(silent = false) {
  try {
    const update = await check();
    if (!update) {
      if (!silent) toasts.success("RenCodeX est à jour");
      return;
    }

    toasts.warn(`Nouvelle version ${update.version} disponible — installation...`);
    await update.downloadAndInstall();
    toasts.success("Mise à jour installée — redémarrage...");
    await relaunch();
  } catch (e) {
    if (!silent) toasts.error(`Échec de la mise à jour : ${e}`);
  }
}
