// revealPath.ts — « Ctrl+clic = ouvrir le dossier » : détection du geste et ouverture dans l'Explorateur.
// Le backend (`reveal_in_explorer`) ouvre le dossier lui-même, sélectionne un fichier, et retombe sur le plus proche
// dossier existant quand le chemin n'existe pas encore (ex. destination de bibliothèque d'un fichier pas encore rangé).

import { invoke } from "@tauri-apps/api/core";
import { appLogFail } from "#lib/stores/app/appLog";
import { notice } from "#lib/stores/app/notice.svelte";

/** Indication d'infobulle commune à tous les chemins ouvrables. */
export const OPEN_FOLDER_HINT = "Ctrl+clic : ouvrir le dossier";

/** Clic gauche avec Ctrl (Cmd sur macOS). */
export function isOpenClick(e: Pick<MouseEvent, "ctrlKey" | "metaKey" | "button">): boolean {
  return e.button === 0 && (e.ctrlKey || e.metaKey);
}

/** Ouvre `path` dans l'Explorateur. `false` si le chemin est vide ou si l'ouverture échoue (jamais d'exception). */
export async function revealPath(path: string): Promise<boolean> {
  const p = path.trim();
  if (!p) return false;
  try {
    await invoke("reveal_in_explorer", { path: p });
    return true;
  } catch (e) {
    // Les appelants lancent souvent l'ouverture sans attendre (`void`) : sans ce retour, le clic ne ferait rien.
    appLogFail(e, "Ouverture dans l'Explorateur impossible");
    notice.show("Impossible d'ouvrir l'Explorateur : voir le journal");
    return false;
  }
}
