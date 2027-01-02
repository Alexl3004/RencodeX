<!-- AppearanceQueueGroup.svelte — Paramètres › Apparence › File d'attente : ce que l'on voit de chaque fichier en
     liste (colonnes, infos de la sous-ligne, miniature, lignes alternées, progression) et en grille (infos sous l'image,
     format de l'image, badges, espacement). Aperçu en direct à droite : de vraies lignes / cellules, rendues à partir
     des fichiers de la file (rien n'est modifié : les clics de l'aperçu sont neutralisés).
     Les libellés sont des ancres de recherche (settingsIndex.ts). -->
<script lang="ts">
  import { Check } from "@lucide/svelte";
  import { Button, EmptyState, Segmented, Switch } from "#components/base";
  import FileListRow from "#components/fileTable/FileListRow.svelte";
  import FileTile from "#components/fileTable/FileTile.svelte";
  import ColumnHeader from "#components/fileTable/ColumnHeader.svelte";
  import GridSizeControls from "#components/fileTable/GridSizeControls.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { exampleFile } from "#lib/exampleFile.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import type { ListLines } from "#lib/stores/appearance/appearanceModel";
  import { queueLayout } from "#lib/stores/app/queueLayout.svelte";
  import {
    GRID_GAP_OPTIONS, LIST_COLUMNS, LIST_PROGRESS_OPTIONS, LIST_THUMB_OPTIONS, SUBLINE_FIELDS, TILE_BADGES, TILE_FIELDS,
    TILE_IMAGE_OPTIONS, isDefaultQueueDisplay, type GridGap, type ListProgress, type ListThumb, type TileImage,
  } from "#lib/stores/app/queueDisplayModel";

  import { untrack } from "svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { queueView } from "#lib/ui/settingCells";
  import ServiceFoot from "./service/ServiceFoot.svelte";
  import ServiceGrid from "./service/ServiceGrid.svelte";
  import ServicePanel from "./service/ServicePanel.svelte";
  import ServiceRow from "./service/ServiceRow.svelte";

  type Tab = "list" | "grid";
  let tab = $state<Tab>(queueLayout.value);
  const LIST_LINES: { id: ListLines; label: string }[] = [{ id: "one", label: "Une ligne" }, { id: "two", label: "Deux lignes" }];
  const TABS = [{ id: "list" as Tab, label: "Liste" }, { id: "grid" as Tab, label: "Grille" }];

  // Réglage cherché : affiche la disposition qui le porte.
  $effect(() => {
    const p = windows.pendingAnchor;
    const wanted = p?.id === "settings-appearance" ? queueView(p.anchor) : null;
    if (wanted) untrack(() => (tab = wanted));
  });

  const d = $derived(queueLayout.display);
  /** Aperçu : le fichier pris en exemple, puis les premiers de la file (quatre lignes pour voir l'alternance, deux cellules). */
  const sample = $derived([...(exampleFile.file ? [exampleFile.file] : []), ...encoder.files.filter((f) => f.status !== "analysing" && f.path !== exampleFile.file?.path)].slice(0, 4));
  const noop = () => {};
</script>

{#snippet chips<K extends "listCols" | "subline" | "tileFields" | "tileBadges">(group: K, items: readonly { id: string; label: string; hint?: string }[])}
  <div class="qd-chips" role="group">
    {#each items as it (it.id)}
      {@const on = (d[group] as Record<string, boolean>)[it.id]}
      <Button
        variant="ghost"
        size="sm"
        class={["qd-chip", !on && "qd-chip--off"].filter(Boolean).join(" ")}
        aria-pressed={on}
        title={it.hint}
        onclick={() => queueLayout.toggleDisplay(group, it.id as keyof (typeof d)[K], !on)}
      >{#if on}<Check class="ico-sm" aria-hidden="true" />{/if}{it.label}</Button>
    {/each}
  </div>
{/snippet}

<ServiceGrid cols="pair">
  <ServicePanel title="Ce qui s'affiche" note="Chaque vue garde ses propres choix">
    <ServiceRow label="Vue réglée">
      <Segmented label="Vue réglée" options={TABS} value={tab} onchange={(v: Tab) => (tab = v)} />
    </ServiceRow>
    {#if tab === "list"}
      <ServiceRow label="Lignes de la liste" detail="Une ligne : le nom seul, le reste dans l'infobulle" wrap>
        <Segmented label="Lignes de la liste" options={LIST_LINES} value={appearance.listLines} onchange={(v) => appearance.setListLines(v)} />
      </ServiceRow>
      <ServiceRow label="Colonnes" detail="Nom et État restent toujours affichés. Les colonnes disparaissent aussi d'elles-mêmes si la liste est étroite." wrap stacked>
        {@render chips("listCols", LIST_COLUMNS)}
      </ServiceRow>
      <ServiceRow label="Infos de la sous-ligne" detail="En mode deux lignes, sous le nom. En une ligne, elles restent dans l'infobulle." wrap stacked>
        {@render chips("subline", SUBLINE_FIELDS)}
      </ServiceRow>
      <ServiceRow label="Miniature" detail="Image à gauche du nom : capture du fichier, ou affiche TMDB de l'œuvre (capture si l'œuvre n'est pas identifiée)." wrap>
        <Segmented label="Miniature dans la liste" options={LIST_THUMB_OPTIONS} value={d.listThumb} onchange={(v: ListThumb) => queueLayout.setDisplay({ listThumb: v })} />
      </ServiceRow>
      <ServiceRow label="Lignes alternées" detail="Un fond léger une ligne sur deux, pour suivre les longues listes." wrap>
        <Switch checked={d.zebra} label="Lignes alternées" onchange={(v) => queueLayout.setDisplay({ zebra: v })} />
      </ServiceRow>
      <ServiceRow label="Progression" detail="Fichier en cours : barre sous la ligne, ou toute la ligne qui se remplit." wrap>
        <Segmented label="Progression dans la liste" options={LIST_PROGRESS_OPTIONS} value={d.listProgress} onchange={(v: ListProgress) => queueLayout.setDisplay({ listProgress: v })} />
      </ServiceRow>
    {:else}
      <ServiceRow label="Éléments par ligne" detail="Taille fixe : la taille choisie. Auto : chaque œuvre remplit sa ligne" wrap><GridSizeControls part="cols" size="md" /></ServiceRow>
      <ServiceRow label="Taille des éléments" detail="Ou de leur image, avec un nombre par ligne" wrap><GridSizeControls part="scale" /></ServiceRow>
      <ServiceRow label="Infos sous l'image" detail="Le titre d'épisode suit « Titre dans les lignes » (menu de disposition de la file)." wrap stacked>
        {@render chips("tileFields", TILE_FIELDS)}
      </ServiceRow>
      <ServiceRow label="Image" detail="Capture du fichier, ou affiche TMDB de l'œuvre (capture si l'œuvre n'est pas identifiée)." wrap>
        <Segmented label="Image de la grille" options={TILE_IMAGE_OPTIONS} value={d.tileImage} onchange={(v: TileImage) => queueLayout.setDisplay({ tileImage: v })} />
      </ServiceRow>
      <ServiceRow label="Badges sur l'image" detail="Petites pastilles posées sur l'image." wrap stacked>
        {@render chips("tileBadges", TILE_BADGES)}
      </ServiceRow>
      <ServiceRow label="Espacement" detail="Écart entre les éléments de la grille." wrap>
        <Segmented label="Espacement de la grille" options={GRID_GAP_OPTIONS} value={d.gridGap} onchange={(v: GridGap) => queueLayout.setDisplay({ gridGap: v })} />
      </ServiceRow>
    {/if}
    <ServiceFoot><Button variant="ghost" disabled={isDefaultQueueDisplay(d)} title="Rétablit le contenu de la liste et de la grille" onclick={() => queueLayout.resetDisplay()}>Valeurs par défaut</Button></ServiceFoot>
  </ServicePanel>

  <!-- Aperçu en direct : les composants de la file eux-mêmes ; mêmes jetons d'affichage (html[data-qd]). -->
  <ServicePanel title="Aperçu" note="Le fichier choisi en haut à droite, puis les premiers de la file">
    {#if sample.length === 0}
      <EmptyState variant="zone" title="Aucun fichier dans la file" description="Ajoutez des fichiers pour voir l'aperçu." />
    {:else if tab === "list"}
      <div class="qd-prev-box" inert>
        <ColumnHeader sort={{ key: null, dir: "asc" }} onsort={noop} />
        <div role="listbox" aria-label="Aperçu de la liste">
          {#each sample as file, i (file.path)}
            <FileListRow
              {file}
              isCurrentEncoding={false}
              isPending={false}
              isFocused={false}
              dropEdge={null}
              isBeingDragged={false}
              reorderable={false}
              editing={false}
              odd={i % 2 === 1}
              onrowclick={noop}
              onrowdblclick={noop}
              onrowcontextmenu={noop}
              onarmdrag={noop}
              onstartrename={noop}
              oncommitrename={noop}
              oncancelrename={noop}
            />
          {/each}
        </div>
      </div>
    {:else}
      <div class="qd-prev-box qd-prev-box--grid qd-prev-grid--{queueLayout.gridStyle}" inert>
        {#each sample.slice(0, 2) as file (file.path)}
          <FileTile {file} isCurrentEncoding={false} isPending={false} isFocused={false} variant={queueLayout.gridStyle} onclick={noop} ondblclick={noop} oncontextmenu={noop} />
        {/each}
      </div>
    {/if}
  </ServicePanel>
</ServiceGrid>

<style>
  /* Pastilles à bascule : mêmes mesures que les puces de Mots exclus (filet, coche quand c'est affiché). */
  .qd-chips { display: flex; flex-wrap: wrap; gap: var(--sp-3); }
  .qd-chips :global(.btn.qd-chip) {
    min-height: var(--ctl-h-sm); gap: var(--sp-2); padding: 0 var(--sp-4);
    border-radius: var(--radius-full); border: 1px solid transparent;
    font-size: var(--fs-xs); font-weight: 400; color: var(--color-text); background-color: var(--color-layer-2);
  }
  .qd-chips :global(.btn.qd-chip--off) { color: var(--color-subtext); border: 1px dashed var(--color-border2); background-color: transparent; }
  .qd-chips :global(.btn.qd-chip--off:hover:not(:disabled)) { color: var(--color-text); }

  .qd-prev-box { flex: 1 0 auto; align-content: start; min-width: 0; margin-top: var(--sp-5); overflow: hidden; border: 1px solid var(--color-border); border-radius: var(--r-ctl); background: var(--color-layer-0); }
  /* Grille : deux cellules, à la largeur qu'elles auraient dans la file (taille 100 %). */
  .qd-prev-box--grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-4); padding: var(--sp-4); }
</style>
