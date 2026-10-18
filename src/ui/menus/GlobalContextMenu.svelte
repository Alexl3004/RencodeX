<!--
  GlobalContextMenu.svelte
  Menu clic droit global de l'application (dev et build). Remplace le menu natif de WebView2
  (Précédent / Actualiser / Imprimer…). Contextuel :
   • champ de saisie  → Couper / Copier / Coller / Tout sélectionner
   • texte sélectionné → Copier
   • toujours         → actions de l'app (ajouter, encoder, aller à…)
  Les zones qui ont leur propre menu (lignes du tableau, modales) appellent
  preventDefault() avant : on ne les écrase pas.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { toasts } from "$lib/stores/app/toasts.svelte";
  import { isEditableTarget } from "$lib/nativeGuard";
  import type { ShortcutId } from "$lib/stores/prefs/shortcuts.store.svelte";
  import ShortcutKbd from "$components/ShortcutKbd.svelte";
  import {
    Scissors, Copy, ClipboardPaste, TextSelect, FilePlus2, FolderSearch, Play, Pause,
    Search, Keyboard, ChevronRight, House, SlidersHorizontal, Tag, ChartColumn, ScrollText,
    Settings, Trash2, FileDown,
  } from "@lucide/svelte";

  type Target = { x: number; y: number; el: HTMLElement | null; selection: string };

  let menu = $state<Target | null>(null);
  let menuEl = $state<HTMLDivElement | null>(null);
  let flyEl = $state<HTMLDivElement | null>(null);
  let flyFocusPending = false;
  let gotoOpen = $state(false);
  let rawX = 0;
  let rawY = 0;

  const editable = $derived(menu?.el && isEditableTarget(menu.el) ? (menu.el as HTMLInputElement | HTMLTextAreaElement) : null);
  const readOnly = $derived(!!editable && ("readOnly" in editable ? editable.readOnly : false));
  const hasSelection = $derived(!!menu?.selection);

  const TABS: { n: number; label: string; icon: typeof House }[] = [
    { n: 1, label: "Accueil",      icon: House },
    { n: 2, label: "Encodage",     icon: SlidersHorizontal },
    { n: 3, label: "Nommage",      icon: Tag },
    { n: 4, label: "Statistiques", icon: ChartColumn },
    { n: 5, label: "Logs",         icon: ScrollText },
    { n: 6, label: "Paramètres",   icon: Settings },
  ];

  const busy = $derived(encoder.encoding || encoder.extractingSubs);

  // ── Ouverture / fermeture ─────────────────────────────────────────────────
  function selectionOf(el: HTMLElement | null): string {
    if (el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
      const { selectionStart: s, selectionEnd: e } = el;
      return s != null && e != null && e > s ? el.value.slice(s, e) : "";
    }
    return window.getSelection()?.toString() ?? "";
  }

  function onContextMenu(e: MouseEvent) {
    // Les menus propres à une zone (lignes, modales) ont déjà pris l'événement.
    const handled = e.defaultPrevented;
    // Jamais de menu natif du navigateur.
    e.preventDefault();
    if (handled) return;
    const t = e.target as HTMLElement | null;
    if (t?.closest(".gctx-menu, .gctx-fly")) return;

    // Touche « Menu » / Maj+F10 : pas de coordonnées → centre de l'élément ciblé.
    let x = e.clientX, y = e.clientY;
    if (x === 0 && y === 0 && t) {
      const r = t.getBoundingClientRect();
      x = r.left + Math.min(r.width / 2, 40);
      y = r.top + Math.min(r.height / 2, 20);
    }
    rawX = x; rawY = y;
    gotoOpen = false;
    menu = { x, y, el: t, selection: selectionOf(t) };
  }

  function close() { menu = null; gotoOpen = false; }

  onMount(() => {
    document.addEventListener("contextmenu", onContextMenu);
    return () => document.removeEventListener("contextmenu", onContextMenu);
  });

  // Se ferme quand la fenêtre change (taille, perte de focus, défilement).
  $effect(() => {
    if (!menu) return;
    const c = () => close();
    // Défiler dans le menu lui-même (long menu, petit écran) ne doit pas le fermer.
    const onWheel = (e: WheelEvent) => { if (!(e.target as HTMLElement | null)?.closest(".gctx-menu, .gctx-fly")) close(); };
    window.addEventListener("resize", c);
    window.addEventListener("blur", c);
    window.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      window.removeEventListener("resize", c);
      window.removeEventListener("blur", c);
      window.removeEventListener("wheel", onWheel);
    };
  });

  // ── Position : toujours dans l'écran (même logique que FileContextMenu) ───
  function reposition() {
    if (!menu || !menuEl) return;
    const margin = 6;
    const w = menuEl.offsetWidth, h = menuEl.offsetHeight;
    let x = rawX, y = rawY;
    if (x + w + margin > window.innerWidth)  x = window.innerWidth  - w - margin;
    if (y + h + margin > window.innerHeight) y = window.innerHeight - h - margin;
    menuEl.style.left = `${Math.max(margin, x)}px`;
    menuEl.style.top  = `${Math.max(margin, y)}px`;
    positionFly();
  }

  // Sous-menu « Aller à » : à droite du menu (à gauche sans place), aligné sur son entrée.
  function positionFly() {
    if (!menu || !menuEl || !flyEl || !gotoOpen) return;
    const trigger = menuEl.querySelector<HTMLElement>('[data-sub="goto"]');
    if (!trigger) return;
    const margin = 6, gap = 2;
    const vw = window.innerWidth, vh = window.innerHeight;
    const mLeft = parseFloat(menuEl.style.left) || 0;
    const mW = menuEl.offsetWidth;
    const fw = flyEl.offsetWidth, fh = flyEl.offsetHeight;
    const t = trigger.getBoundingClientRect();

    let x: number;
    let origin = "top left";
    if (mLeft + mW + gap + fw + margin <= vw)  x = mLeft + mW + gap;
    else if (mLeft - gap - fw >= margin)      { x = mLeft - gap - fw; origin = "top right"; }
    else                                       x = Math.max(margin, vw - fw - margin);

    let y = t.top - 4;
    if (y + fh + margin > vh) y = vh - fh - margin;
    y = Math.max(margin, y);

    flyEl.style.left = `${x}px`;
    flyEl.style.top = `${y}px`;
    flyEl.style.transformOrigin = origin;
    flyEl.style.visibility = "";
  }

  $effect(() => {
    if (!menu || !menuEl) return;
    reposition();
    const ro = new ResizeObserver(reposition);
    ro.observe(menuEl);
    // Focus sur le menu (sans sélectionner d'entrée) pour la navigation clavier.
    menuEl.focus({ preventScroll: true });
    return () => ro.disconnect();
  });

  $effect(() => {
    const m = menuEl, f = flyEl;
    if (!menu || !m || !f || !gotoOpen) return;
    positionFly();
    if (flyFocusPending) { flyFocusPending = false; flyControls()[0]?.focus(); }
    const ro = new ResizeObserver(positionFly);
    ro.observe(f);
    m.addEventListener("scroll", positionFly, { passive: true });
    return () => { ro.disconnect(); m.removeEventListener("scroll", positionFly); };
  });

  // ── Clavier ───────────────────────────────────────────────────────────────
  // Menu : ↑/↓/Début/Fin ; → ou Entrée sur « Aller à » ouvre le sous-menu et y place le
  // focus ; Échap ferme le sous-menu puis le menu. Sous-menu : ↑/↓/Début/Fin/Tab ;
  // ← ou Échap revient à « Aller à ».
  function items(): HTMLElement[] {
    return menuEl ? Array.from(menuEl.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')) : [];
  }
  function flyControls(): HTMLElement[] {
    return flyEl ? Array.from(flyEl.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')) : [];
  }
  function step(list: HTMLElement[], delta: number) {
    if (!list.length) return;
    const cur = list.indexOf(document.activeElement as HTMLElement);
    let next = cur === -1 ? (delta > 0 ? 0 : list.length - 1) : cur + delta;
    if (next < 0) next = list.length - 1;
    if (next >= list.length) next = 0;
    list[next].focus();
  }
  function swallow(e: KeyboardEvent) { e.preventDefault(); e.stopPropagation(); }
  function gotoTrigger(): HTMLElement | null {
    return menuEl?.querySelector<HTMLElement>('[data-sub="goto"]') ?? null;
  }
  function enterGoto() {
    if (gotoOpen) { flyControls()[0]?.focus(); return; }
    flyFocusPending = true;
    gotoOpen = true;
  }
  function closeGoto() {
    gotoOpen = false;
    gotoTrigger()?.focus();
  }

  function onKeydown(e: KeyboardEvent) {
    const list = items();
    const active = document.activeElement as HTMLElement | null;
    const isGoto = !!active && active.dataset?.sub === "goto";

    if (e.key === "Escape") { swallow(e); if (gotoOpen) gotoOpen = false; else close(); }
    else if (e.key === "ArrowDown") { swallow(e); step(list, 1); }
    else if (e.key === "ArrowUp")   { swallow(e); step(list, -1); }
    else if (e.key === "Home")      { swallow(e); list[0]?.focus(); }
    else if (e.key === "End")       { swallow(e); list[list.length - 1]?.focus(); }
    else if (e.key === "ArrowRight" && isGoto) { swallow(e); enterGoto(); }
    else if (e.key === "Enter" || e.key === " ") {
      swallow(e);
      if (!active || !list.includes(active)) return;
      if (isGoto) { if (gotoOpen) gotoOpen = false; else enterGoto(); }
      else active.click();
    } else if (e.key === "Tab") {
      e.preventDefault();
    } else if (!e.ctrlKey && !e.metaKey) {
      e.stopPropagation(); // pas de Suppr / Retour arrière vers la liste derrière
    }
  }

  function onFlyKeydown(e: KeyboardEvent) {
    const list = flyControls();
    if (e.key === "Escape" || e.key === "ArrowLeft") { swallow(e); closeGoto(); }
    else if (e.key === "ArrowDown") { swallow(e); step(list, 1); }
    else if (e.key === "ArrowUp")   { swallow(e); step(list, -1); }
    else if (e.key === "Home")      { swallow(e); list[0]?.focus(); }
    else if (e.key === "End")       { swallow(e); list[list.length - 1]?.focus(); }
    else if (e.key === "Tab")       { swallow(e); step(list, e.shiftKey ? -1 : 1); }
    else if (e.key === "Enter" || e.key === " ") {
      swallow(e);
      (document.activeElement as HTMLElement | null)?.click();
    } else if (!e.ctrlKey && !e.metaKey) {
      e.stopPropagation();
    }
  }

  // ── Édition ───────────────────────────────────────────────────────────────
  function restoreFocus() { (menu?.el as HTMLElement | null)?.focus?.(); }

  function doCopy() {
    const el = menu?.el, text = menu?.selection ?? "";
    close();
    if (el && isEditableTarget(el)) { el.focus(); document.execCommand("copy"); return; }
    if (text) navigator.clipboard?.writeText(text).catch(() => document.execCommand("copy"));
  }
  function doCut() {
    const el = menu?.el;
    close();
    if (el) { el.focus(); document.execCommand("cut"); }
  }
  async function doPaste() {
    const el = menu?.el;
    close();
    if (!el) return;
    try {
      const text = await navigator.clipboard.readText();
      el.focus();
      if (text) document.execCommand("insertText", false, text);
    } catch {
      toasts.warn("Collage indisponible ici — utilisez Ctrl+V");
    }
  }
  function doSelectAll() {
    const el = menu?.el;
    close();
    if (el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) { el.focus(); el.select(); }
    else document.execCommand("selectAll");
  }

  // ── Actions de l'app : ShortcutManager les exécute (mêmes gardes que le clavier) ──
  function run(id: ShortcutId | "focus-search") {
    close();
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: id }));
  }
  function gotoTab(n: number) { run(`goto-tab-${n}` as ShortcutId); }

  const hasFiles = $derived(encoder.files.length > 0);
</script>

{#if menu}
  <div
    class="gctx-backdrop"
    role="presentation"
    onclick={close}
    oncontextmenu={(e) => { e.preventDefault(); close(); }}
  ></div>

  <div
    bind:this={menuEl}
    class="gctx-menu"
    data-surface="menu"
    style="left:{menu.x}px; top:{menu.y}px;"
    role="menu"
    aria-label="Menu contextuel"
    tabindex="-1"
    onkeydown={onKeydown}
    oncontextmenu={(e) => e.preventDefault()}
  >
    {#if editable && !readOnly}
      <button type="button" class="gctx-item" role="menuitem" tabindex="-1" disabled={!hasSelection} onclick={doCut}>
        <Scissors class="w-3.5 h-3.5 shrink-0" /> Couper <span class="gctx-kbd">Ctrl+X</span>
      </button>
    {/if}
    {#if hasSelection}
      <button type="button" class="gctx-item" role="menuitem" tabindex="-1" onclick={doCopy}>
        <Copy class="w-3.5 h-3.5 shrink-0" /> Copier <span class="gctx-kbd">Ctrl+C</span>
      </button>
    {/if}
    {#if editable && !readOnly}
      <button type="button" class="gctx-item" role="menuitem" tabindex="-1" onclick={doPaste}>
        <ClipboardPaste class="w-3.5 h-3.5 shrink-0" /> Coller <span class="gctx-kbd">Ctrl+V</span>
      </button>
    {/if}
    {#if editable}
      <button type="button" class="gctx-item" role="menuitem" tabindex="-1" onclick={doSelectAll}>
        <TextSelect class="w-3.5 h-3.5 shrink-0" /> Tout sélectionner <span class="gctx-kbd">Ctrl+A</span>
      </button>
    {/if}
    {#if editable || hasSelection}
      <div class="gctx-sep"></div>
    {/if}

    <button type="button" class="gctx-item" role="menuitem" tabindex="-1" disabled={encoder.encoding} onclick={() => run("add-files")}>
      <FilePlus2 class="w-3.5 h-3.5 shrink-0" /> Ajouter des fichiers… <ShortcutKbd id="add-files" />
    </button>
    <button type="button" class="gctx-item" role="menuitem" tabindex="-1" disabled={encoder.encoding} onclick={() => run("scan-folder")}>
      <FolderSearch class="w-3.5 h-3.5 shrink-0" /> Scanner un dossier… <ShortcutKbd id="scan-folder" />
    </button>

    <div class="gctx-sep"></div>

    {#if encoder.encoding}
      <button type="button" class="gctx-item" role="menuitem" tabindex="-1" onclick={() => run("pause-resume")}>
        {#if encoder.paused}<Play class="w-3.5 h-3.5 shrink-0" /> Reprendre l'encodage{:else}<Pause class="w-3.5 h-3.5 shrink-0" /> Mettre en pause{/if}
        <ShortcutKbd id="pause-resume" />
      </button>
    {:else}
      <button type="button" class="gctx-item" role="menuitem" tabindex="-1" disabled={!hasFiles || encoder.extractingSubs} onclick={() => run("start-encoding")}>
        <Play class="w-3.5 h-3.5 shrink-0" /> Lancer l'encodage <ShortcutKbd id="start-encoding" />
      </button>
    {/if}
    <button type="button" class="gctx-item" role="menuitem" tabindex="-1" disabled={encoder.encoding || (!hasFiles && !encoder.extractingSubs)} onclick={() => run("extract-subs")}>
      <FileDown class="w-3.5 h-3.5 shrink-0" />
      {encoder.extractingSubs ? "Afficher l'extraction" : "Extraire les sous-titres…"}
      <ShortcutKbd id="extract-subs" />
    </button>
    <button type="button" class="gctx-item" role="menuitem" tabindex="-1" onclick={() => run("focus-search")}>
      <Search class="w-3.5 h-3.5 shrink-0" /> Rechercher <ShortcutKbd id="focus-search" />
    </button>

    <div class="gctx-sep"></div>

    <button type="button" class="gctx-item" role="menuitem" tabindex="-1" aria-expanded={gotoOpen} data-sub="goto" onclick={() => (gotoOpen = !gotoOpen)}>
      <House class="w-3.5 h-3.5 shrink-0" /> Aller à
      <ChevronRight class="w-3 h-3 shrink-0 ml-auto" />
    </button>
    <button type="button" class="gctx-item" role="menuitem" tabindex="-1" onclick={() => run("command-palette")}>
      <Keyboard class="w-3.5 h-3.5 shrink-0" /> Palette de commandes <ShortcutKbd id="command-palette" />
    </button>

    {#if hasFiles}
      <div class="gctx-sep"></div>
      <button type="button" class="gctx-item gctx-item--danger" role="menuitem" tabindex="-1" disabled={busy} onclick={() => run("clear-session")}>
        <Trash2 class="w-3.5 h-3.5 shrink-0" /> Vider la session <ShortcutKbd id="clear-session" />
      </button>
    {/if}
  </div>

  <!-- Sous-menu latéral : hors du menu principal (qui défile), ancré à « Aller à » -->
  {#if gotoOpen}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      bind:this={flyEl}
      class="gctx-fly"
      data-surface="menu"
      style="left:0; top:0; visibility:hidden;"
      role="menu"
      aria-label="Aller à"
      tabindex="-1"
      onkeydown={onFlyKeydown}
      oncontextmenu={(e) => e.preventDefault()}
    >
      {#each TABS as t (t.n)}
        {@const Icon = t.icon}
        <button type="button" class="gctx-item" role="menuitem" tabindex="-1" onclick={() => gotoTab(t.n)}>
          <Icon class="w-3.5 h-3.5 shrink-0" /> {t.label} <ShortcutKbd id={`goto-tab-${t.n}` as ShortcutId} />
        </button>
      {/each}
    </div>
  {/if}
{/if}

<style>
  .gctx-backdrop { position: fixed; inset: 0; z-index: 9950; }
  .gctx-menu {
    position: fixed;
    z-index: 9951;
    display: flex;
    flex-direction: column;
    min-width: 220px;
    max-width: 280px;
    max-height: calc(100vh - 12px);
    max-height: calc(100dvh - 12px);
    overflow-x: hidden;
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: var(--color-border) transparent;
    padding: 3px 0;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    outline: none;
    transform-origin: top left;
    animation: gctx-in calc(0.12s * var(--motion-scale, 1)) cubic-bezier(0.2, 0, 0, 1.3) both;
  }
  .gctx-menu > :global(*) { flex-shrink: 0; }
  @keyframes gctx-in {
    from { opacity: 0; transform: scale(0.93) translateY(-4px); }
    to   { opacity: 1; transform: scale(1) translateY(0); }
  }
  .gctx-item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 4px 12px;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-sm);
    background: transparent;
    border: none;
    color: var(--color-text);
    text-align: left;
    cursor: pointer;
    transition: background calc(0.08s * var(--motion-scale, 1)), color calc(0.08s * var(--motion-scale, 1));
  }
  .gctx-item:hover:not(:disabled),
  .gctx-item:focus:not(:disabled) { background: var(--color-panel2); color: var(--color-accent); outline: none; }
  .gctx-item:disabled { opacity: 0.4; cursor: not-allowed; }
  .gctx-item--danger { color: var(--color-danger); }
  .gctx-item--danger:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-danger) 10%, var(--color-panel2));
    color: var(--color-danger);
  }
  .gctx-sep { height: 1px; margin: 3px 0; background: var(--color-border); opacity: 0.6; }
  .gctx-fly {
    position: fixed;
    z-index: 9952;
    display: flex;
    flex-direction: column;
    min-width: 200px;
    max-width: 280px;
    max-height: calc(100vh - 12px);
    max-height: calc(100dvh - 12px);
    overflow-x: hidden;
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: var(--color-border) transparent;
    padding: 3px 0;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    outline: none;
    animation: gctx-in calc(0.12s * var(--motion-scale, 1)) cubic-bezier(0.2, 0, 0, 1.3) both;
  }
  .gctx-fly > :global(*) { flex-shrink: 0; }
  .gctx-item[aria-expanded="true"] { background: var(--color-panel2); color: var(--color-accent); }
  .gctx-kbd {
    margin-left: auto;
    padding-left: 16px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    opacity: 0.8;
    white-space: nowrap;
  }
</style>
