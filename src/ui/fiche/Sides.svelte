<!--
  Sides — contenu d'un onglet en deux parties. Dans l'inspecteur : l'une sous l'autre, sans rien ajouter. Dans la fiche
  détaillée : côte à côte, chacune feuilletée si elle dépasse (PagedBox) ; `top` reste au-dessus, sur toute la largeur.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { inFiche } from "./ficheContext";
  import PagedBox from "./PagedBox.svelte";

  let { top, left, right }: { top?: Snippet; left: Snippet; right: Snippet } = $props();
  const split = inFiche();
</script>

{#if split}
  {#if top}<div class="sd-top">{@render top()}</div>{/if}
  <div class="sd">
    <div class="sd-side"><PagedBox>{@render left()}</PagedBox></div>
    <div class="sd-side"><PagedBox>{@render right()}</PagedBox></div>
  </div>
{:else}
  {@render top?.()}
  {@render left()}
  {@render right()}
{/if}

<style>
  .sd-top { flex: none; min-width: 0; }
  .sd { flex: 1 1 0; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
  .sd-side { min-width: 0; min-height: 0; display: flex; flex-direction: column; container: inspector / inline-size; }
  .sd-side + .sd-side { border-left: 1px solid var(--color-border); }
</style>
