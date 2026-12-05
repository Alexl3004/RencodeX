// virtualRows.svelte.ts — virtualisation des longs tableaux du tableau de bord (historiques).
// Le bloc qui défile (.spg-scroll) est suivi par une attache ({@attach rows.attach}) : position de défilement,
// hauteur visible et pas réel d'une ligne (mesuré entre deux lignes, il change avec le mode dense, la ligne de
// détails ou le zoom). Le calcul de la fenêtre reprend celui de la file (`computeWindow`, même seuil, même marge).
// Le composant ne monte que `rows.win.start … rows.win.end` et pose deux lignes `.dt-pad` (voir app.css) de
// hauteur `padTop` / `padBottom` pour garder la barre de défilement juste.

import { computeWindow, type RowWindow } from "#lib/fileTable/virtualWindow";

/** Pas de ligne supposé avant la première mesure : `.dt td` fait 36 px + 1 px de filet. */
export const FALLBACK_ROW_H = 37;
/** Hauteur visible supposée avant la première mesure (une fenêtre maximisée en 1080p). */
export const FALLBACK_VIEW_H = 1000;

/**
 * Fenêtre de lignes à monter. Tant que rien n'est mesuré, les valeurs de repli évitent de tout monter d'un coup
 * au premier rendu (ce qui annulerait l'intérêt de la virtualisation).
 */
export function tableWindow(total: number, scrollTop: number, viewH: number, rowH: number): RowWindow {
  return computeWindow({
    total,
    scrollTop: Math.max(0, scrollTop),
    viewH: viewH > 0 ? viewH : FALLBACK_VIEW_H,
    rowH: rowH > 0 ? rowH : FALLBACK_ROW_H,
  });
}

/** Pas entre deux lignes consécutives (haut à haut), ou null s'il n'y en a pas deux. */
export function measureStride(rows: ArrayLike<{ getBoundingClientRect(): { top: number } }>): number | null {
  if (rows.length < 2) return null;
  const d = rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().top;
  return d > 0 ? d : null;
}

export class VirtualRows {
  #count: () => number;
  #el: HTMLElement | null = null;
  scrollTop = $state(0);
  viewH = $state(0);
  rowH = $state(0);

  /** `count` : nombre total de lignes (après filtre et tri). */
  constructor(count: () => number) {
    this.#count = count;
  }

  /** Fenêtre courante (calcul de quelques opérations, refait à chaque lecture). */
  get win(): RowWindow {
    return tableWindow(this.#count(), this.scrollTop, this.viewH, this.rowH);
  }

  /** Attache sur le bloc qui défile, autour du `<table>`. */
  attach = (el: HTMLElement) => {
    this.#el = el;
    el.classList.add("dt-virtual"); // sans ancrage de défilement (voir app.css)
    const measure = () => {
      this.viewH = el.clientHeight;
      this.scrollTop = el.scrollTop;
      const stride = measureStride(el.querySelectorAll("tbody > tr[aria-rowindex]"));
      if (stride !== null && Math.abs(stride - this.rowH) > 0.5) this.rowH = stride;
    };
    const onScroll = () => { this.scrollTop = el.scrollTop; };
    el.addEventListener("scroll", onScroll, { passive: true });
    // Le bloc (taille de la page) et le corps du tableau (hauteur des lignes : densité, ligne de détails) :
    // tout changement de l'un ou de l'autre refait la mesure.
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const body = el.querySelector("tbody");
    if (body) ro.observe(body);
    measure();
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro.disconnect();
      el.classList.remove("dt-virtual");
      this.#el = null;
    };
  };

  /** Ramène le tableau en haut (changement de tri ou de filtre). */
  toTop() {
    if (this.#el) this.#el.scrollTop = 0;
    this.scrollTop = 0;
  }
}
