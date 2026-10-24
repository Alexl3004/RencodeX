<!--
  EmptyState (table) — texte seul, façon Explorateur : pas de cadre, pas d'icône, pas de fondu.
  « empty »      : aucun fichier — rappelle les raccourcis ACTUELS (personnalisables) et les formats.
  « no-results » : des fichiers existent mais la recherche / les filtres les masquent — dit lesquels.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { shortcutKeys } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { VIDEO_EXTENSIONS } from "#lib/fileTable/fileDrop";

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
  function addFiles() {
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: "add-files" }));
  }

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
  <div class="empty-state" role="status">
    {#if variant === "empty"}
      <p class="empty-title">Aucun fichier dans la liste</p>
      <p class="empty-hint">
        Glissez des vidéos ici{#if addKeys}, ou appuyez sur {@render keys(addKeys)}{/if}
      </p>
      {#if scanKeys}
        <p class="empty-hint">Pour un dossier entier : {@render keys(scanKeys)}</p>
      {/if}
      <p class="empty-meta">Formats pris en charge : {formats}</p>
      <button type="button" class="empty-btn" onclick={addFiles}>Ajouter des fichiers…</button>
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
  .keys { display: inline-flex; gap: 3px; vertical-align: baseline; }
  kbd {
    padding: 0 5px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    line-height: 1.5;
    color: var(--color-text);
    background: var(--color-panel2);
    border: 1px solid var(--color-border);
    border-radius: var(--r-ctl);
  }
  /* Bouton discret : sans fond, texte secondaire, bordure fine ; se renforce au survol. */
  .empty-btn {
    display: inline-flex;
    align-items: center;
    padding: 4px 10px;
    font-family: inherit;
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    background: transparent;
    border: 1px solid var(--color-border);
    border-radius: var(--r-ctl);
    transition: background 100ms var(--ease), color 100ms var(--ease), border-color 100ms var(--ease);
  }
  .empty-btn:hover { background: var(--color-panel2); color: var(--color-text); }
</style>
