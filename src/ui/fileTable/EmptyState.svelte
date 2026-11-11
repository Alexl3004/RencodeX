<!--
  EmptyState (table) — « empty » : invite centrée dans toute la zone de la liste (qui est aussi la zone de dépôt, FileTable).
  Un titre, une ligne d'aide, les deux actions côte à côte avec leur raccourci ACTUEL (personnalisable) en touches sous le
  bouton, puis les formats. Pas de cadre en pointillés, de teinte ni d'icône décorative : la destination et le préréglage
  sont déjà dans la barre d'état.
  « no-results » : des fichiers existent mais la recherche / les filtres les masquent — dit lesquels. Même centrage.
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
  function run(id: "add-files" | "scan-folder") {
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: id }));
  }

  // Raccourcis lus dans le store : suivent les personnalisations, absents s'ils sont retirés.
  let addKeys = $derived(shortcutKeys("add-files"));
  let scanKeys = $derived(shortcutKeys("scan-folder"));
  const formats = VIDEO_EXTENSIONS.map((e) => e.toUpperCase()).join(" · ");
</script>

{#snippet keys(parts: string[] | null | undefined)}
  {#if parts && parts.length > 0}
    <span class="kbd-group" aria-label="Raccourci : {parts.join(' plus ')}">
      {#each parts as k, i}{#if i > 0}<span class="kbd-plus" aria-hidden="true">+</span>{/if}<kbd class="kbd" aria-hidden="true">{k}</kbd>{/each}
    </span>
  {/if}
{/snippet}

<!-- Remplit toute la hauteur du conteneur parent -->
<div class="empty-state-full">
  <div class="empty-state" role="status">
    {#if variant === "empty"}
      <p class="empty-title">Glissez vos vidéos ici</p>
      <p class="empty-hint">Fichiers ou dossiers, n'importe où dans la liste</p>
      <div class="empty-actions">
        <div class="empty-action">
          <Button variant="primary" onclick={() => run("add-files")}>Ajouter des fichiers…</Button>
          {@render keys(addKeys)}
        </div>
        <div class="empty-action">
          <Button variant="secondary" onclick={() => run("scan-folder")}>Ajouter un dossier…</Button>
          {@render keys(scanKeys)}
        </div>
      </div>
      <p class="empty-meta">{formats}</p>
    {:else}
      <p class="empty-title empty-title--sm">Aucun fichier ne correspond</p>
      {#if activeFilters.length > 0}
        <p class="empty-hint">Filtres actifs : {activeFilters.join(", ")}</p>
      {:else}
        <p class="empty-hint">La recherche ou les filtres masquent tous les fichiers</p>
      {/if}
      {#if onClearFilters}
        <div class="empty-actions empty-actions--sm">
          <Button variant="secondary" size="sm" onclick={onClearFilters}>Effacer les filtres</Button>
        </div>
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
    /* Légèrement au-dessus du centre géométrique : centre optique (le bas de la zone est occupé par la barre d'état). */
    padding: var(--sp-7) var(--sp-6) calc(var(--sp-7) * 2);
    box-sizing: border-box;
  }
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-2);
    max-width: 480px;
    text-align: center;
  }
  .empty-title {
    margin: 0;
    font-size: var(--fs-subtitle);
    font-weight: 600;
    color: var(--color-text);
  }
  .empty-title--sm { font-size: var(--fs-body-lg); }
  .empty-hint {
    margin: 0;
    font-size: var(--fs-body);
    color: var(--color-subtext);
  }
  /* Deux actions côte à côte, chacune avec sa touche dessous ; repassent l'une sous l'autre si la liste est étroite. */
  .empty-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: flex-start;
    gap: var(--sp-4) var(--sp-5);
    margin-top: var(--sp-6);
  }
  .empty-actions--sm { margin-top: var(--sp-4); }
  .empty-action { display: flex; flex-direction: column; align-items: center; gap: var(--sp-3); }
  .empty-meta {
    margin: var(--sp-7) 0 0;
    font-size: var(--fs-caption);
    line-height: 1.5;
    color: var(--color-subtext);
  }
</style>
