<!-- AppearanceQueueGroup.svelte — Paramètres › Apparence › Affichage de la file : ce que l'on voit de chaque fichier en
     liste (colonnes, infos de la sous-ligne, miniature, lignes alternées, progression) et en grille (infos sous l'image,
     format de l'image, badges, espacement). Aperçu en direct à droite : de vraies lignes / cellules, rendues à partir
     des fichiers de la file (rien n'est modifié : les clics de l'aperçu sont neutralisés).
     Le titre du groupe et des lignes sont des ancres de recherche (settingsIndex.ts). -->
<script lang="ts">
  import { Check, RotateCcw } from "@lucide/svelte";
  import { Button, Note, Segmented, SettingGroup, SettingRow, Switch } from "#components/base";
  import FileListRow from "#components/fileTable/FileListRow.svelte";
  import FileTile from "#components/fileTable/FileTile.svelte";
  import ColumnHeader from "#components/fileTable/ColumnHeader.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { queueLayout } from "#lib/stores/app/queueLayout.svelte";
  import {
    GRID_GAP_OPTIONS, LIST_COLUMNS, LIST_PROGRESS_OPTIONS, LIST_THUMB_OPTIONS, SUBLINE_FIELDS, TILE_BADGES, TILE_FIELDS,
    TILE_IMAGE_OPTIONS, isDefaultQueueDisplay, type GridGap, type ListProgress, type ListThumb, type TileImage,
  } from "#lib/stores/app/queueDisplayModel";

  type Tab = "list" | "grid";
  let tab = $state<Tab>(queueLayout.value);
  const TABS = [{ id: "list" as Tab, label: "Liste" }, { id: "grid" as Tab, label: "Grille" }];

  const d = $derived(queueLayout.display);
  /** Aperçu : les premiers fichiers analysés de la file (trois lignes pour voir l'alternance, deux cellules). */
  const sample = $derived(encoder.files.filter((f) => f.status !== "analysing").slice(0, 3));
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

<SettingGroup boxed wide title="Affichage de la file" description="Ce que montre chaque fichier, en liste et en grille. L'aperçu suit vos choix.">
  <div class="qd sg-flush">
    <div class="qd-set">
      <div class="qd-tabs"><Segmented label="Disposition à régler" options={TABS} value={tab} onchange={(v: Tab) => (tab = v)} /></div>
      <div class="qd-rows">
        {#if tab === "list"}
          <SettingRow title="Colonnes" description="Nom et État restent toujours affichés. Les colonnes disparaissent aussi d'elles-mêmes si la liste est étroite." stacked>
            {@render chips("listCols", LIST_COLUMNS)}
          </SettingRow>
          <SettingRow title="Infos de la sous-ligne" description="En mode deux lignes, sous le nom. En une ligne, elles restent dans l'infobulle." stacked>
            {@render chips("subline", SUBLINE_FIELDS)}
          </SettingRow>
          <SettingRow title="Miniature" description="Image à gauche du nom : capture du fichier, ou affiche TMDB de l'œuvre (capture si l'œuvre n'est pas identifiée).">
            <Segmented label="Miniature dans la liste" options={LIST_THUMB_OPTIONS} value={d.listThumb} onchange={(v: ListThumb) => queueLayout.setDisplay({ listThumb: v })} />
          </SettingRow>
          <SettingRow title="Lignes alternées" description="Un fond léger une ligne sur deux, pour suivre les longues listes.">
            <Switch checked={d.zebra} label="Lignes alternées" onchange={(v) => queueLayout.setDisplay({ zebra: v })} />
          </SettingRow>
          <SettingRow title="Progression" description="Fichier en cours : petite barre dans la colonne État, ou toute la ligne qui se remplit.">
            <Segmented label="Progression dans la liste" options={LIST_PROGRESS_OPTIONS} value={d.listProgress} onchange={(v: ListProgress) => queueLayout.setDisplay({ listProgress: v })} />
          </SettingRow>
        {:else}
          <SettingRow title="Infos sous l'image" description="Le titre d'épisode suit « Titre dans les lignes » (menu de la file)." stacked>
            {@render chips("tileFields", TILE_FIELDS)}
          </SettingRow>
          <SettingRow title="Image" description="Capture du fichier, ou affiche TMDB de l'œuvre (capture si l'œuvre n'est pas identifiée).">
            <Segmented label="Image de la grille" options={TILE_IMAGE_OPTIONS} value={d.tileImage} onchange={(v: TileImage) => queueLayout.setDisplay({ tileImage: v })} />
          </SettingRow>
          <SettingRow title="Badges sur l'image" description="Petites pastilles posées sur l'image." stacked>
            {@render chips("tileBadges", TILE_BADGES)}
          </SettingRow>
          <SettingRow title="Espacement" description="Écart entre les éléments de la grille.">
            <Segmented label="Espacement de la grille" options={GRID_GAP_OPTIONS} value={d.gridGap} onchange={(v: GridGap) => queueLayout.setDisplay({ gridGap: v })} />
          </SettingRow>
        {/if}
      </div>
      <div class="qd-foot">
        <Button variant="secondary" size="sm" disabled={isDefaultQueueDisplay(d)} onclick={() => queueLayout.resetDisplay()}><RotateCcw class="ico-sm" aria-hidden="true" /> Rétablir l'affichage par défaut</Button>
      </div>
    </div>

    <!-- Aperçu en direct : les composants de la file eux-mêmes ; mêmes jetons d'affichage (html[data-qd]). -->
    <section class="qd-prev" aria-label="Aperçu de l'affichage">
      <p class="qd-prev-cap">Aperçu · {tab === "list" ? "liste" : "grille"}</p>
      {#if sample.length === 0}
        <Note>Ajoutez des fichiers à la file pour voir l'aperçu.</Note>
      {:else if tab === "list"}
        <div class="qd-prev-box qd-prev-box--list" inert>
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
    </section>
  </div>
</SettingGroup>

<style>
  /* Réglages à gauche, aperçu à droite ; une colonne si la carte est étroite. */
  .qd { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); min-width: 0; }
  @container (max-width: 900px) { .qd { grid-template-columns: minmax(0, 1fr); } }
  .qd-set { min-width: 0; display: flex; flex-direction: column; border-right: 1px solid var(--color-border); }
  .qd-tabs { padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--row-line); }
  .qd-rows { display: flex; flex-direction: column; }
  .qd-rows > :global(.setting-row + .setting-row) { border-top: 1px solid var(--row-line); }
  .qd-foot { margin-top: auto; padding: var(--sp-4) var(--sp-5); border-top: 1px solid var(--row-line); }
  .qd-foot :global(.btn) { gap: var(--sp-2); }

  /* Pastilles à bascule : mêmes mesures que les puces de Mots exclus (filet, coche quand c'est affiché). */
  .qd-chips { display: flex; flex-wrap: wrap; gap: var(--sp-3); }
  .qd-chips :global(.btn.qd-chip) {
    min-height: var(--ctl-h-sm); gap: var(--sp-2); padding: 0 var(--sp-4);
    border-radius: var(--radius-full); border: 1px solid transparent;
    font-size: var(--fs-xs); font-weight: 400; color: var(--color-text); background-color: var(--color-layer-2);
  }
  .qd-chips :global(.btn.qd-chip--off) { color: var(--color-subtext); border: 1px dashed var(--color-border2); background-color: transparent; }
  .qd-chips :global(.btn.qd-chip--off:hover:not(:disabled)) { color: var(--color-text); }

  .qd-prev { min-width: 0; display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-5); background: var(--color-layer-0); }
  .qd-prev-cap { margin: 0; font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .qd-prev-box { min-width: 0; overflow: hidden; border: 1px solid var(--color-border); border-radius: var(--r-card); background: var(--color-layer-0); }
  /* Grille : deux cellules, à la largeur qu'elles auraient dans la file (taille 100 %). */
  .qd-prev-box--grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); max-width: 640px; padding: var(--sp-2); }
  .qd-prev-grid--tiles { max-width: 360px; }
</style>
