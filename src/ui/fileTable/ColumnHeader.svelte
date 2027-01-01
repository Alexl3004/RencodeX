<!--
  ColumnHeader — en-tête de colonnes de la liste de fichiers (audit UI S-1, étape a : en-tête statique + tri au clic).

  Reprend la grille de `FileListRow` (mêmes marges, mêmes largeurs de colonnes via `--col-*`)
  pour que chaque titre reste au-dessus de sa colonne. Un clic sur un titre suit le cycle de `nextSort` :
  croissant → décroissant → aucun tri (ordre de la file). `aria-sort` sur le titre de la colonne triée.
  `disabled` : liste vide (squelette seul, l'état vide ou l'analyse s'affichent dessous) — titres grisés, aucun tri possible.
  Les colonnes Taille et Sous-titres disparaissent aux mêmes largeurs que dans les lignes (requêtes de conteneur).
  Résolution : titre fixe (pas de clé de tri), affiché seulement en mode « une ligne », comme la colonne de FileListRow.
-->
<script lang="ts">
  import { ArrowUp, ArrowDown } from "@lucide/svelte";
  import Button from "#components/base/Button.svelte";
  import { DURATION_COLUMN, FILE_COLUMNS, ariaSortFor, sortHint, type FileColumn } from "#lib/fileTable/columns";
  import type { SortKey, SortState } from "#lib/fileTable/sortFilter";

  interface Props {
    sort: SortState;
    onsort: (key: SortKey) => void;
    disabled?: boolean;
  }
  let { sort, onsort, disabled = false }: Props = $props();

  const nameCol = FILE_COLUMNS[0];
  const sideCols = FILE_COLUMNS.slice(1);
  /** Colonne Durée (facultative, Affichage de la file) : triable, la clé de tri existe déjà. */
  const durationCol = DURATION_COLUMN;
</script>

{#snippet head(col: FileColumn)}
  <div class="chead-cell chead-{col.id}" role="columnheader" aria-sort={ariaSortFor(sort, col.sortKey)}>
    <Button
      variant="ghost"
      size="sm"
      class="chead-btn"
      title={disabled ? undefined : sortHint(sort, col)}
      {disabled}
      onclick={() => onsort(col.sortKey)}
    >
      <span>{col.label}</span>
      {#if disabled}
        <!-- Squelette : pas de flèche de tri. -->
      {:else if sort.key === col.sortKey}
        {#if sort.dir === "asc"}<ArrowUp class="chead-arrow" aria-hidden="true" />{:else}<ArrowDown class="chead-arrow" aria-hidden="true" />{/if}
      {:else}
        <!-- Indice de tri au survol / focus clavier : hors flux, donc sans décaler les libellés. -->
        <ArrowUp class="chead-arrow chead-arrow-ghost" aria-hidden="true" />
      {/if}
    </Button>
  </div>
{/snippet}

<div class="chead-wrap" role="none">
  <div class="chead" role="row">
    {@render head(nameCol)}
    <div class="chead-side" role="none">
      <div class="chead-cell chead-res" role="columnheader"><span class="chead-static">Résolution</span></div>
      {@render head(durationCol)}
      <div class="chead-cell chead-preset" role="columnheader"><span class="chead-static">Préréglage</span></div>
      {#each sideCols as col (col.id)}
        {@render head(col)}
      {/each}
    </div>
  </div>
</div>

<style>
  .chead-wrap {
    container-type: inline-size;
    container-name: frow;
    flex-shrink: 0;
    box-sizing: border-box;
    /* Sans fond : les titres sont posés au-dessus des panneaux d'œuvre. */
    margin-top: var(--sp-2);
  }
  /* Même grille que .frow (FileListRow) : mêmes marges. */
  .chead {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    column-gap: var(--sp-5);
    box-sizing: border-box;
    height: calc(var(--ctl-h-sm) + var(--sp-2));
    padding: 0 calc(var(--sp-4) + 1px) 0 calc(var(--sp-5) + 1px);
  }
  /* « Nom » aligné sur le nom des lignes, décalé de la case de sélection (place réservée). */
  .chead > .chead-cell:first-child { padding-left: calc(var(--row-sel) + var(--sp-5)); }
  .chead-side { display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-5); min-width: 0; padding-right: calc(var(--row-more) + var(--sp-5)); }
  .chead-size { width: var(--col-size); flex: none; display: flex; justify-content: flex-start; }
  .chead-audio, .chead-subs { width: var(--col-lang); flex: none; display: flex; justify-content: flex-start; }
  /* Même cadrage que .frow-status : colonne État alignée à gauche. */
  .chead-status { min-width: var(--col-state); max-width: var(--col-state); display: flex; justify-content: flex-start; }
  .chead-status :global(.btn.chead-btn) { margin-left: calc(var(--sp-2) * -1); }
  .chead-res { display: none; width: var(--col-res); flex: none; }
  :global(html.list-one-line) .chead-res { display: flex; }
  /* Colonnes facultatives (Affichage de la file) : mêmes largeurs et mêmes jetons que FileListRow. */
  .chead-duration { display: none; width: var(--col-dur); flex: none; justify-content: flex-end; }
  .chead-preset { display: none; width: var(--col-preset); flex: none; }
  :global(html[data-qd~="col-duration-on"]) .chead-duration { display: flex; }
  :global(html[data-qd~="col-preset-on"]) .chead-preset { display: flex; }
  :global(html[data-qd~="col-res-off"]) .chead-res { display: none; }
  /* Miniature dans les lignes : « Nom » commence après la case, l'image et leurs écarts. */
  .chead-wrap { --rthumb-h: calc(var(--list-row-h, var(--row-h-done, 52px)) - 2 * var(--sp-2) - 2px); }
  :global(html[data-qd~="thumb-capture"]) .chead > .chead-cell:first-child { padding-left: calc(var(--row-sel) + 2 * var(--sp-5) + var(--rthumb-h) * 16 / 9); }
  :global(html[data-qd~="thumb-poster"]) .chead > .chead-cell:first-child { padding-left: calc(var(--row-sel) + 2 * var(--sp-5) + var(--rthumb-h) * 2 / 3); }
  .chead-static { font-size: var(--fs-caption); color: var(--color-subtext); white-space: nowrap; }
  @container frow (width < 800px) { .chead-subs { display: none; } }
  @container frow (width < 700px) { .chead-audio { display: none; } }
  @container frow (width < 590px) { .chead-size { display: none; } }
  :global(html[data-qd~="col-size-off"]) .chead-size,
  :global(html[data-qd~="col-audio-off"]) .chead-audio,
  :global(html[data-qd~="col-subs-off"]) .chead-subs { display: none; }

  .chead :global(.btn.chead-btn) {
    min-height: var(--ctl-h-sm);
    gap: var(--sp-2);
    padding: 0 var(--sp-2);
    font-size: var(--fs-caption);
    font-weight: 400;
    color: var(--color-subtext);
    white-space: nowrap;
  }
  .chead :global(.btn.chead-btn:hover) { color: var(--color-text); }
  .chead :global(.btn.chead-btn:active:not(:disabled)) { color: var(--color-subtext); }
  .chead :global(.btn.chead-btn) { position: relative; }
  .chead :global(.chead-arrow-ghost) {
    position: absolute; left: 100%; top: 50%; margin: -6px 0 0 2px;
    display: none; color: var(--color-subtext2);
  }
  .chead :global(.btn.chead-btn:hover .chead-arrow-ghost),
  .chead :global(.btn.chead-btn:focus-visible .chead-arrow-ghost) { display: block; }
  .chead :global(.chead-arrow) { width: 12px; height: 12px; flex: none; color: var(--color-text); }
  .chead-name :global(.btn.chead-btn) { margin-left: calc(var(--sp-2) * -1); }
</style>
