<script lang="ts">
  import { Upload, SearchX, FilePlus2, FilterX } from "@lucide/svelte";
  import { Button } from "$components/base";

  type Props = {
    /** "empty" : aucun fichier — "no-results" : aucun résultat après filtrage. */
    variant: "empty" | "no-results";
    /** Variante « no-results » : vide la recherche et les filtres (sinon pas de bouton). */
    onClearFilters?: () => void;
  };
  let { variant, onClearFilters }: Props = $props();

  // Même chemin que le clavier / la palette : mêmes gardes (ex. encodage en cours).
  function addFiles() {
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: "add-files" }));
  }
</script>

<!-- Remplit toute la hauteur du conteneur parent -->
<div class="empty-state-full">
  <div class="empty-state">
    {#if variant === "empty"}
      <div class="empty-badge">
        <Upload class="empty-icon" aria-hidden="true" />
      </div>
      <p class="empty-title">Aucun fichier</p>
      <p class="empty-hint">Glissez des fichiers vidéo ici</p>
      <button type="button" class="empty-btn" onclick={addFiles}>
        <FilePlus2 class="w-3.5 h-3.5" aria-hidden="true" /> Ajouter des fichiers…
      </button>
    {:else}
      <div class="empty-badge empty-badge--muted">
        <SearchX class="empty-icon" aria-hidden="true" />
      </div>
      <p class="empty-title">Aucun résultat</p>
      <p class="empty-hint">Aucun fichier ne correspond à la recherche ou aux filtres</p>
      {#if onClearFilters}
        <Button variant="secondary" size="sm" onclick={onClearFilters}>
          <FilterX class="w-3.5 h-3.5" aria-hidden="true" /> Effacer les filtres
        </Button>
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
    animation: empty-in calc(0.15s * var(--motion-scale, 1)) var(--ease) backwards;
  }
  @keyframes empty-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
  .empty-badge {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 48px;
    height: 48px;
    border-radius: var(--r-card);
    background: var(--color-panel2);
    border: 1px solid var(--color-border);
    margin-bottom: 10px;
  }
  .empty-badge :global(.empty-icon) {
    color: var(--color-subtext);
  }
  .empty-title {
        font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--color-text);
  }
  .empty-hint {
        font-size: var(--fs-sm);
    color: var(--color-subtext);
    margin: 2px 0 12px;
  }
  /* Bouton discret : sans fond, texte secondaire, bordure fine ; se renforce au survol. */
  .empty-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    font-family: inherit;
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    background: transparent;
    border: 1px solid var(--color-border);
    border-radius: var(--r-ctl);
    cursor: pointer;
    transition: background 100ms var(--ease), color 100ms var(--ease), border-color 100ms var(--ease);
  }
  .empty-btn:hover { background: var(--color-panel2); color: var(--color-text); }
  .empty-btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
</style>
