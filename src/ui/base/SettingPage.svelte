<script lang="ts">
  import type { Snippet } from "svelte";
  import Button from "./Button.svelte";
  import { SettingNav, provideSettingNav } from "#lib/ui/settingNav.svelte";
  import { nextEnabledTab } from "#lib/ui/tabsModel";

  interface Props {
    title: string;
    /** Phrase sous le titre de page ; affichée seulement avec `heading`. */
    description?: string;
    /** Maquettes L5 (Paramètres) : titre de page (20/600) et `description` en tête du contenu. */
    heading?: boolean;
    /** Page « desktop » : toute la largeur et toute la hauteur, sans défilement de page ; le contenu est une suite de
     *  <SettingColumn> côte à côte (`cols` colonnes). Sous 760 px de large, les colonnes s'empilent et la page défile. */
    fit?: boolean;
    /** Nombre de colonnes en mode `fit` (2 par défaut). */
    cols?: number;
    /** Navigation interne (un libellé par <SettingGroup> de la page). Les <SettingColumn> deviennent transparentes.
     *  Voir #lib/ui/settingNav.svelte.
     *    `true` : toutes les sections à la suite, sommaire « Sur cette page » à droite qui suit le défilement (Paramètres).
     *    `"tabs"` : même chose, liste en barre au-dessus (page déjà dans un espace à navigation : Nommage).
     *    `"anchors"` : barre au-dessus, toutes les sections à la suite ; un clic fait défiler, la barre suit le
     *                  défilement. Pour les pages courtes, sans liste qui remplit la hauteur. */
    nav?: boolean | "tabs" | "anchors";
    /** Mode `nav` : toutes les sections visibles (filtre de recherche actif). */
    showAll?: boolean;
    /** Mode `nav` : barre au-dessus de la section (filtre, actions de page). */
    toolbar?: Snippet;
    /** Direction B : bloc sous le titre de page (chiffres clés <SettingStats>). Avec `nav="tabs"`, titre et bloc
     *  sont posés au-dessus de la barre d'onglets. */
    intro?: Snippet;
    /** Boutons de la page, à droite du titre (avec `heading`). */
    actions?: Snippet;
    class?: string;
    children?: Snippet;
  }

  let { title, description, heading = false, fit = false, cols = 2, nav = false, showAll = false, toolbar, intro, actions, class: cls = "", children }: Props = $props();

  // La page ne change jamais de mode après montage : `nav` et `title` sont lus une fois.
  const navState = (() => (nav ? new SettingNav(title, () => showAll, nav === true || nav === "anchors") : null))();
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
    {#if heading || intro}
      <div class="sp-t-head">
        {#if heading}{@render pageHead()}{/if}
        {@render intro?.()}
      </div>
    {/if}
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
  <!-- Page des Paramètres : toutes les sections à la suite (une seule zone qui défile) et, à droite, le sommaire
       « Sur cette page » qui y mène et suit le défilement. -->
  <section class={["sp-a", heading && "sp-a--heading", cls]} aria-label={title}>
    <div class="sp-a-body" bind:this={bodyEl} onscroll={onBodyScroll}>
      {#if heading}{@render pageHead()}{/if}
      {@render intro?.()}
      {#if toolbar}<div class="sp-n-toolbar">{@render toolbar()}</div>{/if}
      {@render children?.()}
    </div>
    <!-- Sommaire à partir de trois sections : pour deux, il répète ce qu'on voit déjà à l'écran. -->
    {#if navState.entries.length > 2}
      <nav class="sp-a-toc" aria-label="Sur cette page — {title}">
        <span class="sp-a-toc-cap">Sur cette page</span>
        {#each navState.entries as e (e.uid)}
          {@const on = navState.active === e}
          <Button
            variant="ghost"
            class="sp-a-item {on ? 'sp-a-item--on' : ''}"
            aria-current={on ? "location" : undefined}
            data-nav-uid={e.uid}
            onclick={() => pick(e)}
          >{e.title}</Button>
        {/each}
      </nav>
    {/if}
  </section>
{:else}
  <!-- Page de réglages : une suite de <SettingGroup>. `title` = nom accessible de la région (la barre de titre de la fenêtre porte déjà « Groupe › Section »). -->
  <section class={["sp", fit && "sp--fit", cls]} aria-label={title} style:--sp-cols={fit ? cols : undefined}>
    {#if heading}{@render pageHead()}{/if}
    {@render intro?.()}
    {@render children?.()}
  </section>
{/if}

{#snippet pageHead()}
  <header class="sp-head">
    <h1>{title}</h1>
    {#if description}<p>{description}</p>{/if}
    {#if actions}<div class="sp-head-acts">{@render actions()}</div>{/if}
  </header>
{/snippet}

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

  /* Barre d'outils de page (filtre des Raccourcis…), au-dessus des sections. */
  .sp-n-toolbar { flex: none; display: flex; align-items: center; gap: var(--sp-4); }

  /* ── Page des Paramètres : sections à la suite + sommaire à droite ─────────────────────────────────────────── */
  /* Pleine ligne (sinon une colonne remonterait à côté) ; seule la description garde une largeur de lecture. */
  .sp-head { min-width: 0; margin-bottom: calc(var(--sp-1) - var(--sp-2)); }
  .sp-head :global(p) { max-width: 780px; }
  .sp-head h1 { margin: 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; color: var(--color-text); }
  .sp-head p { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .sp-head:has(> .sp-head-acts) { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: var(--sp-6); }
  .sp-head-acts { grid-column: 2; grid-row: 1 / span 2; align-self: center; display: flex; gap: var(--sp-4); }
  .sp--fit > .sp-head { grid-column: 1 / -1; margin-bottom: 0; }
  .sp-a { width: 100%; height: 100%; min-height: 0; display: flex; }
  .sp-a-body {
    flex: 1 1 0; min-width: 0; min-height: 0; overflow-y: auto; box-sizing: border-box; scroll-padding-top: var(--sp-6);
    padding: var(--win-pad-page, 28px 32px 40px);
    /* Les colonnes de la page (SettingColumn, ou SettingSection posées à plat) se partagent toute la largeur, à parts
       égales, et passent les unes sous les autres sous 440 px chacune. Le reste (titre, barre, contenu libre) prend une
       ligne entière. Même grammaire pour Encodage, Nommage et Paramètres. */
    display: flex; flex-wrap: wrap; align-content: flex-start; align-items: flex-start; gap: var(--sp-7) var(--sp-6);
  }
  .sp-a-body > :global(*) { flex: 1 1 100%; min-width: 0; }
  .sp-a-body > :global(.sc), .sp-a-body :global(.ss:not(.sc .ss, .ss .ss)) { flex: 1 1 min(100%, 440px); min-width: 0; }
  .sp-a-body > :global(.sc) { overflow: visible; gap: var(--sp-7); }
  /* Une liste « fill » (historique, sauvegardes) ne peut plus prendre « le reste » d'une page qui défile : hauteur bornée. */
  .sp-a-body :global(.sg--fill) { flex: none; }
  .sp-a-body :global(.sg--fill > .sg-body) { flex: none; max-height: 420px; }
  .sp-a-toc {
    flex: none; width: 184px; min-height: 0; overflow-y: auto; outline: none; box-sizing: border-box;
    display: flex; flex-direction: column; gap: 1px; padding: var(--sp-7) var(--sp-5) var(--sp-5) var(--sp-4);
    border-left: 1px solid var(--color-border);
  }
  .sp-a-toc-cap { padding: 0 var(--sp-4) var(--sp-3); font-size: var(--fs-2xs); font-weight: 600; color: var(--color-subtext2); }
  .sp-a-toc :global(.btn.sp-a-item) {
    position: relative; flex: none; justify-content: flex-start; width: 100%; height: var(--ctl-h-sm); min-height: 0;
    padding: 0 var(--sp-4); border: 0; background: transparent;
    font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); text-align: left;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .sp-a-toc :global(.btn.sp-a-item:hover) { color: var(--color-text); }
  /* Section repérée : texte plein + trait d'accent fin à gauche. */
  .sp-a-toc :global(.btn.sp-a-item--on) { color: var(--color-text); }
  .sp-a-toc :global(.btn.sp-a-item--on::before) {
    content: ""; position: absolute; left: 0; top: var(--sp-2); bottom: var(--sp-2); width: 2px; border-radius: 1px; background: var(--color-accent);
  }
  @container win (max-width: 900px) {
    .sp-a-toc { display: none; }
  }

  /* ── Navigation en barre au-dessus ─────────────────────────────────────────────────────────────────────────── */
  /* Fenêtre basse : titre et chiffres clés prennent la hauteur ; le contenu garde un minimum et la page défile. */
  .sp-t { width: 100%; height: 100%; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; }
  /* Titre de page et chiffres clés au-dessus des onglets (direction B) ; même marge que le contenu. */
  .sp-t-head {
    flex: none; display: flex; flex-direction: column; gap: var(--sp-6);
    padding: var(--win-pad-page, 28px 32px 40px); padding-bottom: var(--sp-6);
  }
  .sp-t-head > .sp-head { margin-bottom: 0; }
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
    flex: 1 0 var(--page-tabs-body-min); min-width: 0; min-height: var(--page-tabs-body-min); overflow-y: auto; box-sizing: border-box;
    padding: var(--win-pad-page, 28px 32px 40px); display: flex; flex-direction: column; gap: var(--win-gap, 24px);
  }
  /* Page continue : une section atteinte par la barre s'arrête un peu sous le bord. */
  .sp-t-body--scroll { scroll-padding-top: var(--sp-6); }
  .sp-t-body :global(.sc) { display: contents; }
  /* Zone étroite : les colonnes d'un onglet s'empilent. Sections et cartes gardent alors leur hauteur naturelle (sinon
     elles s'écrasent et leurs contenus se chevauchent), et la page n'a qu'un seul défilement. */
  @container win (max-width: 1000px) {
    .sp-t-body { flex: none; overflow: visible; }
    .sp-t-body :global(.ss--fill), .sp-t-body :global(.sg--fill), .sp-t-body :global(.sg--fill > .sg-body) { flex: none; }
  }
</style>
