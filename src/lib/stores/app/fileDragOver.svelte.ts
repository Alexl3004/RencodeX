// fileDragOver.svelte.ts — état d'AFFICHAGE du glisser de fichiers au-dessus de la fenêtre : les chemins survolants
// (connus à l'entrée du glisser natif Tauri). Écrit par FileTable, lu par la bande du bas (« 5 fichiers à ajouter »,
// maquette L1-02). Aucune logique d'ajout ici : le dépôt passe toujours par fileDrop.
let paths = $state<string[]>([]);
let over = $state(false);

export const fileDragOver = {
  /** Des fichiers survolent la fenêtre (et aucun encodage ne bloque l'ajout). */
  get over() { return over; },
  /** Chemins survolants ; vide si inconnus (repli DOM). */
  get paths() { return paths; },
  set(isOver: boolean, next?: string[]) {
    over = isOver;
    if (next) paths = next;
    if (!isOver) paths = [];
  },
};
