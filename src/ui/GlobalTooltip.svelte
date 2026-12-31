<!--
  Infobulle globale : remplace les infobulles natives (`title="…"`), dont le délai (~1 s) est
  imposé par le système. Délégation d'événements sur le document → aucun changement requis sur
  les `title=` existants (aucune migration vers une action `use:tip` nécessaire).
  Les boutons « icône seule » (aucun texte visible) qui n'ont qu'un `aria-label` obtiennent aussi
  une infobulle, sans toucher à leurs attributs.
  - Survol : l'infobulle apparaît après SHOW_DELAY ms ; si une infobulle vient d'être affichée,
    la suivante est immédiate (on balaie une barre d'icônes sans attendre à chaque fois).
  - Tant que la souris est sur un élément, son `title` ET ceux de ses ancêtres sont mis de côté (#lib/titleStash) :
    sinon l'infobulle native d'un ancêtre s'afficherait en plus, ou celle de l'élément après un clic. Un `title` que
    l'app change pendant le survol est écarté aussi, et le texte affiché suit.
  - `data-tip` : même infobulle pour un élément SVG (barre de graphique), où l'attribut `title` n'existe pas et où une
    balise `<title>` afficherait l'infobulle native.
  - Position : sous l'élément, ou à côté si un ancêtre porte `data-tip-side="right|left"` (rails d'icônes).
  - Focus clavier (`:focus-visible`, donc pas au clic) : même infobulle, pour que le nom des boutons « icône seule »
    se voie aussi au clavier. Le `title` est alors laissé en place : il sert de nom accessible au lecteur d'écran au
    moment où le focus arrive, et Chromium n'affiche pas d'infobulle native au focus. Pas d'infobulle sur un champ de
    saisie (elle masquerait ce qu'on tape et les suggestions).
  - Masquée au clic, au scroll, à la frappe et à la sortie de l'élément (perte du focus pour le clavier).
  - Masquée aussi si l'élément survolé disparaît du DOM (changement d'écran, ligne retirée) : aucun
    `mouseout` n'est émis dans ce cas, d'où une vérification périodique tant qu'elle est visible.
-->
<script lang="ts">
  import { onMount, tick } from "svelte";
  import { createTitleStash } from "#lib/titleStash";

  const SHOW_DELAY = 150;   // ms avant la 1re infobulle
  const WARM_WINDOW = 500;  // ms pendant lesquelles la suivante s'affiche sans délai
  const MARGIN = 8;         // marge min. avec le bord de la fenêtre
  const GAP = 8;            // écart avec l'élément survolé

  let text = $state("");
  let visible = $state(false);
  let x = $state(0);
  let y = $state(0);
  let tipEl = $state<HTMLDivElement | null>(null);

  const stash = createTitleStash<Element>();
  let current: Element | null = null;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let lastHiddenAt = 0;
  // Élément dont l'infobulle a été fermée par un clic / une touche / un scroll : pas de réaffichage
  // tant que la souris ne l'a pas quitté (sinon le moindre mouvement la ferait revenir).
  let dismissed: Element | null = null;

  /** Texte d'infobulle d'un élément : `title`, `data-tip`, ou `aria-label` d'un bouton sans texte visible. */
  function tipText(el: Element): string {
    const t = stash.titleOf(el) ?? el.getAttribute("data-tip");
    if (t !== null) return t;
    if (el instanceof HTMLButtonElement && !(el.textContent ?? "").trim()) return el.getAttribute("aria-label") ?? "";
    return "";
  }

  /** Premier ancêtre (ou l'élément lui-même) qui porte une infobulle. */
  function findTipEl(node: Element | null): Element | null {
    for (let el = node; el; el = el.parentElement) {
      if (tipText(el).trim()) return el;
    }
    return null;
  }

  function hide() {
    clearTimeout(showTimer);
    if (visible) lastHiddenAt = Date.now();
    visible = false;
    current = null;
  }

  function dismiss() {
    dismissed = current;
    hide();
  }

  async function place(el: Element) {
    // Le texte est déjà posé : on attend le rendu, on mesure (l'élément est masqué mais a une
    // taille), on positionne, PUIS on affiche → pas d'éclair à l'ancienne position.
    await tick();
    if (current !== el || !tipEl) return;
    const r = el.getBoundingClientRect();
    const tw = tipEl.offsetWidth;
    const th = tipEl.offsetHeight;
    // Côté imposé par un conteneur (`data-tip-side="right|left"`, ex. rails d'icônes verticaux) : l'infobulle se
    // pose à côté, centrée verticalement, au lieu de recouvrir l'élément suivant de la colonne. Sinon : dessous.
    const side = el.closest<HTMLElement>("[data-tip-side]")?.dataset.tipSide;
    const sideLeft = side === "right" ? r.right + GAP : side === "left" ? r.left - GAP - tw : null;
    if (sideLeft !== null && sideLeft >= MARGIN && sideLeft + tw <= window.innerWidth - MARGIN) {
      x = sideLeft;
      y = Math.max(MARGIN, Math.min(r.top + r.height / 2 - th / 2, window.innerHeight - th - MARGIN));
    } else {
      let left = r.left + r.width / 2 - tw / 2;
      left = Math.max(MARGIN, Math.min(left, window.innerWidth - tw - MARGIN));
      let top = r.bottom + GAP;
      if (top + th > window.innerHeight - MARGIN) top = Math.max(MARGIN, r.top - th - GAP);
      x = left;
      y = top;
    }
    await tick();
    if (current === el) visible = true;
  }

  /** Les éléments `disabled` ne reçoivent pas d'événements souris : on retrouve la cible par position. */
  function onMove(e: MouseEvent) {
    const under = document.elementFromPoint(e.clientX, e.clientY);
    stash.hover(under);
    const el = findTipEl(under);
    if (el === current || el === dismissed) return;
    if (!el) { dismissed = null; if (current) hide(); return; }
    show(el);
  }

  function onOver(e: MouseEvent) {
    const target = e.target;
    if (!(target instanceof Element)) return;
    stash.hover(target);
    const el = findTipEl(target);
    if (el) show(el);
  }

  function show(el: Element) {
    if (el === current || el === dismissed) return;
    dismissed = null;
    hide();
    const t = tipText(el);
    if (!t.trim()) return;
    current = el;
    text = t;
    const warm = Date.now() - lastHiddenAt < WARM_WINDOW;
    showTimer = setTimeout(() => { if (current === el) place(el); }, warm ? 0 : SHOW_DELAY);
  }

  /** L'app a changé un `title` : l'écarter s'il est sous la souris, et suivre le nouveau texte. */
  function onTitleChange() {
    stash.refresh();
    if (!current) return;
    const t = tipText(current);
    if (!t.trim()) hide();
    else if (t !== text) { text = t; if (visible) void place(current); }
  }

  function onOut(e: MouseEvent) {
    // Sortie de la fenêtre (sinon le `mouseover` suivant s'en charge).
    if (!(e.relatedTarget instanceof Node)) stash.hover(null);
    if (dismissed && !(e.relatedTarget instanceof Node && dismissed.contains(e.relatedTarget))) dismissed = null;
    if (!current) return;
    const to = e.relatedTarget;
    if (to instanceof Node && current.contains(to)) return;
    hide();
  }

  /** Champ de saisie : pas d'infobulle au focus. */
  function isTextEntry(el: Element): boolean {
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
    if (el instanceof HTMLInputElement) return !["checkbox", "radio", "range", "button", "submit", "reset", "color", "file"].includes(el.type);
    return el instanceof HTMLElement && el.isContentEditable;
  }

  function onFocusIn(e: FocusEvent) {
    const target = e.target;
    if (!(target instanceof HTMLElement) || isTextEntry(target)) return;
    // Focus à la souris (clic) : rien, le survol s'en charge déjà.
    if (!target.matches(":focus-visible")) return;
    const el = findTipEl(target);
    if (el) show(el);
  }

  function onFocusOut(e: FocusEvent) {
    if (!current) return;
    const to = e.relatedTarget;
    if (to instanceof Node && current.contains(to)) return;
    // Encore sous la souris : le survol garde la main.
    if (current.matches(":hover")) return;
    // Un élément retiré de la page perd le focus PENDANT le rendu de Svelte, où changer un état est interdit : juste après.
    const left = current;
    queueMicrotask(() => { if (current === left) hide(); });
  }

  // L'élément survolé a été retiré du DOM sans que la souris bouge : plus rien ne masquerait l'infobulle.
  $effect(() => {
    if (!visible) return;
    const id = setInterval(() => { if (current && !current.isConnected) hide(); }, 250);
    return () => clearInterval(id);
  });

  onMount(() => {
    document.addEventListener("mouseover", onOver, true);
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("mouseout", onOut, true);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("click", dismiss, true);
    document.addEventListener("keydown", dismiss, true);
    document.addEventListener("scroll", dismiss, true);
    window.addEventListener("blur", hide);
    const titles = new MutationObserver(onTitleChange);
    titles.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["title"] });
    return () => {
      titles.disconnect();
      stash.hover(null);
      document.removeEventListener("mouseover", onOver, true);
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("mouseout", onOut, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("click", dismiss, true);
      document.removeEventListener("keydown", dismiss, true);
      document.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("blur", hide);
      hide();
    };
  });
</script>

<div
  bind:this={tipEl}
  class="g-tip"
  class:g-tip--on={visible}
  style="left: {x}px; top: {y}px;"
  role="tooltip"
  aria-hidden="true"
>{text}</div>

<style>
  .g-tip {
    position: fixed;
    z-index: 10000;
    max-width: 320px;
    padding: var(--sp-2) var(--sp-4);
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border2);  /* surface élevée : même filet que les menus et les fenêtres */
    background: var(--color-layer-3);
    color: var(--color-text);
    box-shadow: var(--sh-tooltip);
    font-size: var(--fs-xs);
    line-height: 1.4;
    white-space: pre-line;   /* respecte les \n des infobulles existantes */
    overflow-wrap: anywhere;
    pointer-events: none;
    opacity: 0;
    visibility: hidden;
  }
  .g-tip--on {
    visibility: visible;
    opacity: 1;
    transition: opacity calc(0.08s * var(--motion-scale, 1)) ease-out;
  }
</style>
