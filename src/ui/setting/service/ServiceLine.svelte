<!-- ServiceLine.svelte — ligne « libellé, valeur » des panneaux qui montrent le fichier pris en exemple, sur toute la largeur. -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { label, children }: { label: string; children: Snippet } = $props();
</script>

<div class="svl"><span class="svl-label">{label}</span><div class="svl-val">{@render children()}</div></div>

<style>
  .svl { display: flex; align-items: center; gap: var(--sp-6); min-height: var(--ctl-h-lg); border-top: 1px solid var(--color-border); font-size: var(--fs-body-lg); color: var(--color-text); }
  .svl-label { flex: none; width: calc(var(--ctl-h-lg) * 3.5); font-size: var(--fs-xs); color: var(--color-subtext); }
  .svl-val { flex: 1 1 0; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1) var(--sp-5); min-width: 0; padding: var(--sp-2) 0; overflow-wrap: anywhere; }
</style>
