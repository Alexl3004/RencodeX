<!-- StatPanel.svelte — bloc titré (sans encadré, séparé par les filets de la grille parente) de statistiques (titre à gauche, précision discrète à droite).
     `fill` : le bloc est une colonne qui prend la hauteur de sa rangée ; un enfant `.fill` (graphique, tableau) prend le reste. -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, sub, fill = false, children }: { title: string; sub?: string; fill?: boolean; children: Snippet } = $props();
</script>

<section class="sp" class:sp--fill={fill} aria-label={title}>
  <header class="sp-head"><h4>{title}</h4>{#if sub}<span>{sub}</span>{/if}</header>
  {@render children()}
</section>

<style>
  .sp { min-width: 0; padding: var(--sp-5) var(--sp-6); background: var(--color-layer-0); }
  .sp--fill { min-height: 0; display: flex; flex-direction: column; }
  .sp-head { flex: none; display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-4); margin-bottom: var(--sp-4); }
  h4 { margin: 0; font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .sp-head span { font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; }
</style>
