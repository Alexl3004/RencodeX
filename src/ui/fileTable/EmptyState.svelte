<!--
  EmptyState (table) — « empty » : une invite sobre, alignée sur la grille de la liste (en haut à gauche, comme l'Explorateur) :
  un titre, l'action principale et l'action secondaire, chacune suivie de son raccourci ACTUEL (personnalisable), puis les
  formats. Pas de cadre en pointillés, de teinte ni d'icône décorative : toute la liste reste la zone de dépôt (FileTable),
  et la destination / le préréglage sont déjà dans la barre d'état.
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
  function run(id: "add-files" | "scan-folder") {
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: id }));
  }

  // Raccourcis lus dans le store : suivent les personnalisations, absents s'ils sont retirés.
  let addKeys = $derived(shortcutKeys("add-files"));
  let scanKeys = $derived(shortcutKeys("scan-folder"));
  const formats = VIDEO_EXTENSIONS.map((e) => e.toUpperCase()).join(", ");
</script>

{#snippet keys(parts: string[] | null | undefined)}
  {#if parts && parts.length > 0}
    <span class="empty-key" aria-label="Raccourci : {parts.join(' plus ')}">{parts.join("+")}</span>
  {/if}
{/snippet}

<!-- Remplit toute la hauteur du conteneur parent -->
<div class="empty-state-full">
  <div class="empty-state" role="status">
    {#if variant === "empty"}
      <p class="empty-title">Glissez vos vidéos ici</p>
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
      <p class="empty-meta">Formats pris en charge : {formats}</p>
    {:else}
      <p class="empty-title empty-title--sm">Aucun fichier ne correspond</p>
      {#if activeFilters.length > 0}
        <p class="empty-hint">Filtres actifs : {activeFilters.join(", ")}</p>
      {:else}
        <p class="empty-hint">La recherche ou les filtres masquent tous les fichiers</p>
      {/if}
      {#if onClearFilters}
        <div class="empty-actions">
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
    min-height: 100%;
    width: 100%;
  }
  /* Aligné sur la colonne « Nom » des lignes : marge de ligne (--sp-5) + liseré de sélection (2 px). */
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--sp-2);
    max-width: 560px;
    padding: var(--sp-7) var(--sp-5) var(--sp-7) calc(var(--sp-5) + 2px);
  }
  .empty-title {
    margin: 0;
    font-size: var(--fs-subtitle);
    font-weight: 600;
    color: var(--color-text);
  }
  .empty-title--sm { font-size: var(--fs-body); }
  .empty-hint {
    margin: 0;
    font-size: var(--fs-sm);
    color: var(--color-subtext);
  }
  .empty-actions { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-4); margin-top: var(--sp-5); }
  .empty-action { display: flex; align-items: center; gap: var(--sp-5); }
  .empty-key { font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .empty-meta {
    margin: var(--sp-6) 0 0;
    font-size: var(--fs-xs);
    line-height: 1.5;
    color: var(--color-subtext);
  }
</style>
