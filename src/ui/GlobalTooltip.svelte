<!--
  Infobulle globale : remplace les infobulles natives (`title="…"`), dont le délai (~1 s) est
  imposé par le système. Délégation d'événements sur le document → aucun changement requis sur
  les `title=` existants (aucune migration vers une action `use:tip` nécessaire).
  Les boutons « icône seule » (aucun texte visible) qui n'ont qu'un `aria-label` obtiennent aussi
  une infobulle, sans toucher à leurs attributs.
  - Survol : l'infobulle apparaît après SHOW_DELAY ms ; si une infobulle vient d'être affichée,
    la suivante est immédiate (on balaie une barre d'icônes sans attendre à chaque fois).
  - Pendant le survol, `title` est mis de côté (`data-tip`) pour supprimer l'infobulle native,
    puis restauré à la sortie.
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

  const SHOW_DELAY = 150;   // ms avant la 1re infobulle
  const WARM_WINDOW = 500;  // ms pendant lesquelles la suivante s'affiche sans délai
  const MARGIN = 8;         // marge min. avec le bord de la fenêtre
  const GAP = 8;            // écart avec l'élément survolé

  let text = $state("");
  let visible = $state(false);
  let x = $state(0);
  let y = $state(0);
  let tipEl = $state<HTMLDivElement | null>(null);

  let current: HTMLElement | null = null;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let lastHiddenAt = 0;
  // Élément dont l'infobulle a été fermée par un clic / une touche / un scroll : pas de réaffichage
  // tant que la souris ne l'a pas quitté (sinon le moindre mouvement la ferait revenir).
  let dismissed: HTMLElement | null = null;

  /** Texte d'infobulle d'un élément : `title`, `data-tip`, ou `aria-label` d'un bouton sans texte visible. */
  function tipText(el: HTMLElement): string {
    const t = el.getAttribute("title") ?? el.getAttribute("data-tip");
    if (t !== null) return t;
    if (el instanceof HTMLButtonElement && !(el.textContent ?? "").trim()) return el.getAttribute("aria-label") ?? "";
    return "";
  }

  /** Premier ancêtre (ou l'élément lui-même) qui porte une infobulle. */
  function findTipEl(node: Element | null): HTMLElement | null {
    for (let el = node; el; el = el.parentElement) {
      if (el instanceof HTMLElement && tipText(el).trim()) return el;
    }
    return null;
  }

  function restore(el: HTMLElement | null) {
    if (!el) return;
    const t = el.getAttribute("data-tip");
    if (t !== null) {
      if (!el.hasAttribute("title")) el.setAttribute("title", t);
      el.removeAttribute("data-tip");
    }
  }

  function hide() {
    clearTimeout(showTimer);
    if (visible) lastHiddenAt = Date.now();
    visible = false;
    restore(current);
    current = null;
  }

  function dismiss() {
    dismissed = current;
    hide();
  }

  async function place(el: HTMLElement) {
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
    const el = findTipEl(under);
    if (el === current || el === dismissed) return;
    if (!el) { dismissed = null; if (current) hide(); return; }
    show(el);
  }

  function onOver(e: MouseEvent) {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const el = findTipEl(target);
    if (el) show(el);
  }

  /** Met le titre natif de côté pour éviter la double infobulle au survol (inutile pour un simple aria-label). */
  function stashTitle(el: HTMLElement) {
    const t = el.getAttribute("title");
    if (t === null) return;
    el.setAttribute("data-tip", t);
    el.removeAttribute("title");
  }

  /** `byFocus` : ouverte par le focus clavier, le `title` reste en place (nom accessible, voir l'en-tête). */
  function show(el: HTMLElement, byFocus = false) {
    // Déjà affichée par le focus, puis survolée : on écarte maintenant le titre natif.
    if (el === current) { if (!byFocus) stashTitle(el); return; }
    if (el === dismissed) return;
    dismissed = null;
    hide();
    const t = tipText(el);
    if (!t.trim()) return;
    if (!byFocus) stashTitle(el);
    current = el;
    text = t;
    const warm = Date.now() - lastHiddenAt < WARM_WINDOW;
    showTimer = setTimeout(() => { if (current === el) place(el); }, warm ? 0 : SHOW_DELAY);
  }

  function onOut(e: MouseEvent) {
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
    if (el) show(el, true);
  }

  function onFocusOut(e: FocusEvent) {
    if (!current) return;
    const to = e.relatedTarget;
    if (to instanceof Node && current.contains(to)) return;
    // Encore sous la souris : le survol garde la main.
    if (current.matches(":hover")) return;
    hide();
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
    return () => {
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
