<!-- StatPanel.svelte — encadré titré d'un bloc de statistiques (titre à gauche, précision discrète à droite). -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, sub, children }: { title: string; sub?: string; children: Snippet } = $props();
</script>

<section class="sp" aria-label={title}>
  <header class="sp-head"><h4>{title}</h4>{#if sub}<span>{sub}</span>{/if}</header>
  {@render children()}
</section>

<style>
  .sp { min-width: 0; padding: 10px 12px; background: var(--color-layer-2); border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .sp-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-4); margin-bottom: 8px; }
  h4 { margin: 0; font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .sp-head span { font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; }
</style>
