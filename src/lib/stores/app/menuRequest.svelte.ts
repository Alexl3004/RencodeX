// menuRequest.svelte.ts — demande d'ouverture d'un menu de la barre depuis ailleurs (fil d'Ariane des fenêtres d'outils).
// `openMenu` reste local à MenuBar (position, sous-menus) : ce store ne porte que l'intention, MenuBar l'exécute puis l'efface.
import type { MenuId } from "./windowsModel";

let pending = $state<MenuId | null>(null);

export const menuRequest = {
  get pending(): MenuId | null { return pending; },
  /** Demande l'ouverture du menu `id` (ignorée si MenuBar n'est pas monté : rien ne la consomme). */
  ask(id: MenuId) { pending = id; },
  clear() { pending = null; },
};
