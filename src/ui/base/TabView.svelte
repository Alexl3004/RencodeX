<!--
  TabView — onglets internes d'une page de réglages : liste d'onglets (base/Tabs) + un panneau par onglet.

  Les panneaux restent TOUS montés ; seuls les inactifs sont `hidden` (display: none). Raisons :
    · l'état local (saisie en cours, règles dépliées, test de nom) survit au changement d'onglet ;
    · la recherche locale et la palette « Aller à » retrouvent une ligne même dans un onglet inactif :
      `revealElement` (searchHighlight.ts) envoie REVEAL_TAB_EVENT au panneau caché, qui active son onglet
      de façon synchrone (flushSync) avant le défilement ;
    · les `aria-controls` de la liste pointent toujours vers un panneau existant.
  Hors fenêtre, un panneau caché n'a pas de boîte. Dans une fenêtre d'outil (`data-surface="window"`), les panneaux sont
  EMPILÉS dans la même cellule de grille et les inactifs sont seulement invisibles : la hauteur de la fenêtre est celle
  de l'onglet le plus haut, donc elle ne saute plus au changement d'onglet (aucune mesure JS).

  La liste reste collée en haut de la zone qui défile (sticky), pour rester atteignable sur un petit viewport.
  Usage :
      {#snippet tabA()} …groupes… {/snippet}
      <TabView label="…" tabs={[{ id: "a", label: "A", content: tabA }, …]} bind:active />
-->
<script lang="ts">
  import { flushSync, type Snippet } from "svelte";
  import Tabs from "./Tabs.svelte";
  import { REVEAL_TAB_EVENT, panelDomId, resolveActiveTab, tabDomId } from "#lib/ui/tabsModel";

  interface TabViewItem { id: string; label: string; content: Snippet }
  interface Props {
    tabs: readonly TabViewItem[];
    /** Nom accessible de la liste d'onglets. */
    label: string;
    /** Onglet affiché (liable) ; inconnu ou absent → le premier. */
    active?: string;
    onChange?: (id: string) => void;
  }

  const uid = $props.id();
  let { tabs, label, active = $bindable(""), onChange }: Props = $props();

  const prefix = `tv-${uid}`;
  let current = $derived(resolveActiveTab(tabs, active));

  function select(id: string) {
    if (id === current) return;
    active = id;
    onChange?.(id);
  }

  /** Panneau caché dont une ligne doit être révélée : on active son onglet tout de suite (le DOM est à jour au retour). */
  function revealable(node: HTMLElement, id: string) {
    const handler = () => { select(id); flushSync(); };
    node.addEventListener(REVEAL_TAB_EVENT, handler);
    return { destroy: () => node.removeEventListener(REVEAL_TAB_EVENT, handler) };
  }
</script>

<div class="tv">
  <div class="tv-bar">
    <Tabs tabs={tabs} activeId={current} onChange={select} {label} idPrefix={prefix} />
  </div>
  <div class="tv-panels">
  {#each tabs as t (t.id)}
    <div
      class="tv-panel"
      role="tabpanel"
      id={panelDomId(prefix, t.id)}
      aria-labelledby={tabDomId(prefix, t.id)}
      data-tab-panel={t.id}
      hidden={t.id !== current}
      use:revealable={t.id}
    >
      {@render t.content()}
    </div>
  {/each}
  </div>
</div>

<style>
  .tv { display: flex; flex-direction: column; gap: var(--sp-5); min-width: 0; }
  /* Collée en haut de la zone qui défile ; fond opaque pour que le contenu passe dessous sans transparaître. */
  .tv-bar { position: sticky; top: 0; z-index: 2; background: var(--color-surface); }
  .tv-panel { display: flex; flex-direction: column; gap: var(--win-gap, 24px); min-width: 0; }
  .tv-panel[hidden] { display: none; }
  .tv-panels { display: contents; }
  :global([data-surface="window"]) .tv-panels { display: grid; min-width: 0; }
  :global([data-surface="window"]) .tv-panels > .tv-panel { grid-area: 1 / 1; }
  :global([data-surface="window"]) .tv-panels > .tv-panel[hidden] { display: flex; visibility: hidden; pointer-events: none; }
</style>
