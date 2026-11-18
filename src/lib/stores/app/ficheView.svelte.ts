// ficheView.svelte.ts — fiche détaillée d'un fichier affichée EN PLACE (à la place de la file et de l'inspecteur).
//
// Même principe que le calage (`syncView`) : un état d'affichage, rien de plus. La fiche montre les onglets de
// l'inspecteur en grand pour le fichier `current` ; fermer (← File d'attente, Échap) ne perd rien, la file et
// l'inspecteur sont restés montés. `order` = ordre des fichiers tel qu'affiché dans la file (tri et groupes compris),
// tenu à jour par FileTable : il sert à « ‹ précédent · suivant › ».
// Aucune règle métier ici.

import type { InspectorTab } from "#lib/inspector/inspectorModel";

class FicheViewStore {
  /** Chemin du fichier affiché, `null` = fiche fermée. */
  current = $state<string | null>(null);
  /** Ordre de la file (chemins), pour passer au fichier voisin. */
  order = $state<readonly string[]>([]);
  /** Onglet à afficher à l'ouverture (bouton « Fiche » de l'inspecteur) ; lu puis remis à `null` par la fiche. */
  openedOn = $state<InspectorTab | "resume" | null>(null);

  /** Ouvre (ou change) le fichier affiché ; `tab` : onglet à montrer, sinon l'onglet courant de la fiche. */
  open(path: string, tab: InspectorTab | "resume" | null = null) {
    this.current = path;
    if (tab) this.openedOn = tab;
  }

  close() {
    this.current = null;
  }

  /** Fichier voisin dans l'ordre de la file (`null` aux extrémités ou si le fichier n'y est plus). */
  neighbour(delta: -1 | 1): string | null {
    if (!this.current) return null;
    const i = this.order.indexOf(this.current);
    if (i < 0) return null;
    return this.order[i + delta] ?? null;
  }
}

export const ficheView = new FicheViewStore();
