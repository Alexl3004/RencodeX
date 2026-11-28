<!--
  SettingGrid — grille de cartes d'une page Paramètres (direction B) : deux cartes de même hauteur par ligne ; un groupe
  `wide` (journal, historique, liste) prend toute la ligne. Une seule colonne quand la fenêtre est étroite.
  À utiliser avec des <SettingGroup boxed>.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  let { children }: { children?: Snippet } = $props();
</script>

<div class="sgd">{@render children?.()}</div>

<style>
  /* `dense` : une carte large n'oblige pas la suivante à laisser un trou à côté de la précédente. */
  .sgd { min-width: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-flow: row dense; align-items: stretch; gap: var(--sp-5); }
  /* Les sections de navigation (SettingSection) n'ont pas de boîte ici : leurs groupes se rangent dans la grille. */
  .sgd :global(.ss) { display: contents; }
  .sgd :global(.ss[hidden]) { display: none; }
  .sgd :global(.sg--wide) { grid-column: 1 / -1; }
  .sgd :global(.sg[hidden]) { display: none; }
  @media (max-width: 1100px) {
    .sgd { grid-template-columns: minmax(0, 1fr); }
  }
</style>
