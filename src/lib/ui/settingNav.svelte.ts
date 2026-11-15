// settingNav.svelte.ts — navigation interne d'une page de réglages (SettingPage `nav`).
//
// La page fournit un contexte ; chaque <SettingGroup> de la page s'y inscrit tout seul (titre = libellé de la
// navigation) et n'est affiché que s'il est la section choisie. Les sections restent TOUTES montées (les inactives sont
// `hidden`) : une saisie en cours survit au changement de section, et la recherche / la palette « Aller à » retrouvent
// une ligne même dans une section cachée (`revealElement` envoie REVEAL_TAB_EVENT au panneau, qui se sélectionne).
// Uniquement de l'affichage : aucune donnée de réglage ne passe par ici.

import { flushSync, getContext, hasContext, setContext } from "svelte";
import { REVEAL_TAB_EVENT } from "./tabsModel";

const NAV_KEY = Symbol("setting-nav");

export interface NavEntry {
  readonly uid: number;
  readonly title: string;
  el: HTMLElement | null;
}

/** Dernière section ouverte par page (rang dans la navigation), le temps de la session. */
const lastByPage = new Map<string, number>();
let seq = 0;

export class SettingNav {
  entries = $state.raw<NavEntry[]>([]);
  #picked = $state(0);
  readonly #page: string;
  readonly #showAll: () => boolean;
  /** Page continue (SettingPage `nav="anchors"`) : toutes les sections visibles, la navigation fait défiler jusqu'à
   *  la section et suit le défilement (`spy`). */
  readonly scroll: boolean;

  constructor(page: string, showAll: () => boolean, scroll = false) {
    this.#page = page;
    this.#showAll = showAll;
    this.scroll = scroll;
    this.#picked = scroll ? 0 : (lastByPage.get(page) ?? 0);
  }

  /** Section affichée : celle choisie si elle existe encore, sinon la première. */
  get active(): NavEntry | undefined {
    return this.entries[this.#picked] ?? this.entries[0];
  }

  /** Filtre actif (Raccourcis) : toutes les sections sont visibles. */
  get showAll(): boolean {
    return this.scroll || this.#showAll();
  }

  isVisible(e: NavEntry): boolean {
    return this.showAll || this.active === e;
  }

  select(e: NavEntry): void {
    const i = this.entries.indexOf(e);
    if (i < 0) return;
    this.#picked = i;
    if (!this.scroll) { lastByPage.set(this.#page, i); return; }
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    e.el?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  }

  /** Page continue : section repérée au défilement (sans faire défiler). */
  spy(e: NavEntry): void {
    const i = this.entries.indexOf(e);
    if (i >= 0) this.#picked = i;
  }

  add(e: NavEntry): void {
    // Ordre de la navigation = ordre du document (une section montée plus tard sous un {#if} garde sa place).
    const list = [...this.entries, e];
    list.sort((a, b) => (a.el && b.el && a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_PRECEDING ? 1 : -1));
    const current = this.active;
    this.entries = list;
    if (current) this.#picked = list.indexOf(current);
  }

  remove(e: NavEntry): void {
    const current = this.active;
    this.entries = this.entries.filter((x) => x !== e);
    const i = current ? this.entries.indexOf(current) : -1;
    this.#picked = i >= 0 ? i : 0;
  }
}

/** Fournit la navigation à la page (appelé par SettingPage `nav`). */
export function provideSettingNav(nav: SettingNav | null): void {
  setContext(NAV_KEY, nav);
}

/** Posé par une section de navigation pour ses descendants (le contexte NAV_KEY, lui, y est coupé). */
const IN_NAV_KEY = Symbol("setting-nav-inside");

/** Vrai dans une page à navigation, y compris dans une de ses sections : les blocs repliables s'y affichent dépliés
 *  (leur section est déjà un choix). */
export function inSettingNav(): boolean {
  if (hasContext(IN_NAV_KEY) && getContext<boolean>(IN_NAV_KEY)) return true;
  return hasContext(NAV_KEY) && getContext<SettingNav | null>(NAV_KEY) !== null;
}

/**
 * Inscrit le groupe courant comme section de la navigation de sa page (s'il y en a une) et coupe le contexte pour ses
 * enfants : un groupe imbriqué n'est pas une section de plus. `panel` est l'action à poser sur l'élément du groupe.
 */
export function useNavSection(title: () => string) {
  const nav = hasContext(NAV_KEY) ? getContext<SettingNav | null>(NAV_KEY) : null;
  provideSettingNav(null);
  if (nav) setContext(IN_NAV_KEY, true);
  const entry: NavEntry = { uid: ++seq, get title() { return title(); }, el: null };
  return {
    get inNav() { return nav !== null; },
    get hidden() { return nav !== null && !nav.isVisible(entry); },
    panel(node: HTMLElement) {
      if (!nav) return;
      entry.el = node;
      nav.add(entry);
      const reveal = () => { nav.select(entry); flushSync(); };
      node.addEventListener(REVEAL_TAB_EVENT, reveal);
      return { destroy() { node.removeEventListener(REVEAL_TAB_EVENT, reveal); nav.remove(entry); } };
    },
  };
}
