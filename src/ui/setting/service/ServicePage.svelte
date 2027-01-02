<!-- ServicePage.svelte — page de réglages à en-tête d'état : <ServiceHeader> fixe, onglets facultatifs, puis des panneaux
     (<ServicePanel>) qui occupent toute la fenêtre. Trop petite, la page défile. -->
<script lang="ts" generics="T extends string">
  import type { Snippet } from "svelte";
  import { Tabs } from "#components/base";
  import ExampleFilePicker from "./ExampleFilePicker.svelte";
  import { exampleFile } from "#lib/exampleFile.svelte";
  import WindowBody from "#components/windows/WindowBody.svelte";
  import { panelDomId, tabDomId } from "#lib/ui/tabsModel";

  let { header, tools, example = false, tabs, tab, ontab, label, idPrefix = "service", footer, children }: {
    header: Snippet;
    /** Filtres de la page, à droite sur la ligne des onglets. */
    tools?: Snippet;
    /** La page montre un fichier de la file : sélecteur commun, à droite sur la même ligne. */
    example?: boolean;
    tabs?: readonly { id: T; label: string }[];
    tab?: T;
    ontab?: (id: T) => void;
    /** Nom de la page (liste d'onglets). */
    label: string;
    idPrefix?: string;
    /** Barre d'enregistrement (<ServiceSave>), fixe en bas. */
    footer?: Snippet;
    children: Snippet;
  } = $props();

  const picker = $derived(example && exampleFile.file !== null);
</script>

{#snippet top()}
  {@render header()}
  {#if (tabs && tab) || tools || picker}
    <div class="tabs">
      {#if tabs && tab}<Tabs {tabs} activeId={tab} onChange={(id) => ontab?.(id as T)} {label} {idPrefix} />{/if}
      {#if tools || picker}<div class="tools">{#if picker}<ExampleFilePicker />{/if}{@render tools?.()}</div>{/if}
    </div>
  {:else}
    <div class="line"></div>
  {/if}
{/snippet}

<WindowBody header={top} {footer}>
  {#if tabs && tab}
    <div class="page" id={panelDomId(idPrefix, tab)} role="tabpanel" aria-labelledby={tabDomId(idPrefix, tab)}>{@render children()}</div>
  {:else}
    <div class="page">{@render children()}</div>
  {/if}
</WindowBody>

<style>
  .tabs { display: flex; flex-wrap: wrap; align-items: center; padding: 0 var(--sp-6); background: var(--color-layer-1); border-bottom: 1px solid var(--color-border); }
  .tabs :global(.tabs) { border-bottom: 0; }
  .tabs :global(.tab) { height: var(--ctl-h-lg); font-size: var(--fs-body-lg); }
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-6); min-height: var(--ctl-h-lg); margin-left: auto; padding: 0 var(--sp-3); }
  .line { flex: none; height: 1px; background: var(--color-border); }
  .page { box-sizing: border-box; min-height: 100%; display: flex; flex-direction: column; padding: var(--sp-6); }
</style>
