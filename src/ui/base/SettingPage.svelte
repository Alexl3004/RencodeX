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
    /** Navigation interne : une liste à gauche (un libellé par <SettingGroup> de la page) ; seule la section choisie
     *  est affichée. Les <SettingColumn> deviennent transparentes. Voir #lib/ui/settingNav.svelte. */
    nav?: boolean;
    /** Mode `nav` : toutes les sections visibles (filtre de recherche actif). */
    showAll?: boolean;
    /** Mode `nav` : barre au-dessus de la section (filtre, actions de page). */
    toolbar?: Snippet;
    class?: string;
    children?: Snippet;
  }

  let { title, fit = false, cols = 2, nav = false, showAll = false, toolbar, class: cls = "", children }: Props = $props();

  // La page ne change jamais de mode après montage : `nav` et `title` sont lus une fois.
  const navState = (() => (nav ? new SettingNav(title, () => showAll) : null))();
  provideSettingNav(navState);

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
    navState.select(entry);
    (e.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-nav-uid="${next}"]`)?.focus();
  }
</script>

{#if navState}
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
</style>
