// slideIndicator.ts — action Svelte : un seul trait d'accent par rail, qui glisse vers l'entrée active (comme
// l'indicateur des onglets et le curseur des contrôles segmentés). Posée sur le conteneur du rail ; l'entrée active est
// repérée par `selector` (classe d'état déjà posée par le composant). Le trait est un <span> créé ici, stylé par le
// composant via sa classe (`className`) : position verticale et hauteur seulement, calculées depuis l'entrée active.
//   · premier placement, entrée qui apparaît après aucune : sans transition ;
//   · aucune entrée active : trait masqué ;
//   · durée et coupures (niveau Réduit / Aucun) : CSS du composant (`--dur-move`, data-motion).
// Suit les changements de classe (MutationObserver) et de taille (ResizeObserver) du rail.

export interface SlideIndicatorOptions {
  /** Sélecteur de l'entrée active, relatif au conteneur. */
  selector: string;
  /** Classe du trait (stylée par le composant). */
  className: string;
  /** Retrait haut / bas du trait par rapport à l'entrée active (px). */
  inset?: number;
}

export function slideIndicator(node: HTMLElement, opts: SlideIndicatorOptions) {
  let o = opts;
  const ind = document.createElement("span");
  ind.className = o.className;
  ind.setAttribute("aria-hidden", "true");
  node.appendChild(ind);
  let shown = false;

  function place() {
    const on = node.querySelector<HTMLElement>(o.selector);
    if (!on || on.offsetHeight === 0) {
      ind.style.opacity = "0";
      shown = false;
      return;
    }
    const top = on.getBoundingClientRect().top - node.getBoundingClientRect().top + node.scrollTop;
    const inset = o.inset ?? 0;
    // Première apparition : on se place sans glisser (transition coupée le temps d'une image).
    if (!shown) ind.style.transition = "none";
    ind.style.transform = `translateY(${Math.round(top + inset)}px)`;
    ind.style.height = `${Math.max(0, on.offsetHeight - inset * 2)}px`;
    ind.style.opacity = "1";
    if (!shown) {
      void ind.offsetHeight;
      ind.style.transition = "";
      shown = true;
    }
  }

  const mo = new MutationObserver(() => place());
  mo.observe(node, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  const ro = new ResizeObserver(() => place());
  ro.observe(node);
  place();

  return {
    update(next: SlideIndicatorOptions) {
      o = next;
      ind.className = o.className;
      place();
    },
    destroy() {
      mo.disconnect();
      ro.disconnect();
      ind.remove();
    },
  };
}
