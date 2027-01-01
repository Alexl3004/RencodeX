<!--
  LotSide — panneau de droite des écrans du lot : deux onglets, celui de l'écran (réglages, activité, bilan) et l'inspecteur.
  Le second n'est pas rendu ici : c'est l'inspecteur de la page, resté monté, que la grille (+page.svelte) pose juste sous
  ces onglets. Même largeur que lui (séparateur commun), même repli (Ctrl+I).
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { PanelRightClose } from "@lucide/svelte";
  import { Button, Tabs } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
  import { withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { panelDomId, tabDomId } from "#lib/ui/tabsModel";

  let { label, children }: { label: string; children: Snippet } = $props();

  const PREFIX = "lot-side";
  // File vidée depuis la synthèse : plus rien à inspecter.
  const tabs = $derived([{ id: "lot", label }, ...(encoder.files.length > 0 ? [{ id: "file", label: "Inspecteur" }] : [])]);
  const tab = $derived(encoder.files.length > 0 ? inspectorPanel.lotTab : "lot");
</script>

{#if !inspectorPanel.collapsed}
  <aside class="lot-side" class:lot-side--file={tab === "file"} aria-label={label} style:width="{inspector.width}px">
    <div class="ls-tabs">
      <Tabs label="Panneau de droite" idPrefix={PREFIX} {tabs} activeId={tab} onChange={(id) => (inspectorPanel.lotTab = id as "lot" | "file")} />
      <Button variant="ghost" size="sm" class="ls-close" title={withShortcut("Masquer le panneau", "toggle-inspector")} aria-label="Masquer le panneau" onclick={() => inspectorPanel.set(true)}>
        <PanelRightClose class="ico" aria-hidden="true" />
      </Button>
    </div>
    {#if tab === "lot"}
      <div class="ls-body" role="tabpanel" id={panelDomId(PREFIX, "lot")} aria-labelledby={tabDomId(PREFIX, "lot")}>{@render children()}</div>
    {/if}
  </aside>
{/if}

<style>
  .lot-side {
    grid-column: 3; grid-row: 2 / -1; display: flex; flex-direction: column; box-sizing: border-box; min-height: 0; overflow: hidden;
    margin: var(--sp-5) var(--sp-5) var(--sp-5) 0; background: var(--color-layer-2);
    border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  /* Inspecteur affiché : ce cadre ne garde que les onglets, l'inspecteur le prolonge dessous. */
  .lot-side--file { grid-row: 2; margin-bottom: 0; border-bottom: 0; border-radius: var(--r-card) var(--r-card) 0 0; }
  .ls-tabs { flex: none; display: flex; align-items: center; padding: 0 var(--sp-3) 0 var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .ls-tabs :global(.tabs) { flex: 1 1 auto; border-bottom: 0; }
  .ls-tabs :global(.tab) { height: var(--ctl-h-lg); }
  .ls-tabs :global(.ls-close) { flex: none; padding: 0 var(--sp-3); color: var(--color-subtext); }
  .ls-body { flex: 1 1 0; min-height: 0; overflow-y: auto; }
</style>
