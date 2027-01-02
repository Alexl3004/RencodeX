// explorerMenu.svelte.ts — option « Clic droit de l'Explorateur » (Paramètres › Notifications et Windows).
// L'état fait foi côté Rust (fichier témoin + clés HKCU) : voir src-tauri/src/commands/explorer_menu.rs.
import { invoke } from "@tauri-apps/api/core";
import { encoder } from "#lib/stores/encoder.svelte";
import { notice } from "#lib/stores/app/notice.svelte";

function createExplorerMenu() {
  let enabled = $state(false);
  let busy = $state(false);

  return {
    get enabled() { return enabled; },
    get busy() { return busy; },

    async load(): Promise<void> {
      enabled = await invoke<boolean>("get_explorer_menu").catch(() => false);
    },

    async set(next: boolean): Promise<void> {
      if (busy) return;
      busy = true;
      try {
        await invoke("set_explorer_menu", { enabled: next });
        enabled = next;
        encoder.log(next ? "Entrées ajoutées au clic droit de l'Explorateur" : "Entrées retirées du clic droit de l'Explorateur", "success");
      } catch (e) {
        encoder.log(`Clic droit de l'Explorateur : ${e}`, "error");
        notice.show("Modification impossible : voir le journal");
        await this.load();
      } finally {
        busy = false;
      }
    },
  };
}

export const explorerMenu = createExplorerMenu();
