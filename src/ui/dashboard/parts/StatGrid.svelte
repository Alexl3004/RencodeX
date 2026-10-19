<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    /** Largeur minimale d'une carte, en px : le nombre de colonnes s'adapte à la largeur disponible. */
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
    gap: var(--sp-5);
  }
</style>
