<!--
  DetailsFold — détails techniques REPLIÉS par défaut, en bas d'un onglet (<details> natif : clavier et lecteur
  d'écran gérés). Même hauteur et même grammaire qu'une ligne ; chevron Lucide qui pivote à l'ouverture.
  `open` est liable pour qu'un parent puisse le déplier.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { ChevronRight } from "@lucide/svelte";
  let { title, open = $bindable(false), children }: { title: string; open?: boolean; children?: Snippet } = $props();
</script>

<details class="df" bind:open>
  <summary><ChevronRight class="df-chev" aria-hidden="true" />{title}</summary>
  <div class="df-b">{@render children?.()}</div>
</details>

<style>
  .df { border-bottom: 1px solid var(--color-border); }
  summary {
    display: flex; align-items: center; gap: var(--sp-3); list-style: none;
    min-height: var(--head-h); padding: 0 var(--sp-5);
    font-size: var(--fs-xs); color: var(--color-subtext);
  }
  summary::-webkit-details-marker { display: none; }
  summary:hover { color: var(--color-text); background-color: var(--hover-veil); }
  summary:focus-visible { outline: none; box-shadow: var(--sh-focus-ring); }
  summary :global(.df-chev) { width: 14px; height: 14px; flex: none; transition: transform calc(120ms * var(--motion-scale, 1)) ease; }
  .df[open] > summary :global(.df-chev) { transform: rotate(90deg); }
  .df[open] > summary { color: var(--color-text); }
  .df-b { display: flex; flex-direction: column; padding-bottom: var(--sp-3); }
</style>
