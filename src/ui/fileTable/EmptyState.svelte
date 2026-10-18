<script lang="ts">
  import { Upload, SearchX } from "@lucide/svelte";

  type Props = {
    /** "empty" : aucun fichier — "no-results" : aucun résultat après filtrage. */
    variant: "empty" | "no-results";
  };
  let { variant }: Props = $props();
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
    {:else}
      <div class="empty-badge empty-badge--muted">
        <SearchX class="empty-icon" aria-hidden="true" />
      </div>
      <p class="empty-title">Aucun résultat</p>
      <p class="empty-hint">Aucun fichier ne correspond à ce filtre</p>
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
    animation: empty-in calc(0.35s * var(--motion-scale, 1)) cubic-bezier(0.22, 1, 0.36, 1) backwards;
  }
  @keyframes empty-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
  .empty-badge {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 48px;
    height: 48px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 24%, transparent);
    margin-bottom: 10px;
    animation: empty-float 2.6s ease-in-out infinite alternate;
  }
  .empty-badge--muted {
    background: var(--color-panel2);
    border-color: var(--color-border);
  }
  .empty-badge--muted :global(.empty-icon) {
    color: var(--color-subtext);
  }
  @keyframes empty-float {
    from { transform: translateY(0px);  }
    to   { transform: translateY(-5px); }
  }
  .empty-title {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--color-text);
  }
  .empty-hint {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    opacity: 0.7;
    letter-spacing: 0.02em;
    margin: 2px 0 12px;
  }
</style>
