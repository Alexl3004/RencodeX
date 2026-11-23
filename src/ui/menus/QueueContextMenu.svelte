<!--
  QueueContextMenu — clic droit dans le vide de la file (sous les lignes, entre les tuiles, liste vide).
  Ajouter, affichage (liste / grille, disposition et taille), tri, groupement, replier / déplier, sélection, nettoyage.
  Remplace le menu global à cet endroit. Présentation seulement : les réglages et actions viennent de FileTable.
-->
<script lang="ts" generics="S extends string, G extends string">
  import {
    FilePlus2, FolderSearch, List, LayoutGrid, ArrowUpDown, Layers, ChevronsDownUp, ChevronsUpDown, ListChecks, Eraser, Trash2,
  } from "@lucide/svelte";
  import ShortcutKbd from "#components/ShortcutKbd.svelte";
  import { Menu, MenuItem, MenuSeparator } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { queueLayout, type GridSize, type GridStyle } from "#lib/stores/app/queueLayout.svelte";

  type Opt<T> = readonly { id: T; label: string }[];
  type Props = {
    menu: { x: number; y: number } | null;
    onclose: () => void;
    sortOptions: Opt<S>;
    sortChoice: S | "column";
    onsort: (id: S) => void;
    groupOptions: Opt<G>;
    groupBy: G;
    ongroup: (id: G) => void;
    gridStyleOptions: Opt<GridStyle>;
    gridSizeOptions: Opt<GridSize>;
    grouped: boolean;
    allCollapsed: boolean;
    noneCollapsed: boolean;
    oncollapseAll: () => void;
    onexpandAll: () => void;
    doneCount: number;
    onclearTable: () => void;
  };
  let {
    menu, onclose, sortOptions, sortChoice, onsort, groupOptions, groupBy, ongroup, gridStyleOptions, gridSizeOptions,
    grouped, allCollapsed, noneCollapsed, oncollapseAll, onexpandAll, doneCount, onclearTable,
  }: Props = $props();

  let sub = $state<string | null>(null);
  $effect(() => { void menu; sub = null; });

  const hasFiles = $derived(encoder.files.length > 0);
  const grid = $derived(queueLayout.value === "grid");
  const FLY_LABEL: Record<string, string> = { grid: "Grille", sort: "Trier par", group: "Grouper par" };

  function act(fn: () => void) {
    onclose();
    fn();
  }
  /** Mêmes chemins que le clavier (ShortcutManager) : mêmes gardes, un seul code. */
  function run(id: string) {
    act(() => window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: id })));
  }
</script>

{#if menu}
  <Menu x={menu.x} y={menu.y} {onclose} bind:sub flyLabel={sub ? FLY_LABEL[sub] : undefined} label="File d'attente">
    <MenuItem reserve="check" disabled={encoder.encoding} onclick={() => run("add-files")}>
      <FilePlus2 class="ico-sm shrink-0" /> Ajouter des fichiers… <ShortcutKbd id="add-files" />
    </MenuItem>
    <MenuItem reserve="check" disabled={encoder.encoding} onclick={() => run("scan-folder")}>
      <FolderSearch class="ico-sm shrink-0" /> Scanner un dossier… <ShortcutKbd id="scan-folder" />
    </MenuItem>

    <MenuSeparator />

    <MenuItem checked={!grid} onclick={() => act(() => queueLayout.set("list"))}>
      <List class="ico-sm shrink-0" /> Liste
    </MenuItem>
    <MenuItem checked={grid} onclick={() => act(() => queueLayout.set("grid"))}>
      <LayoutGrid class="ico-sm shrink-0" /> Grille
    </MenuItem>
    {#if grid}
      <MenuItem reserve="check" sub="grid" expanded={sub === "grid"}
        value={`${gridStyleOptions.find((o) => o.id === queueLayout.gridStyle)?.label ?? ""} · ${gridSizeOptions.find((o) => o.id === queueLayout.gridSize)?.label ?? ""}`}
        onclick={() => (sub = "grid")}>
        <LayoutGrid class="ico-sm shrink-0" /> Disposition
      </MenuItem>
    {/if}

    <MenuSeparator />

    <MenuItem reserve="check" sub="sort" expanded={sub === "sort"} disabled={!hasFiles}
      value={sortOptions.find((o) => o.id === sortChoice)?.label ?? "Colonne"} onclick={() => (sub = "sort")}>
      <ArrowUpDown class="ico-sm shrink-0" /> Trier
    </MenuItem>
    <MenuItem reserve="check" sub="group" expanded={sub === "group"} disabled={!hasFiles}
      value={groupOptions.find((o) => o.id === groupBy)?.label} onclick={() => (sub = "group")}>
      <Layers class="ico-sm shrink-0" /> Grouper
    </MenuItem>
    {#if grouped}
      <MenuItem reserve="check" disabled={allCollapsed} onclick={() => act(oncollapseAll)}>
        <ChevronsDownUp class="ico-sm shrink-0" /> Tout replier <ShortcutKbd id="queue-collapse-all" />
      </MenuItem>
      <MenuItem reserve="check" disabled={noneCollapsed} onclick={() => act(onexpandAll)}>
        <ChevronsUpDown class="ico-sm shrink-0" /> Tout déplier <ShortcutKbd id="queue-expand-all" />
      </MenuItem>
    {/if}

    {#if hasFiles}
      <MenuSeparator />
      <MenuItem reserve="check" onclick={() => run("select-all")}>
        <ListChecks class="ico-sm shrink-0" /> Tout sélectionner <ShortcutKbd id="select-all" />
      </MenuItem>
      <MenuItem reserve="check" disabled={doneCount === 0} onclick={() => act(() => encoder.clearDone())}>
        <Eraser class="ico-sm shrink-0" /> Retirer les terminés{doneCount > 0 ? ` (${doneCount})` : ""} <ShortcutKbd id="queue-clear-done" />
      </MenuItem>
      <MenuItem reserve="check" danger disabled={encoder.encoding} title="Retirer tous les fichiers de la liste (Ctrl+Z pour annuler)" onclick={() => act(onclearTable)}>
        <Trash2 class="ico-sm shrink-0" /> Vider le tableau
      </MenuItem>
    {/if}

    {#snippet fly()}
      {#if sub === "grid"}
        {#each gridStyleOptions as o (o.id)}
          <MenuItem checked={queueLayout.gridStyle === o.id} onclick={() => act(() => queueLayout.setGridStyle(o.id))}>{o.label}</MenuItem>
        {/each}
        <MenuSeparator />
        {#each gridSizeOptions as o (o.id)}
          <MenuItem checked={queueLayout.gridSize === o.id} onclick={() => act(() => queueLayout.setGridSize(o.id))}>Taille {o.label.toLowerCase()}</MenuItem>
        {/each}
      {:else if sub === "sort"}
        {#each sortOptions as o (o.id)}
          <MenuItem checked={sortChoice === o.id} onclick={() => act(() => onsort(o.id))}>{o.label}</MenuItem>
        {/each}
      {:else if sub === "group"}
        {#each groupOptions as o (o.id)}
          <MenuItem checked={groupBy === o.id} onclick={() => act(() => ongroup(o.id))}>{o.label}</MenuItem>
        {/each}
      {/if}
    {/snippet}
  </Menu>
{/if}
