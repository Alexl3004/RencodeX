// Fichiers reçus par le clic droit de l'Explorateur (« Ouvrir avec RenCodeX », « Ajouter à RenCodeX »).
// Le Rust garde les chemins en file (1er lancement + lancements suivants redirigés par l'instance unique) ;
// ici on la vide au démarrage puis à chaque signal `launch-paths-pending`, et les chemins suivent le même
// chemin qu'un dépôt (dossiers parcourus, vidéos seulement). Voir src-tauri/src/commands/explorer_menu.rs.
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { encoder } from "#lib/stores/encoder.svelte";
import { notice } from "#lib/stores/app/notice.svelte";
import { handleDroppedPaths } from "./fileDrop";
import { plural } from "#lib/utils";

/** Windows lance une instance par fichier sélectionné : on attend la fin de la rafale pour ajouter en un lot. */
const SETTLE_MS = 250;

export function startLaunchPathsListener(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  let unlisten: (() => void) | null = null;

  async function drain() {
    timer = null;
    if (disposed) return;
    const paths = await invoke<string[]>("take_launch_paths").catch(() => []);
    if (paths.length === 0) return;
    if (encoder.encoding) {
      encoder.log(`Clic droit de l'Explorateur : ${plural(paths.length, "élément ignoré", "éléments ignorés")} pendant l'encodage`, "warn");
      notice.show("Encodage en cours : fichiers non ajoutés");
      return;
    }
    handleDroppedPaths(paths);
  }

  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void drain(), SETTLE_MS);
  }

  listen("launch-paths-pending", schedule)
    .then((u) => { if (disposed) u(); else unlisten = u; })
    .catch(() => {});
  schedule(); // chemins du lancement initial

  return () => {
    disposed = true;
    if (timer) clearTimeout(timer);
    unlisten?.();
  };
}
