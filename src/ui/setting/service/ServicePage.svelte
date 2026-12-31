<!-- ServicePage.svelte — page de réglages à en-tête d'état : <ServiceHeader> fixe, onglets facultatifs, puis des panneaux
     (<ServicePanel>) qui occupent toute la fenêtre. Trop petite, la page défile. -->
<script lang="ts" generics="T extends string">
  import type { Snippet } from "svelte";
  import { Tabs } from "#components/base";
  import WindowBody from "#components/windows/WindowBody.svelte";
  import { panelDomId, tabDomId } from "#lib/ui/tabsModel";

  let { header, tabs, tab, ontab, label, idPrefix = "service", children }: {
    header: Snippet;
    tabs?: readonly { id: T; label: string }[];
    tab?: T;
    ontab?: (id: T) => void;
    /** Nom de la page (liste d'onglets). */
    label: string;
    idPrefix?: string;
    children: Snippet;
  } = $props();
</script>

{#snippet top()}
  {@render header()}
  {#if tabs && tab}
    <div class="tabs"><Tabs {tabs} activeId={tab} onChange={(id) => ontab?.(id as T)} {label} {idPrefix} /></div>
  {:else}
    <div class="line"></div>
  {/if}
{/snippet}

<WindowBody header={top}>
  {#if tabs && tab}
    <div class="page" id={panelDomId(idPrefix, tab)} role="tabpanel" aria-labelledby={tabDomId(idPrefix, tab)}>{@render children()}</div>
  {:else}
    <div class="page">{@render children()}</div>
  {/if}
</WindowBody>

<style>
  .tabs { padding: 0 var(--sp-6); background: var(--color-layer-1); border-bottom: 1px solid var(--color-border); }
  .tabs :global(.tabs) { border-bottom: 0; }
  .tabs :global(.tab) { height: var(--ctl-h-lg); font-size: var(--fs-body-lg); }
  .line { flex: none; height: 1px; background: var(--color-border); }
  .page { box-sizing: border-box; min-height: 100%; display: flex; flex-direction: column; padding: var(--sp-6); }
</style>
