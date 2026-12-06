// menuBarCtx.ts — contrat entre la barre de menus (MenuBar.svelte) et les états de ses sous-menus (ui/menubar).

/** Ce que les sous-menus demandent à la barre de menus. */
export interface MenuBarCtx {
  /** Ferme le menu ; `restore` rend le focus à son titre. */
  close(restore: boolean): void;
}
