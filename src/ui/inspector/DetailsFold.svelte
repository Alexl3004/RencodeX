<!--
  DetailsFold — dernière pièce du gabarit commun des onglets de l'inspecteur : détails techniques REPLIÉS par défaut
  (<details> natif : clavier et lecteur d'écran gérés). `open` est liable pour qu'un parent puisse le déplier.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  let { title, open = $bindable(false), children }: { title: string; open?: boolean; children?: Snippet } = $props();
</script>

<details class="df" bind:open>
  <summary>{title}</summary>
  <div class="df-b">{@render children?.()}</div>
</details>

<style>
  .df { border-top: 1px solid color-mix(in srgb, var(--color-border) 55%, transparent); }
  summary { cursor: pointer; padding: var(--sp-3) var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); list-style-position: inside; }
  summary:hover { color: var(--color-text); }
  .df-b { display: flex; flex-direction: column; }
</style>
