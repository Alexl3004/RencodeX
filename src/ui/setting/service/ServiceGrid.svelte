<!-- ServiceGrid.svelte — disposition des <ServicePanel> d'une <ServicePage> : colonnes égales ou non, sur toute la hauteur
     libre ; deux colonnes puis une seule quand la fenêtre rétrécit. `stack` empile des panneaux dans une colonne. -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { cols = "half", children }: {
    /** half 1|1 · third 1|1|1 · aside étroit|large · main large|étroit · pair 2|3 · nav catégories|contenu · list liste|fiche · stack empilés (le dernier prend la hauteur libre). */
    cols?: "half" | "third" | "aside" | "main" | "pair" | "nav" | "list" | "stack";
    children: Snippet;
  } = $props();
</script>

<div class="svg-grid svg-grid--{cols}">{@render children()}</div>

<style>
  .svg-grid { flex: 1 0 auto; display: grid; gap: var(--sp-6); min-width: 0; }
  .svg-grid--half { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .svg-grid--third { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .svg-grid--aside { grid-template-columns: minmax(0, 1fr) minmax(0, 1.9fr); }
  .svg-grid--main { grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr); }
  .svg-grid--pair { grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); }
  .svg-grid--nav { grid-template-columns: calc(var(--ctl-h-lg) * 6) minmax(0, 1fr); }
  .svg-grid--list { grid-template-columns: calc(var(--ctl-h-lg) * 8.5) minmax(0, 1fr); }
  .svg-grid--stack { display: flex; flex-direction: column; }
  .svg-grid--stack > :global(:last-child) { flex: 1 0 auto; }
  @container win (max-width: 1000px) {
    .svg-grid--third { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .svg-grid--third > :global(:last-child) { grid-column: 1 / -1; }
    .svg-grid--aside, .svg-grid--main, .svg-grid--pair { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .svg-grid--list { grid-template-columns: calc(var(--ctl-h-lg) * 6.5) minmax(0, 1fr); }
    .svg-grid--nav { grid-template-columns: calc(var(--ctl-h-lg) * 5) minmax(0, 1fr); }
  }
  @container win (max-width: 820px) { .svg-grid--half, .svg-grid--aside, .svg-grid--pair { grid-template-columns: minmax(0, 1fr); } }
  @container win (max-width: 660px) { .svg-grid:not(.svg-grid--stack) { grid-template-columns: minmax(0, 1fr); } }
</style>
