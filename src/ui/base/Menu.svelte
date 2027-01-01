<!--
  Menu — surface commune des menus contextuels et popovers de type menu.
  Fournit : fond transparent qui capte le clic en dehors (ferme), position ancrée à (x, y) avec bascule
  (gauche / haut) puis borne dans la fenêtre, navigation clavier (↑ ↓ Début Fin, Échap, saisie de lettres,
  Tab neutralisé), sous-menu latéral optionnel (snippet `fly`) ancré à l'entrée `data-sub` et ouvert au
  survol après 200 ms (clic / → : immédiat), fermeture au redimensionnement, à la perte de focus et au
  défilement hors du menu. Le survol d'une entrée lui donne le focus : un seul repère (survol = clavier).
  Placement et temporisation : logique pure dans `#lib/menu/menuBehavior.ts` (testée).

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
  import {
    createHoverIntent, createTypeahead, placeFly, placeMenu, typeaheadIndex,
  } from "#lib/menu/menuBehavior";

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
    /** Menu ouvert DEPUIS une modale : passe au-dessus d'elle (par défaut, les menus sont sous les modales). */
    overModal?: boolean;
    /** Ancre (x) = bord DROIT du menu au lieu du bord gauche : le menu s'ouvre vers la gauche (déclencheur en bord de fenêtre). */
    alignEnd?: boolean;
    /** `y` = bord bas du menu : il s'ouvre au-dessus du déclencheur (barre en bas d'écran). */
    above?: boolean;
    /** `cursor` (défaut) : menu contextuel, bascule à gauche / au-dessus du point si la place manque. `element` : collé à un titre (barre de menus), seulement borné. */
    anchor?: "cursor" | "element";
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
    overModal = false,
    alignEnd = false,
    above = false,
    anchor = "cursor",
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

  /** Bordure (1) + marge interne (4) : la 1re entrée d'un sous-menu tombe pile en face de son déclencheur. */
  const FLY_INSET = 5;
  const ITEMS = '[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled]), [role="menuitemcheckbox"]:not([disabled])';
  const FLY_CONTROLS = "button:not([disabled]), select:not([disabled])";

  // ── Position : toujours dans la fenêtre ───────────────────────────────────
  // Mesure en offsetWidth/offsetHeight (indépendant d'une éventuelle transformation d'entrée).
  function reposition() {
    if (!menuEl) return;
    const { left, top } = placeMenu(
      { w: menuEl.offsetWidth, h: menuEl.offsetHeight }, // h déjà plafonné par max-height (CSS)
      { w: window.innerWidth, h: window.innerHeight },
      { x, y, anchor, alignEnd, above },
    );
    menuEl.style.left = `${left}px`;
    menuEl.style.top = `${top}px`;
    // Sens d'ouverture (entrée : glissement de 4 px depuis l'ancre, voir motion-menu-in dans app.css).
    menuEl.dataset.dir = top < y ? "up" : "down";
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
    const m = menuEl.getBoundingClientRect();
    const { left, top } = placeFly(
      { w: flyEl.offsetWidth, h: flyEl.offsetHeight },
      { w: window.innerWidth, h: window.innerHeight },
      { parent: { left: m.left, right: m.right }, trigger: trigger.getBoundingClientRect(), inset: FLY_INSET },
    );
    flyEl.style.left = `${left}px`;
    flyEl.style.top = `${top}px`;
    flyEl.dataset.dir = left < m.left ? "left" : "right";
    flyEl.style.visibility = "";
  }

  // Sous-sous-menu : à droite du sous-menu (à gauche sans place), aligné sur son entrée, toujours visible.
  function positionFly2() {
    if (!flyEl || !fly2El || !sub2) return;
    const trigger = flyEl.querySelector<HTMLElement>(`[data-sub="${sub2}"]`);
    if (!trigger) return;
    const f = flyEl.getBoundingClientRect();
    const { left, top } = placeFly(
      { w: fly2El.offsetWidth, h: fly2El.offsetHeight },
      { w: window.innerWidth, h: window.innerHeight },
      { parent: { left: f.left, right: f.right }, trigger: trigger.getBoundingClientRect(), inset: FLY_INSET },
    );
    fly2El.style.left = `${left}px`;
    fly2El.style.top = `${top}px`;
    fly2El.dataset.dir = left < f.left ? "left" : "right";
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

  // ── Survol : ouverture temporisée des sous-menus, focus = entrée survolée ────
  // Clic / → / Entrée restent immédiats (voir enterSub). Au survol, un délai de 200 ms évite l'ouverture au passage
  // de la souris ; survoler une autre entrée annule la précédente (un seul sous-menu à la fois).
  const subIntent = createHoverIntent<string | null>((t) => (sub = t), () => sub);
  const sub2Intent = createHoverIntent<string | null>((t) => (sub2 = t), () => sub2);

  function onMenuPointerOver(e: PointerEvent) {
    const el = (e.target as HTMLElement | null)?.closest<HTMLElement>(".menu-item");
    if (!el || !menuEl?.contains(el)) return;
    if (!el.hasAttribute("disabled") && document.activeElement !== el) el.focus({ preventScroll: true });
    if (fly) subIntent.hover(el.dataset.sub ?? null);
  }
  function onFlyPointerOver(e: PointerEvent) {
    subIntent.cancel(); // le pointeur a atteint le sous-menu : l'entrée parente reste ouverte
    const el = (e.target as HTMLElement | null)?.closest<HTMLElement>(".menu-item");
    if (!el || !flyEl?.contains(el)) return;
    if (!el.hasAttribute("disabled") && document.activeElement !== el) el.focus({ preventScroll: true });
    if (fly2) sub2Intent.hover(el.dataset.sub ?? null);
  }
  function onFly2PointerOver(e: PointerEvent) {
    subIntent.cancel();
    sub2Intent.cancel();
    const el = (e.target as HTMLElement | null)?.closest<HTMLElement>(".menu-item");
    if (el && !el.hasAttribute("disabled") && document.activeElement !== el) el.focus({ preventScroll: true });
  }
  // Un clic sur une entrée de sous-menu ouvre tout de suite : on annule l'échéance en cours.
  $effect(() => () => {
    subIntent.cancel();
    sub2Intent.cancel();
  });

  // ── Saisie de lettres : saute à la prochaine entrée dont le libellé commence par les lettres tapées ──
  const typeahead = createTypeahead();
  function isTypeaheadKey(e: KeyboardEvent): boolean {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return false;
    return e.key !== " " || typeahead.active(); // Espace seul = activer l'entrée
  }
  function typeTo(list: HTMLElement[], e: KeyboardEvent) {
    const buffer = typeahead.push(e.key);
    const idx = typeaheadIndex(list.map((el) => el.textContent ?? ""), list.indexOf(document.activeElement as HTMLElement), buffer);
    if (idx >= 0) list[idx].focus({ preventScroll: false });
  }

  // ── Clavier ───────────────────────────────────────────────────────────────
  function items(): HTMLElement[] {
    return menuEl ? Array.from(menuEl.querySelectorAll<HTMLElement>(ITEMS)) : [];
  }
  function flyItems(): HTMLElement[] {
    return flyEl ? Array.from(flyEl.querySelectorAll<HTMLElement>(ITEMS)) : [];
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
    else if (isTypeaheadKey(e)) { swallow(e); typeTo(list, e); }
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
    if (flyRole === "menu" && isTypeaheadKey(e)) { swallow(e); typeTo(flyItems(), e); return; }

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
    if (fly2Role === "menu" && isTypeaheadKey(e)) {
      swallow(e);
      typeTo(fly2El ? Array.from(fly2El.querySelectorAll<HTMLElement>(ITEMS)) : [], e);
    } else if (e.key === "ArrowDown") { swallow(e); step(controls, 1); }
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
  function hover(node: HTMLElement, handler: (e: PointerEvent) => void) {
    node.addEventListener("pointerover", handler);
    return { destroy: () => node.removeEventListener("pointerover", handler) };
  }
</script>

<!-- Hôte resté en place : tout ce qui suit part sur <body> (portal). Sans lui, la borne de début du bloc est déplacée et,
     au démontage, Svelte retire de proche en proche les nœuds de <body> qui la suivent (ex. une modale ouverte depuis le
     menu) — voir Modal.svelte. -->
<div class="menu-host">
<!-- Fond transparent : un clic (ou clic droit) en dehors ferme, comme un menu Windows. -->
<div
  class={["menu-backdrop", overModal && "menu-backdrop--over"]}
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
  class={["menu", padded && "menu--padded", width === undefined && "menu--auto", overModal && "menu--over", cls]}
  style:width={width !== undefined ? `${width}px` : undefined}
  style:left="{x}px"
  style:top="{y}px"
  role="menu"
  aria-label={label}
  tabindex="-1"
  data-surface="menu"
  data-menu-root
  use:listen={onMenuKeydown}
  use:hover={onMenuPointerOver}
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
    use:hover={onFlyPointerOver}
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
    use:hover={onFly2PointerOver}
    oncontextmenu={(e) => e.preventDefault()}
  >
    {@render fly2()}
  </div>
{/if}
</div>

<style>
  .menu-host { display: contents; }

  .menu-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-ctx-backdrop);
  }

  /* Surface élevée (même cadre que la liste de <Select>) : coins --radius-lg, bordure --color-border2 + ombre à deux couches (contact + diffuse), identique pour la barre de menus,
     les menus contextuels et leurs sous-menus. Entrée : fondu + glissement de 4 px depuis l'ancre (motion-menu-in,
     app.css), sans échelle ni rebond. */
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
    background: var(--color-layer-3);
    border: 1px solid var(--color-border2);
    border-radius: var(--radius-lg);
    box-shadow: var(--sh-menu-elev);
    outline: none;
    animation: motion-menu-in calc(0.12s * var(--motion-scale, 1)) var(--ease) both;
  }
  .menu-backdrop--over, .menu--over { z-index: var(--z-popup); }
  .menu--padded { padding: var(--sp-2); }
  .menu--auto { min-width: 200px; max-width: 280px; }
  /* Les enfants ne se compressent pas : c'est le menu qui défile. */
  .menu > :global(*) { flex-shrink: 0; }

</style>
