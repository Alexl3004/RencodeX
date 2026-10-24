// searchHighlight.ts — après navigation depuis une recherche : retrouve la
// ligne par son texte, scrolle jusqu'à elle et la surligne (classe `settings-hit`,
// définie dans app.css). Partagé par Paramètres, Encodage et Renommage.

import { norm } from "./stores/prefs/settingsIndex";
import { hitDurationMs, hitStyle, motionMs, scrollBehavior } from "./motion";
import { canTakeFocus } from "./focusPolicy";
import { REVEAL_TAB_EVENT } from "./ui/tabsModel";

/** Premier élément dont le texte commence par `text` (accents/casse ignorés). */
export function findByText(root: HTMLElement, text: string): HTMLElement | null {
  const needle = norm(text);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    // Les libellés d'onglets ne sont jamais une cible : « Format » doit mener à la ligne, pas à l'onglet du même nom.
    if (n.parentElement?.closest('[role="tablist"]')) continue;
    const t = norm((n.nodeValue ?? "").trim());
    if (t && t.startsWith(needle)) return n.parentElement;
  }
  return null;
}

export interface RevealOptions {
  /** Alignement vertical du scroll (défaut : centre). */
  block?: ScrollLogicalPosition;
  /** Élément à focaliser après le scroll — seulement si l'utilisateur ne tape pas ailleurs. */
  focus?: HTMLElement | null;
}

/**
 * Déplie les groupes repliables (<details>) qui contiennent `el` : un élément replié n'a pas de boîte,
 * `scrollIntoView` n'aurait aucun effet (ex. Paramètres › Apparence › Animations › Réglages par famille).
 */
function openAncestorDetails(el: HTMLElement): void {
  for (let d = el.closest?.("details") ?? null; d; d = d.parentElement?.closest("details") ?? null) {
    if (!d.open) d.open = true;
  }
}

/**
 * Active les onglets internes (base/TabView) dont un panneau CACHÉ contient `el` : un panneau caché n'a pas de boîte,
 * `scrollIntoView` n'aurait aucun effet. TabView écoute REVEAL_TAB_EVENT et bascule de façon synchrone.
 */
export function openAncestorTabs(el: HTMLElement): void {
  for (let p = el.closest?.<HTMLElement>("[data-tab-panel]") ?? null; p; p = p.parentElement?.closest<HTMLElement>("[data-tab-panel]") ?? null) {
    if (p.hidden) p.dispatchEvent(new CustomEvent(REVEAL_TAB_EVENT));
  }
}

/**
 * Scrolle jusqu'à `el` puis le surligne brièvement (classe `settings-hit`).
 * Respecte Paramètres › Apparence › Animations : défilement instantané si les animations sont coupées
 * (niveau « Aucun » ou Windows en mouvement réduit) ou si le défilement fluide est désactivé ;
 * style « Aucun » = scroll sans surlignage ; durée = `hitDurationMs()`.
 */
export function revealElement(el: HTMLElement, opts: RevealOptions = {}): void {
  openAncestorTabs(el);
  openAncestorDetails(el);
  const behavior: ScrollBehavior = motionMs(1) === 0 ? "auto" : scrollBehavior();
  el.scrollIntoView({ block: opts.block ?? "center", behavior });

  const active = typeof document !== "undefined" ? document.activeElement : null;
  if (opts.focus && canTakeFocus(active as HTMLElement | null, opts.focus)) {
    opts.focus.focus({ preventScroll: true });
  }

  // Style « Aucun » (Paramètres › Apparence › Animations) : on se contente de scroller.
  if (hitStyle() === "none") return;
  // Relance l'animation si l'élément est déjà surligné.
  el.classList.remove("settings-hit");
  void el.offsetWidth;
  el.classList.add("settings-hit");
  setTimeout(() => el.classList.remove("settings-hit"), hitDurationMs());
}

/**
 * Surligne `text` dans le premier `root` fourni par `getRoot`. Contenu pas
 * encore monté (onglet qui charge ses données) : on retente quelques fois.
 */
export function highlight(getRoot: () => HTMLElement | null | undefined, text: string, retries = 3) {
  const root = getRoot();
  const el = root ? findByText(root, text) : null;
  if (!el) {
    if (retries > 0) setTimeout(() => highlight(getRoot, text, retries - 1), 120);
    return;
  }
  revealElement(el);
}


/** Zone de contenu où chercher une ancre (exclut sidebar et champ de recherche) : posée par chaque page. */
export const ANCHOR_ROOT_SELECTOR = "[data-anchor-root]";

/** Remet en haut tout bloc défilant de la fenêtre (respecte le mouvement réduit / le défilement fluide). */
export function scrollWindowToTop(host: HTMLElement): void {
  const behavior: ScrollBehavior = motionMs(1) === 0 ? "auto" : scrollBehavior();
  for (const el of host.querySelectorAll<HTMLElement>("*")) {
    if (el.scrollTop > 0) el.scrollTo({ top: 0, behavior });
  }
}

/**
 * Positionne une fenêtre d'outil sur une destination de la palette « Aller à » :
 *  - `anchor` présent → scroll + surlignage de la ligne (`highlight` : mêmes réglages d'animation que la recherche,
 *    contenu pas encore chargé → quelques nouvelles tentatives) ;
 *  - `anchor` absent → haut de la fenêtre.
 */
export function goToAnchor(host: HTMLElement, anchor: string | undefined, retries = 8): void {
  if (!anchor) { scrollWindowToTop(host); return; }
  highlight(() => host.querySelector<HTMLElement>(ANCHOR_ROOT_SELECTOR), anchor, retries);
}
