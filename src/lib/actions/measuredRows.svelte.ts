// measuredRows.svelte.ts — virtualisation d'une liste dont les lignes n'ont pas toutes la même hauteur (revue de
// lancement : avertissements, pistes sur deux lignes, disposition étroite). Chaque ligne montée mesure sa hauteur
// ({@attach rows.row(clé)}) ; les autres comptent pour la moyenne des lignes déjà mesurées. Le composant ne monte que
// `rows.win.start … rows.win.end` et pose deux blocs vides de hauteur `padTop` / `padBottom`.
// L'ancrage de défilement du navigateur reste actif : il compense l'écart entre hauteur supposée et hauteur réelle.

import { computeItemWindow, scrollTargetForSpan, type RowWindow } from "#lib/fileTable/virtualWindow";

/** Une ligne de la revue compte une soixantaine d'éléments : on fenêtre bien plus tôt que la file. */
export const MEASURED_MIN = 40;
export const MEASURED_OVERSCAN = 8;
/** Hauteurs supposées avant la première mesure. */
const FALLBACK_ROW_H = 48;
const FALLBACK_VIEW_H = 1000;

/** Haut de chaque ligne (et hauteur totale en dernier) ; une ligne jamais montée prend la hauteur moyenne. */
export function measuredOffsets(keys: readonly string[], heights: ReadonlyMap<string, number>, fallback = FALLBACK_ROW_H): number[] {
  let sum = 0;
  let known = 0;
  for (const k of keys) {
    const h = heights.get(k);
    if (h !== undefined) { sum += h; known++; }
  }
  const avg = known > 0 ? sum / known : fallback;
  const out = new Array<number>(keys.length + 1);
  out[0] = 0;
  keys.forEach((k, i) => { out[i + 1] = out[i] + (heights.get(k) ?? avg); });
  return out;
}

export class MeasuredRows {
  #keys: () => readonly string[];
  #scroller: HTMLElement | null = null;
  #list: HTMLElement | null = null;
  #width = 0;
  #heights = $state.raw<ReadonlyMap<string, number>>(new Map());
  #pending = new Map<string, number>();
  #frame = 0;
  #measureFrame = 0;
  #scrollTop = $state(0);
  #viewH = $state(0);
  /** Début des lignes dans le bloc qui défile (réglages et points d'attention sont au-dessus). */
  #listTop = $state(0);
  #offsets = $derived.by(() => measuredOffsets(this.#keys(), this.#heights));
  #win = $derived.by(() =>
    computeItemWindow(this.#offsets, this.#scrollTop - this.#listTop, this.#viewH || FALLBACK_VIEW_H, MEASURED_MIN, MEASURED_OVERSCAN));

  constructor(keys: () => readonly string[]) {
    this.#keys = keys;
  }

  get win(): RowWindow { return this.#win; }

  #measure = () => {
    const el = this.#scroller;
    if (!el) return;
    this.#viewH = el.clientHeight;
    this.#scrollTop = el.scrollTop;
    if (this.#list) this.#listTop = this.#list.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    // Autre largeur, autre disposition : les hauteurs des lignes non montées ne valent plus rien.
    if (el.clientWidth !== this.#width) {
      if (this.#width > 0) this.#heights = new Map();
      this.#width = el.clientWidth;
    }
  };

  /** Bloc qui défile. */
  scroller = (el: HTMLElement) => {
    this.#scroller = el;
    const onScroll = () => { this.#scrollTop = el.scrollTop; };
    el.addEventListener("scroll", onScroll, { passive: true });
    // À l'image suivante : la mesure change les lignes montées, donc des tailles observées dans le même passage.
    const later = () => { this.#measureFrame ||= requestAnimationFrame(() => { this.#measureFrame = 0; this.#measure(); }); };
    const ro = new ResizeObserver(later);
    ro.observe(el);
    // Ce qui est au-dessus des lignes change de hauteur (point d'attention ajouté ou réglé) : la liste se décale.
    for (const child of el.children) ro.observe(child);
    const mo = new MutationObserver(() => { for (const child of el.children) ro.observe(child); this.#measure(); });
    mo.observe(el, { childList: true });
    this.#measure();
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro.disconnect();
      mo.disconnect();
      cancelAnimationFrame(this.#frame);
      cancelAnimationFrame(this.#measureFrame);
      this.#frame = this.#measureFrame = 0;
      this.#scroller = null;
    };
  };

  /** Tableau qui contient les lignes. */
  list = (el: HTMLElement) => {
    this.#list = el;
    this.#measure();
    return () => { this.#list = null; };
  };

  /** Ligne montée : sa hauteur est suivie. */
  row = (key: string) => (el: HTMLElement) => {
    const ro = new ResizeObserver(() => {
      const h = el.offsetHeight;
      if (h <= 0 || this.#heights.get(key) === h) return;
      this.#pending.set(key, h);
      this.#frame ||= requestAnimationFrame(() => {
        this.#frame = 0;
        this.#heights = new Map([...this.#heights, ...this.#pending]);
        this.#pending.clear();
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  };

  /** Amène la ligne en vue, même si elle n'est pas montée. `stickyH` : en-tête collant. */
  scrollTo(key: string, stickyH = 0) {
    const i = this.#keys().indexOf(key);
    const el = this.#scroller;
    if (i < 0 || !el) return;
    this.#measure(); // un lot court à côté d'un panneau plus haut : la liste a pu se décaler sans que le bloc change de taille
    const top = scrollTargetForSpan(this.#listTop + this.#offsets[i], this.#offsets[i + 1] - this.#offsets[i],
      { scrollTop: el.scrollTop, clientHeight: el.clientHeight, stickyH });
    if (top === null) return;
    el.scrollTop = top;
    this.#scrollTop = el.scrollTop;
  }
}
