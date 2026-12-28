// titleStash.ts — met de côté les `title` sous la souris, pour que l'infobulle native ne double pas GlobalTooltip.
//
// Le navigateur affiche le `title` du plus proche ancêtre qui en a un : écarter celui de l'élément survolé ne suffit
// donc pas, celui de la ligne ou du panneau qui le contient prendrait le relais. On écarte toute la chaîne, et on la
// garde écartée tant que la souris est dessus (y compris après un clic, qui ferme seulement l'infobulle de l'app).
// Ne dépend que de l'interface ci-dessous : testable sans navigateur.

export interface TitleHost {
  readonly parentElement: TitleHost | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  hasAttribute(name: string): boolean;
}

export function createTitleStash<T extends TitleHost>() {
  const stash = new Map<T, string>();
  /** Élément sous la souris (`null` : aucun). */
  let hovered: T | null = null;

  function chainOf(el: T | null): Set<TitleHost> {
    const chain = new Set<TitleHost>();
    for (let e: TitleHost | null = el; e; e = e.parentElement) chain.add(e);
    return chain;
  }

  return {
    /** La souris est sur `el` : écarte les `title` de sa chaîne, rend ceux qu'elle a quittés. */
    hover(el: T | null) {
      hovered = el;
      const chain = chainOf(el);
      for (const [e, title] of stash) {
        if (chain.has(e)) continue;
        // Un `title` reposé entre-temps par l'app est plus récent : on ne l'écrase pas.
        if (!e.hasAttribute("title")) e.setAttribute("title", title);
        stash.delete(e);
      }
      for (const e of chain) {
        const title = e.getAttribute("title");
        // `title=""` est laissé : il n'affiche rien et bloque déjà l'infobulle native.
        if (!title?.trim()) continue;
        stash.set(e as T, title);
        e.removeAttribute("title");
      }
    },
    /** L'app a changé un `title` : à écarter de nouveau si l'élément est sous la souris. */
    refresh() { if (hovered) this.hover(hovered); },
    /** `title` d'un élément, écarté ou non. */
    titleOf(el: T): string | null { return el.getAttribute("title") ?? stash.get(el) ?? null; },
  };
}
