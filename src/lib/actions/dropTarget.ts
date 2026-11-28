// dropTarget.ts — action Svelte : fait d'un conteneur une cible de glisser-déposer pour la souris. dragenter, dragover
// et drop sont annulés (preventDefault, ce qui autorise le dépôt) ; l'entrée et la sortie sont transmises au composant,
// qui garde son propre état (compteur d'enfants, survol).
// En action plutôt qu'en attributs `on…` : la zone garde son rôle `region` (repère pour les lecteurs d'écran) sans
// prétendre être un contrôle ; l'équivalent clavier de l'ajout de fichiers passe par les commandes globales.
export interface DropTargetOptions {
  onenter: () => void;
  onleave: () => void;
}

export function dropTarget(node: HTMLElement, options: DropTargetOptions) {
  let opts = options;
  const enter = (e: DragEvent) => {
    e.preventDefault();
    opts.onenter();
  };
  const cancel = (e: DragEvent) => e.preventDefault();
  const leave = () => opts.onleave();
  node.addEventListener("dragenter", enter);
  node.addEventListener("dragover", cancel);
  node.addEventListener("dragleave", leave);
  node.addEventListener("drop", cancel);
  return {
    update(next: DropTargetOptions) {
      opts = next;
    },
    destroy() {
      node.removeEventListener("dragenter", enter);
      node.removeEventListener("dragover", cancel);
      node.removeEventListener("dragleave", leave);
      node.removeEventListener("drop", cancel);
    },
  };
}
