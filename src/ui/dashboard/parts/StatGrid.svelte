<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    /** Largeur minimale d'une cellule, en px : le nombre de colonnes s'adapte à la largeur disponible. */
    min?: number;
    children?: Snippet;
  }

  let { min = 160, children }: Props = $props();
</script>

<div class="stat-grid" style="--min: {min}px">{@render children?.()}</div>

<style>
  .stat-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(var(--min), 100%), 1fr));
    /* Bandeau de chiffres (direction Studio) : cellules séparées par des filets de 1 px (écart sur fond de bordure). */
    gap: 1px;
    background: var(--color-border);
    border-block: 1px solid var(--color-border);
  }
</style>
