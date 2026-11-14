<!-- StatPanel.svelte — bloc titré (sans encadré, séparé par les filets de la grille parente) de statistiques (titre à gauche, précision discrète à droite). -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, sub, children }: { title: string; sub?: string; children: Snippet } = $props();
</script>

<section class="sp" aria-label={title}>
  <header class="sp-head"><h4>{title}</h4>{#if sub}<span>{sub}</span>{/if}</header>
  {@render children()}
</section>

<style>
  .sp { min-width: 0; padding: var(--sp-5) var(--sp-6); background: var(--color-layer-0); }
  .sp-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-4); margin-bottom: var(--sp-4); }
  h4 { margin: 0; font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .sp-head span { font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; }
</style>
