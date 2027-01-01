<!--
  LotHead — tête des trois écrans du lot (revue avant encodage, lot en cours, synthèse), sur toute la largeur : titre et
  résumé (ServiceHeader, comme la file), puis onglets par état et, panneau de droite masqué, le bouton qui le rouvre.
-->
<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import { PanelRightOpen } from "@lucide/svelte";
  import { Button, Tabs } from "#components/base";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
  import { withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";

  let { title, detail, tabs, active = $bindable(), actions }: {
    title: string;
    detail: string;
    tabs: readonly { id: string; label: string; count: number }[];
    active: string;
    actions?: Snippet;
  } = $props();

  // Chaque écran s'ouvre sur son propre panneau, pas sur l'inspecteur.
  onMount(() => { inspectorPanel.lotTab = "lot"; });
  // L'onglet choisi a disparu (plus aucun fichier dans cet état) : retour à « Tous ».
  $effect(() => { if (!tabs.some((t) => t.id === active)) active = tabs[0].id; });
</script>

<header class="lot-head">
  <ServiceHeader {title} {detail} {actions} />
  <div class="lot-bar">
    <Tabs label="Filtrer par état" idPrefix="lot-state" {tabs} activeId={active} onChange={(id) => (active = id)} />
    {#if inspectorPanel.collapsed}
      <Button variant="ghost" size="sm" class="lot-show" title={withShortcut("Afficher le panneau", "toggle-inspector")} onclick={() => inspectorPanel.set(false)}>
        <PanelRightOpen class="ico" aria-hidden="true" />Afficher le panneau
      </Button>
    {/if}
  </div>
</header>

<style>
  .lot-head { grid-column: 1 / -1; grid-row: 1; min-width: 0; }
  .lot-head :global(.svh) { padding-block: var(--sp-4); }
  .lot-head :global(.svh .btn) { flex: none; }
  .lot-bar {
    display: flex; align-items: center; box-sizing: border-box; min-height: calc(var(--ctl-h-lg) + 1px);
    padding: 0 var(--sp-6); background: var(--color-layer-1); border-bottom: 1px solid var(--color-border);
  }
  .lot-bar :global(.tabs) { flex: 0 1 auto; border-bottom: 0; }
  .lot-bar :global(.tab) { height: var(--ctl-h-lg); font-size: var(--fs-body-lg); }
  .lot-bar :global(.lot-show) { flex: none; margin-left: auto; height: var(--ctl-h-md); font-weight: 400; color: var(--color-subtext); }
  .lot-bar :global(.lot-show:hover) { color: var(--color-text); }
</style>
