<!--
  Menu — surface commune des menus contextuels et popovers de type menu.
  Fournit : fond transparent qui capte le clic en dehors (ferme), position ancrée à (x, y) en
  restant dans la fenêtre, navigation clavier (↑ ↓ Début Fin, Échap, Tab neutralisé), sous-menu
  latéral optionnel (snippet `fly`) ancré à l'entrée `data-sub`, fermeture au redimensionnement,
  à la perte de focus et au défilement hors du menu.

  Usage :
    {#if menu}
      <Menu x={menu.x} y={menu.y} {onclose}>
        <MenuItem onclick={…}>…</MenuItem>
        <MenuSeparator />
      </Menu>
    {/if}
  Le composant est monté à l'ouverture et démonté à la fermeture (pas de prop `open`).

  Sous-sous-menu (2e niveau, optionnel) : `bind:sub2`, une entrée DU SOUS-MENU porte `sub="nom"` ; même clavier
  (→ / Entrée ouvre et entre, ← / Échap revient à l'entrée). Contenu dans le snippet `fly2`. Fermé d'office avec `sub`.

  Sous-menu : `bind:sub`, l'entrée parente porte `sub="nom"` ; → ou Entrée l'ouvre et y place le
  focus, ← ou Échap revient à l'entrée. Le contenu du sous-menu va dans le snippet `fly`.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import type { Snippet } from "svelte";

  interface Props {
    /** Point d'ancrage (coordonnées du clic). */
    x: number;
    y: number;
    onclose: () => void;
    /** Nom accessible du menu. */
    label?: string;
    /** Sous-menu ouvert (nom de l'entrée `sub` parente), `null` si aucun. */
    sub?: string | null;
    fly?: Snippet;
    flyLabel?: string;
    /** `menu` si le sous-menu ne contient que des entrées ; `group` s'il contient des contrôles (puces, listes…). */
    flyRole?: "menu" | "group";
    flyClass?: string;
    /** Marge verticale interne de 3 px (désactiver si le contenu gère la sienne). */
    padded?: boolean;
    flyPadded?: boolean;
    /** Sous-sous-menu ouvert (nom de l'entrée `sub` parente, située dans le sous-menu), `null` si aucun. */
    sub2?: string | null;
    fly2?: Snippet;
    fly2Label?: string;
    fly2Role?: "menu" | "group";
    /** Largeur fixe en px ; sinon entre 200 et 280 px selon le contenu. */
    width?: number;
    /** Focus à l'ouverture : la 1re entrée, ou le menu seul (aucune entrée mise en avant). */
    initialFocus?: "first" | "menu";
    class?: string;
    /** Ancre (x) = bord DROIT du menu au lieu du bord gauche : le menu s'ouvre vers la gauche (déclencheur en bord de fenêtre). */
    alignEnd?: boolean;
    children: Snippet;
  }

  let {
    x,
    y,
    onclose,
    label = "Menu contextuel",
    sub = $bindable(null),
    fly,
    flyLabel,
    flyRole = "group",
    flyClass = "",
    padded = true,
    flyPadded = true,
    sub2 = $bindable(null),
    fly2,
    fly2Label,
    fly2Role = "menu",
    width,
    initialFocus = "first",
    class: cls = "",
    alignEnd = false,
    children,
  }: Props = $props();

  // Monté sur <body> : un ancêtre transformé / rogné (panneau d'inspecteur animé, `overflow: auto`) ne peut
  // ni décaler le menu (position: fixed) ni faire apparaître une barre de défilement horizontale.
  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy() { node.remove(); } };
  }

  let menuEl = $state<HTMLDivElement | null>(null);
  let flyEl = $state<HTMLDivElement | null>(null);
  let fly2El = $state<HTMLDivElement | null>(null);
  let fly2FocusPending = false;
  let flyFocusPending = false;

  const MARGIN = 6;
  const GAP = 2;
  const ITEMS = '[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled]), [role="menuitemcheckbox"]:not([disabled])';
  const FLY_CONTROLS = "button:not([disabled]), select:not([disabled])";

  // ── Position : toujours dans la fenêtre ───────────────────────────────────
  // Mesure en offsetWidth/offsetHeight (indépendant d'une éventuelle transformation d'entrée).
  function reposition() {
    if (!menuEl) return;
    const w = menuEl.offsetWidth;
    const h = menuEl.offsetHeight; // déjà plafonné par max-height (CSS)
    let left = alignEnd ? x - w : x;
    let top = y;
    if (left + w + MARGIN > window.innerWidth) left = window.innerWidth - w - MARGIN;
    if (top + h + MARGIN > window.innerHeight) top = window.innerHeight - h - MARGIN;
    menuEl.style.left = `${Math.max(MARGIN, left)}px`;
    menuEl.style.top = `${Math.max(MARGIN, top)}px`;
    positionFly();
  }

  function triggerOf(name: string): HTMLElement | null {
    return menuEl?.querySelector<HTMLElement>(`[data-sub="${name}"]`) ?? null;
  }

  // Sous-menu : à droite du menu (à gauche sans place), aligné sur son entrée, toujours visible.
  function positionFly() {
    if (!menuEl || !flyEl || !sub) return;
    const trigger = triggerOf(sub);
    if (!trigger) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const mLeft = parseFloat(menuEl.style.left) || 0;
    const mW = menuEl.offsetWidth;
    const fw = flyEl.offsetWidth;
    const fh = flyEl.offsetHeight;
    const t = trigger.getBoundingClientRect();

    let left: number;
    if (mLeft + mW + GAP + fw + MARGIN <= vw) left = mLeft + mW + GAP;
    else if (mLeft - GAP - fw >= MARGIN) left = mLeft - GAP - fw;
    else left = Math.max(MARGIN, vw - fw - MARGIN); // fenêtre étroite : recouvre

    let top = t.top - 4;
    if (top + fh + MARGIN > vh) top = vh - fh - MARGIN;
    top = Math.max(MARGIN, top);

    flyEl.style.left = `${left}px`;
    flyEl.style.top = `${top}px`;
    flyEl.style.visibility = "";
  }

  // Sous-sous-menu : à droite du sous-menu (à gauche sans place), aligné sur son entrée, toujours visible.
  function positionFly2() {
    if (!flyEl || !fly2El || !sub2) return;
    const trigger = flyEl.querySelector<HTMLElement>(`[data-sub="${sub2}"]`);
    if (!trigger) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const f = flyEl.getBoundingClientRect();
    const fw = fly2El.offsetWidth;
    const fh = fly2El.offsetHeight;
    const t = trigger.getBoundingClientRect();

    let left: number;
    if (f.right + GAP + fw + MARGIN <= vw) left = f.right + GAP;
    else if (f.left - GAP - fw >= MARGIN) left = f.left - GAP - fw;
    else left = Math.max(MARGIN, vw - fw - MARGIN);

    let top = t.top - 4;
    if (top + fh + MARGIN > vh) top = vh - fh - MARGIN;
    top = Math.max(MARGIN, top);

    fly2El.style.left = `${left}px`;
    fly2El.style.top = `${top}px`;
    fly2El.style.visibility = "";
  }

  // Sous-menu fermé → son sous-sous-menu l'est aussi.
  $effect(() => {
    if (!sub && sub2) sub2 = null;
  });

  $effect(() => {
    const f2 = fly2El;
    if (!flyEl || !f2 || !sub2) return;
    positionFly2();
    if (fly2FocusPending) {
      fly2FocusPending = false;
      fly2Controls()[0]?.focus();
    }
    const ro = new ResizeObserver(positionFly2);
    ro.observe(f2);
    ro.observe(flyEl);
    return () => ro.disconnect();
  });

  $effect(() => {
    if (!menuEl) return;
    void x;
    void y;
    reposition();
    const ro = new ResizeObserver(reposition);
    ro.observe(menuEl);
    return () => ro.disconnect();
  });

  // Sous-menu : repositionné à l'ouverture, au changement de contenu / de taille et quand le menu défile.
  $effect(() => {
    const m = menuEl;
    const f = flyEl;
    if (!m || !f || !sub) return;
    positionFly();
    if (flyFocusPending) {
      flyFocusPending = false;
      flyControls()[0]?.focus();
    }
    const ro = new ResizeObserver(positionFly);
    ro.observe(f);
    m.addEventListener("scroll", positionFly, { passive: true });
    return () => {
      ro.disconnect();
      m.removeEventListener("scroll", positionFly);
    };
  });

  // ── Fermeture : fenêtre redimensionnée, focus perdu, défilement hors du menu ──
  $effect(() => {
    const close = () => onclose();
    // Défiler dans le menu lui-même (long menu, petit écran) ne le ferme pas.
    const onWheel = (e: WheelEvent) => {
      if (!(e.target as HTMLElement | null)?.closest("[data-menu-root]")) onclose();
    };
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    window.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("wheel", onWheel);
    };
  });

  onMount(() => {
    if (initialFocus === "menu") menuEl?.focus({ preventScroll: true });
    else requestAnimationFrame(() => items()[0]?.focus({ preventScroll: true }));
  });

  // ── Clavier ───────────────────────────────────────────────────────────────
  function items(): HTMLElement[] {
    return menuEl ? Array.from(menuEl.querySelectorAll<HTMLElement>(ITEMS)) : [];
  }
  function flyControls(): HTMLElement[] {
    return flyEl ? Array.from(flyEl.querySelectorAll<HTMLElement>(FLY_CONTROLS)) : [];
  }
  function fly2Controls(): HTMLElement[] {
    return fly2El ? Array.from(fly2El.querySelectorAll<HTMLElement>(FLY_CONTROLS)) : [];
  }
  /** Déplace le focus de `delta` dans la liste (boucle) ; depuis nulle part : premier / dernier. */
  function step(list: HTMLElement[], delta: number) {
    if (list.length === 0) return;
    const cur = list.indexOf(document.activeElement as HTMLElement);
    let next = cur === -1 ? (delta > 0 ? 0 : list.length - 1) : cur + delta;
    if (next < 0) next = list.length - 1;
    if (next >= list.length) next = 0;
    list[next].focus();
  }
  function swallow(e: KeyboardEvent) {
    e.preventDefault();
    e.stopPropagation();
  }
  /** Ouvre le sous-menu (ou y entre s'il est déjà ouvert) et y place le focus. */
  function enterSub(name: string) {
    if (sub === name) {
      flyControls()[0]?.focus();
      return;
    }
    flyFocusPending = true;
    sub = name;
  }
  function closeSub() {
    const t = sub ? triggerOf(sub) : null;
    sub = null;
    t?.focus();
  }

  /** Ouvre le sous-sous-menu (ou y entre s'il est déjà ouvert) et y place le focus. */
  function enterSub2(name: string) {
    if (sub2 === name) {
      fly2Controls()[0]?.focus();
      return;
    }
    fly2FocusPending = true;
    sub2 = name;
  }
  function closeSub2() {
    const t = sub2 ? (flyEl?.querySelector<HTMLElement>(`[data-sub="${sub2}"]`) ?? null) : null;
    sub2 = null;
    t?.focus();
  }

  function onMenuKeydown(e: KeyboardEvent) {
    const list = items();
    const active = document.activeElement as HTMLElement | null;
    const name = active?.dataset?.sub;

    if (e.key === "Escape") {
      swallow(e);
      if (sub) sub = null;
      else onclose();
    } else if (e.key === "ArrowDown") { swallow(e); step(list, 1); }
    else if (e.key === "ArrowUp") { swallow(e); step(list, -1); }
    else if (e.key === "Home") { swallow(e); list[0]?.focus(); }
    else if (e.key === "End") { swallow(e); list[list.length - 1]?.focus(); }
    else if (e.key === "ArrowRight" && name) { swallow(e); enterSub(name); }
    else if (e.key === "Enter" || e.key === " ") {
      swallow(e);
      if (!active || !list.includes(active)) return;
      if (name) {
        if (sub === name) sub = null;
        else enterSub(name);
      } else active.click();
    } else if (e.key === "Tab") {
      e.preventDefault();
    } else if (!e.ctrlKey && !e.metaKey) {
      e.stopPropagation(); // pas de Suppr / Retour arrière vers la liste derrière
    }
  }

  function onFlyKeydown(e: KeyboardEvent) {
    const target = e.target as HTMLElement;
    const isSelect = target instanceof HTMLSelectElement;
    const controls = flyControls();
    const name2 = target.dataset?.sub;

    // Entrée du sous-menu qui porte un sous-sous-menu : → / Entrée / Espace l'ouvrent ; Échap ne ferme que lui.
    if (fly2 && name2 && (e.key === "ArrowRight" || e.key === "Enter" || e.key === " ")) {
      swallow(e);
      if (e.key === "ArrowRight" || sub2 !== name2) enterSub2(name2);
      else sub2 = null;
      return;
    }
    if (e.key === "Escape" && sub2) { swallow(e); sub2 = null; return; }

    if (e.key === "Escape" || (e.key === "ArrowLeft" && !isSelect)) { swallow(e); closeSub(); return; }
    if (e.key === "Tab") { swallow(e); step(controls, e.shiftKey ? -1 : 1); return; }
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
    if (isSelect) return; // ↑/↓ changent la valeur, Entrée / Espace ouvrent la liste

    if (e.key === "ArrowDown") { swallow(e); step(controls, 1); }
    else if (e.key === "ArrowUp") { swallow(e); step(controls, -1); }
    else if (e.key === "Home") { swallow(e); controls[0]?.focus(); }
    else if (e.key === "End") { swallow(e); controls[controls.length - 1]?.focus(); }
    else if ((e.key === "Enter" || e.key === " ") && target instanceof HTMLButtonElement) {
      swallow(e);
      target.click();
    }
  }

  function onFly2Keydown(e: KeyboardEvent) {
    const target = e.target as HTMLElement;
    const controls = fly2Controls();
    if (e.key === "Escape" || e.key === "ArrowLeft") { swallow(e); closeSub2(); return; }
    if (e.key === "Tab") { swallow(e); step(controls, e.shiftKey ? -1 : 1); return; }
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
    if (e.key === "ArrowDown") { swallow(e); step(controls, 1); }
    else if (e.key === "ArrowUp") { swallow(e); step(controls, -1); }
    else if (e.key === "Home") { swallow(e); controls[0]?.focus(); }
    else if (e.key === "End") { swallow(e); controls[controls.length - 1]?.focus(); }
    else if ((e.key === "Enter" || e.key === " ") && target instanceof HTMLButtonElement) {
      swallow(e);
      target.click();
    }
  }

  // Écouteurs posés en code (et non en attributs) : ils s'appliquent à un conteneur de rôle variable.
  function listen(node: HTMLElement, handler: (e: KeyboardEvent) => void) {
    node.addEventListener("keydown", handler);
    return { destroy: () => node.removeEventListener("keydown", handler) };
  }
</script>

<!-- Fond transparent : un clic (ou clic droit) en dehors ferme, comme un menu Windows. -->
<div
  class="menu-backdrop"
  use:portal
  role="presentation"
  onclick={onclose}
  oncontextmenu={(e) => {
    e.preventDefault();
    onclose();
  }}
></div>

<div
  bind:this={menuEl}
  use:portal
  class={["menu", padded && "menu--padded", width === undefined && "menu--auto", cls]}
  style:width={width !== undefined ? `${width}px` : undefined}
  style:left="{x}px"
  style:top="{y}px"
  role="menu"
  aria-label={label}
  tabindex="-1"
  data-surface="menu"
  data-menu-root
  use:listen={onMenuKeydown}
  oncontextmenu={(e) => e.preventDefault()}
>
  {@render children()}
</div>

<!-- Sous-menu latéral : hors du menu principal (qui défile), ancré à son entrée. -->
{#if sub && fly}
  <div
    bind:this={flyEl}
    use:portal
    class={["menu menu-fly", flyPadded && "menu--padded", flyRole === "menu" && "menu--auto", flyClass]}
    style="left:0; top:0; visibility:hidden;"
    role={flyRole}
    aria-label={flyLabel}
    tabindex="-1"
    data-surface="menu"
    data-menu-root
    use:listen={onFlyKeydown}
    oncontextmenu={(e) => e.preventDefault()}
  >
    {@render fly()}
  </div>
{/if}

<!-- Sous-sous-menu : hors des deux autres, ancré à l'entrée du sous-menu. -->
{#if sub && sub2 && fly && fly2}
  <div
    bind:this={fly2El}
    use:portal
    class={["menu menu-fly menu-fly2", flyPadded && "menu--padded", fly2Role === "menu" && "menu--auto"]}
    style="left:0; top:0; visibility:hidden;"
    role={fly2Role}
    aria-label={fly2Label}
    tabindex="-1"
    data-surface="menu"
    data-menu-root
    use:listen={onFly2Keydown}
    oncontextmenu={(e) => e.preventDefault()}
  >
    {@render fly2()}
  </div>
{/if}

<style>
  .menu-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-ctx-backdrop);
  }

  .menu {
    position: fixed;
    z-index: var(--z-ctx);
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    max-width: calc(100vw - 12px);
    max-height: calc(100vh - 12px);
    max-height: calc(100dvh - 12px);
    overflow-x: hidden;
    overflow-y: auto;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    outline: none;
    /* Entrée : fondu seul, sans rebond ni échelle (la position est mesurée en offsetWidth). */
    animation: menu-in calc(0.1s * var(--motion-scale, 1)) ease-out both;
  }
  .menu--padded { padding: 3px 0; }
  .menu--auto { min-width: 200px; max-width: 280px; }
  /* Les enfants ne se compressent pas : c'est le menu qui défile. */
  .menu > :global(*) { flex-shrink: 0; }

  @keyframes menu-in {
    from { opacity: 0; }
    to   { opacity: 1; }
  }
</style>
