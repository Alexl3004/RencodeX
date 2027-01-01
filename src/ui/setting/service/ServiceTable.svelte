<!-- ServiceTable.svelte — tableau d'un panneau : en-tête fixe, lignes à filets, défile dans la hauteur libre.
     Classes utiles : `sub` (texte atténué), `num` (à droite), `acts` (boutons à droite), `on` sur la ligne choisie. -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { label, rows = 7, children }: {
    label: string;
    /** Hauteur minimale, en lignes. */
    rows?: number;
    /** <thead> et <tbody>. */
    children: Snippet;
  } = $props();
</script>

<div class="svt" style:--svt-rows={rows}><table aria-label={label}>{@render children()}</table></div>

<style>
  .svt { flex: 1 1 0; min-height: calc(var(--ctl-h-lg) * var(--svt-rows)); overflow-y: auto; }
  table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: var(--fs-sm); color: var(--color-text); }
  .svt :global(th), .svt :global(td) { height: var(--ctl-h-lg); box-sizing: border-box; padding: 0 var(--sp-4); border-bottom: 1px solid var(--color-border); text-align: left; font-variant-numeric: tabular-nums; }
  .svt :global(th) { position: sticky; top: 0; z-index: 1; background: var(--color-layer-2); font-size: var(--fs-xs); font-weight: 400; white-space: nowrap; color: var(--color-subtext); }
  .svt :global(tbody tr:hover) { background: var(--row-hover); }
  .svt :global(tbody tr.on) { background: var(--row-selected); }
  .svt :global(.sub) { color: var(--color-subtext); }
  .svt :global(.num) { text-align: right; }
  .svt :global(.acts) { width: 1%; text-align: right; white-space: nowrap; }
  .svt :global(.acts .btn) { vertical-align: middle; }
</style>
