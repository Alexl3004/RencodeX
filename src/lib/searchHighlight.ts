// searchHighlight.ts — après navigation depuis une recherche : retrouve la
// ligne par son texte, scrolle jusqu'à elle et la surligne (classe `settings-hit`,
// définie dans app.css). Partagé par Paramètres, Encodage et Renommage.

import { norm } from "./stores/prefs/settingsIndex";
import { hitDurationMs, hitStyle, scrollBehavior } from "./motion";

/** Premier élément dont le texte commence par `text` (accents/casse ignorés). */
export function findByText(root: HTMLElement, text: string): HTMLElement | null {
  const needle = norm(text);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = norm((n.nodeValue ?? "").trim());
    if (t && t.startsWith(needle)) return n.parentElement;
  }
  return null;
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
  el.scrollIntoView({ block: "center", behavior: scrollBehavior() });
  // Style « Aucun » (Paramètres › Animations) : on se contente de scroller.
  if (hitStyle() === "none") return;
  el.classList.add("settings-hit");
  setTimeout(() => el.classList.remove("settings-hit"), hitDurationMs());
}