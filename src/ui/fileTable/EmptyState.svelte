<!--
  EmptyState (table) — « empty » : zone de dépôt visible (cadre en pointillés + icône) et action principale ;
  rappelle les raccourcis ACTUELS (personnalisables) et les formats.
  « no-results » : des fichiers existent mais la recherche / les filtres les masquent — dit lesquels.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { FilePlus2, FolderSearch } from "@lucide/svelte";
  import { shortcutKeys } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { VIDEO_EXTENSIONS } from "#lib/fileTable/fileDrop";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { buildPresetMenuItems, presetButtonLabel } from "#lib/stores/app/presetsMenuModel";

  type Props = {
    /** "empty" : aucun fichier — "no-results" : aucun résultat après filtrage. */
    variant: "empty" | "no-results";
    /** Variante « no-results » : libellés des filtres actifs (« naruto », Terminé, HEVC…). */
    activeFilters?: string[];
    /** Variante « no-results » : vide la recherche et les filtres (sinon pas de bouton). */
    onClearFilters?: () => void;
  };
  let { variant, activeFilters = [], onClearFilters }: Props = $props();

  // Même chemin que le clavier / la palette : mêmes gardes (ex. encodage en cours).
  function run(id: "add-files" | "scan-folder") {
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: id }));
  }

  // Rappel de la destination et du préréglage avant l'ajout : mêmes sources que la barre d'outils.
  let outputDir = $derived(encoder.outputDir);
  let presetValue = $derived(
    presetButtonLabel(
      encoder.assignMode,
      buildPresetMenuItems(encoder.allEncodePresets(), encoder.activePresetId, encoder.assignMode, null),
    ),
  );

  // Raccourcis lus dans le store : suivent les personnalisations, absents s'ils sont retirés.
  let addKeys = $derived(shortcutKeys("add-files"));
  let scanKeys = $derived(shortcutKeys("scan-folder"));
  const formats = VIDEO_EXTENSIONS.map((e) => e.toUpperCase()).join(", ");
</script>

{#snippet keys(parts: string[])}
  <span class="keys" aria-label={parts.join(" plus ")}>
    {#each parts as k}<kbd>{k}</kbd>{/each}
  </span>
{/snippet}

<!-- Remplit toute la hauteur du conteneur parent -->
<div class="empty-state-full">
  <div class="empty-state" class:is-zone={variant === "empty"} role="status">
    {#if variant === "empty"}
      <div class="drop-zone">
        <FilePlus2 class="drop-ico" aria-hidden="true" />
        <p class="empty-title">Glissez vos vidéos ici</p>
        <p class="empty-hint">ou choisissez-les sur votre disque</p>
        <div class="empty-actions">
          <Button variant="primary" onclick={() => run("add-files")}>
            <FilePlus2 class="ico" aria-hidden="true" /> Ajouter des fichiers…
          </Button>
          <Button variant="secondary" onclick={() => run("scan-folder")}>
            <FolderSearch class="ico" aria-hidden="true" /> Ajouter un dossier…
          </Button>
        </div>
        {#if addKeys || scanKeys}
          <p class="empty-hint empty-keys">
            {#if addKeys}{@render keys(addKeys)} fichiers{/if}{#if addKeys && scanKeys}<span class="keys-sep" aria-hidden="true">·</span>{/if}{#if scanKeys}{@render keys(scanKeys)} dossier{/if}
          </p>
        {/if}
        <p class="empty-meta empty-dest">
          <span class="dest-item" title={outputDir || undefined}>
            Sortie : {#if outputDir}<bdi>{outputDir}</bdi>{:else}non définie{/if}
          </span>
          <span class="dest-sep" aria-hidden="true">·</span>
          <span class="dest-item">Préréglage : {presetValue}</span>
        </p>
        <p class="empty-meta">Formats pris en charge : {formats}</p>
      </div>
    {:else}
      <p class="empty-title">Aucun fichier ne correspond</p>
      {#if activeFilters.length > 0}
        <p class="empty-hint">Filtres actifs : {activeFilters.join(" · ")}</p>
      {:else}
        <p class="empty-hint">La recherche ou les filtres masquent tous les fichiers</p>
      {/if}
      {#if onClearFilters}
        <Button variant="secondary" size="sm" onclick={onClearFilters}>Effacer les filtres</Button>
      {/if}
    {/if}
  </div>
</div>

<style>
  /* Le parent (.flex-1.overflow-auto.flex.flex-col) étire cet enfant via flex: 1 ;
     min-height: 100% garantit qu'il occupe toute la zone visible même si le calcul
     flex est capricieux dans une webview. */
  .empty-state-full {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 100%;
    width: 100%;
  }
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 20px 16px;
    text-align: center;
  }
  .empty-title {
    margin: 0;
    font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--color-text);
  }
  .empty-hint {
    margin: 0;
    font-size: var(--fs-sm);
    color: var(--color-subtext);
  }
  .empty-meta {
    margin: 8px 0 12px;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
  }
  /* Variante « vide » : la zone de dépôt occupe toute la liste (grande cible, première impression). */
  .empty-state.is-zone { flex: 1; width: 100%; box-sizing: border-box; padding: var(--sp-6); }
  .drop-zone {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
    flex: 1; align-self: stretch; box-sizing: border-box; width: 100%; padding: 32px 48px;
    border: 1.5px dashed var(--color-border2);
    border-radius: var(--radius-card);
    background: color-mix(in srgb, var(--color-accent) 3%, transparent);
  }
  .drop-zone :global(.drop-ico) { width: 40px; height: 40px; color: var(--color-accent); margin-bottom: 8px; }
  .drop-zone .empty-title { font-size: var(--fs-lg); }
  .drop-zone .empty-hint { font-size: var(--fs-md); }
  .drop-zone .empty-meta { margin: 8px 0 0; }
  .empty-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--sp-2); margin-top: 8px; }
  .empty-keys { font-size: var(--fs-xs); }
  .empty-dest { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 8px; max-width: 100%; }
  .dest-item { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .keys { display: inline-flex; gap: 3px; vertical-align: baseline; }
  /* Svelte supprime les espaces en bord de bloc : l'écart autour du « · » est porté par la marge, pas par le texte. */
  .keys-sep { margin: 0 var(--sp-4); }
  kbd {
    padding: 0 5px;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    font-weight: 500;
    line-height: 1.5;
    color: var(--color-text);
    background: var(--color-layer-1);
    border: 1px solid var(--color-border);
    border-radius: var(--r-ctl);
  }
</style>
