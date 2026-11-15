<script lang="ts">
  import type { Snippet } from "svelte";
  import Button from "./Button.svelte";
  import { SettingNav, provideSettingNav } from "#lib/ui/settingNav.svelte";
  import { nextEnabledTab } from "#lib/ui/tabsModel";

  interface Props {
    title: string;
    /** Conservé pour compatibilité des appelants ; non affiché. */
    description?: string;
    /** Page « desktop » : toute la largeur et toute la hauteur, sans défilement de page ; le contenu est une suite de
     *  <SettingColumn> côte à côte (`cols` colonnes). Sous 760 px de large, les colonnes s'empilent et la page défile. */
    fit?: boolean;
    /** Nombre de colonnes en mode `fit` (2 par défaut). */
    cols?: number;
    /** Navigation interne (un libellé par <SettingGroup> de la page). Les <SettingColumn> deviennent transparentes.
     *  Voir #lib/ui/settingNav.svelte.
     *    `true` : liste à gauche, seule la section choisie est affichée (Paramètres, sans navigation d'espace).
     *    `"tabs"` : même chose, liste en barre au-dessus (page déjà dans un espace à navigation : Nommage).
     *    `"anchors"` : barre au-dessus, toutes les sections à la suite ; un clic fait défiler, la barre suit le
     *                  défilement. Pour les pages courtes, sans liste qui remplit la hauteur. */
    nav?: boolean | "tabs" | "anchors";
    /** Mode `nav` : toutes les sections visibles (filtre de recherche actif). */
    showAll?: boolean;
    /** Mode `nav` : barre au-dessus de la section (filtre, actions de page). */
    toolbar?: Snippet;
    class?: string;
    children?: Snippet;
  }

  let { title, fit = false, cols = 2, nav = false, showAll = false, toolbar, class: cls = "", children }: Props = $props();

  // La page ne change jamais de mode après montage : `nav` et `title` sont lus une fois.
  const navState = (() => (nav ? new SettingNav(title, () => showAll, nav === "anchors") : null))();
  provideSettingNav(navState);
  const top = (() => nav === "tabs" || nav === "anchors")();

  // Page continue : la section repérée est la dernière dont le haut a passé le haut de la zone (ou la dernière en bas).
  let bodyEl = $state<HTMLElement | null>(null);
  // Section choisie dans la barre : elle reste allumée pendant le défilement qu'elle a lancé (en bas de page, la
  // dernière section prendrait sinon la main), jusqu'au prochain geste de l'utilisateur dans la zone.
  let pinned = false;
  function pick(e: NonNullable<typeof navState>["entries"][number]) {
    if (!navState) return;
    pinned = navState.scroll;
    navState.select(e);
  }
  // Geste de l'utilisateur dans la zone (molette, clic, barre de défilement, clavier) : la barre suit de nouveau.
  $effect(() => {
    const el = bodyEl;
    if (!el || !navState?.scroll) return;
    const unpin = () => { pinned = false; };
    const evs = ["wheel", "pointerdown", "keydown", "touchstart"] as const;
    for (const t of evs) el.addEventListener(t, unpin, { passive: true });
    return () => { for (const t of evs) el.removeEventListener(t, unpin); };
  });
  function onBodyScroll() {
    if (!navState?.scroll || !bodyEl || pinned) return;
    const list = navState.entries;
    if (!list.length) return;
    const limit = bodyEl.getBoundingClientRect().top + 24;
    let cur = list[0];
    if (bodyEl.scrollTop + bodyEl.clientHeight >= bodyEl.scrollHeight - 2) cur = list[list.length - 1];
    else for (const e of list) if (e.el && e.el.getBoundingClientRect().top <= limit) cur = e;
    navState.spy(cur);
  }

  /** Flèches haut / bas, Début / Fin : section précédente / suivante (modèle WAI-ARIA d'une liste d'onglets verticale). */
  function onNavKey(e: KeyboardEvent) {
    if (!navState) return;
    const key = e.key === "ArrowDown" ? "ArrowRight" : e.key === "ArrowUp" ? "ArrowLeft" : e.key;
    const list = navState.entries.map((x) => ({ id: String(x.uid) }));
    const next = nextEnabledTab(list, String(navState.active?.uid ?? ""), key);
    if (next === null) return;
    e.preventDefault();
    const entry = navState.entries.find((x) => String(x.uid) === next);
    if (!entry) return;
    pick(entry);
    (e.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-nav-uid="${next}"]`)?.focus();
  }
</script>

{#if navState && top}
  <!-- Navigation en barre au-dessus (page dans un espace qui a déjà sa colonne de navigation). -->
  <section class={["sp-t", cls]} aria-label={title}>
    <div class="sp-t-bar" role={navState.scroll ? "navigation" : "tablist"} aria-label="Sections — {title}" tabindex="-1" onkeydown={onNavKey}>
      {#each navState.entries as e (e.uid)}
        {@const on = navState.scroll ? navState.active === e : !navState.showAll && navState.active === e}
        <Button
          variant="ghost"
          role={navState.scroll ? undefined : "tab"}
          class="sp-t-item {on ? 'sp-t-item--on' : ''}"
          aria-selected={navState.scroll ? undefined : on}
          aria-current={navState.scroll && on ? "location" : undefined}
          tabindex={navState.active === e ? 0 : -1}
          data-nav-uid={e.uid}
          onclick={() => pick(e)}
        >{e.title}</Button>
      {/each}
      {#if toolbar}<div class="sp-t-toolbar">{@render toolbar()}</div>{/if}
    </div>
    <div class={["sp-t-body", navState.scroll && "sp-t-body--scroll"]} bind:this={bodyEl} onscroll={onBodyScroll}>
      {@render children?.()}
    </div>
  </section>
{:else if navState}
  <!-- Page à navigation : liste des sections à gauche (même grammaire que la navigation des espaces), section choisie à droite. -->
  <section class={["sp-n", cls]} aria-label={title}>
    <div class="sp-n-nav" role="tablist" aria-orientation="vertical" aria-label="Sections — {title}" tabindex="-1" onkeydown={onNavKey}>
      {#each navState.entries as e (e.uid)}
        {@const on = !navState.showAll && navState.active === e}
        <Button
          variant="ghost"
          role="tab"
          class="sp-n-item {on ? 'sp-n-item--on' : ''}"
          aria-selected={on}
          tabindex={navState.active === e ? 0 : -1}
          data-nav-uid={e.uid}
          onclick={() => navState.select(e)}
        >{e.title}</Button>
      {/each}
    </div>
    <div class="sp-n-body">
      {#if toolbar}<div class="sp-n-toolbar">{@render toolbar()}</div>{/if}
      {@render children?.()}
    </div>
  </section>
{:else}
  <!-- Page de réglages : une suite de <SettingGroup>. `title` = nom accessible de la région (la barre de titre de la fenêtre porte déjà « Groupe › Section »). -->
  <section class={["sp", fit && "sp--fit", cls]} aria-label={title} style:--sp-cols={fit ? cols : undefined}>
    {@render children?.()}
  </section>
{/if}

<style>
  .sp { width: 100%; box-sizing: border-box; padding: var(--win-pad-page, 28px 32px 40px); display: flex; flex-direction: column; gap: var(--win-gap, 24px); }
  /* Page desktop : colonnes sur toute la largeur et la hauteur ; rien ne défile hors des listes (SettingGroup `fill`). */
  .sp--fit {
    height: 100%; min-height: 0; overflow: hidden;
    display: grid; grid-template-columns: repeat(var(--sp-cols, 2), minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); align-items: stretch;
    column-gap: var(--sp-7);
  }
  @container win (max-width: 760px) {
    .sp--fit { height: auto; overflow: visible; display: flex; flex-direction: column; }
  }

  /* ── Page à navigation ─────────────────────────────────────────────────────────────────────────────────────── */
  .sp-n { width: 100%; height: 100%; min-height: 0; display: flex; }
  /* Même colonne que la navigation des espaces (SpaceView) : --views-w, couche 1, filet à droite. */
  .sp-n-nav {
    flex: none; width: var(--views-w); min-height: 0; overflow-y: auto; outline: none;
    display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-4);
    background: var(--color-layer-1); border-right: 1px solid var(--color-border);
  }
  .sp-n-nav :global(.btn.sp-n-item) {
    flex: none; display: flex; align-items: center; justify-content: flex-start;
    width: 100%; height: var(--ctl-h-md); min-height: 0; padding: 0 var(--sp-4); border: 0;
    font-size: var(--fs-sm); font-weight: 400; color: var(--color-subtext); text-align: left;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .sp-n-nav :global(.btn.sp-n-item:hover) { color: var(--color-text); }
  /* Section affichée : voile neutre + liseré d'accent (même grammaire que la navigation des espaces). */
  .sp-n-nav :global(.btn.sp-n-item--on) { position: relative; color: var(--color-text); background-color: var(--pressed-veil); }
  .sp-n-nav :global(.btn.sp-n-item--on::before) {
    content: ""; position: absolute; left: 0; top: var(--sp-4); bottom: var(--sp-4); width: 3px; border-radius: 2px; background: var(--color-accent);
  }
  /* La section : seule à défiler (dernier recours), un groupe `fill` prend la hauteur restante. */
  .sp-n-body {
    flex: 1 1 0; min-width: 0; min-height: 0; overflow-y: auto; box-sizing: border-box;
    padding: var(--win-pad-page, 28px 32px 40px); display: flex; flex-direction: column; gap: var(--win-gap, 24px);
  }
  .sp-n-body :global(.sc) { display: contents; }
  .sp-n-toolbar { flex: none; display: flex; align-items: center; gap: var(--sp-4); }

  /* ── Navigation en barre au-dessus ─────────────────────────────────────────────────────────────────────────── */
  .sp-t { width: 100%; height: 100%; min-height: 0; display: flex; flex-direction: column; }
  .sp-t-bar {
    flex: none; display: flex; align-items: stretch; gap: var(--sp-2); height: var(--head-h); padding: 0 var(--sp-6);
    border-bottom: 1px solid var(--color-border); outline: none; overflow-x: auto;
  }
  .sp-t-bar :global(.btn.sp-t-item) {
    position: relative; flex: none; height: 100%; min-height: 0; padding: 0 var(--sp-4); border: 0; border-radius: 0;
    font-size: var(--fs-sm); font-weight: 400; color: var(--color-subtext); white-space: nowrap; background: transparent;
  }
  .sp-t-bar :global(.btn.sp-t-item:hover) { color: var(--color-text); }
  /* Section courante : texte plein + trait d'accent sous le libellé (comme les onglets). */
  .sp-t-bar :global(.btn.sp-t-item--on) { color: var(--color-text); }
  .sp-t-bar :global(.btn.sp-t-item--on::after) {
    content: ""; position: absolute; left: var(--sp-4); right: var(--sp-4); bottom: 0; height: 2px; border-radius: 1px; background: var(--color-accent);
  }
  .sp-t-toolbar { margin-left: auto; display: flex; align-items: center; gap: var(--sp-4); }
  .sp-t-body {
    flex: 1 1 0; min-width: 0; min-height: 0; overflow-y: auto; box-sizing: border-box;
    padding: var(--win-pad-page, 28px 32px 40px); display: flex; flex-direction: column; gap: var(--win-gap, 24px);
  }
  /* Page continue : une section atteinte par la barre s'arrête un peu sous le bord. */
  .sp-t-body--scroll { scroll-padding-top: var(--sp-6); }
  .sp-t-body :global(.sc) { display: contents; }
</style>
