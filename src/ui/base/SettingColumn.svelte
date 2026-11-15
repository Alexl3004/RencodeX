<!--
  SettingColumn — une colonne d'une page de réglages « desktop » (SettingPage `fit`) : groupes empilés sur toute la
  hauteur. Un groupe `fill` prend la hauteur restante (sa liste défile dans son cadre). `span` : la colonne couvre
  plusieurs pistes de la grille (ex. éditeur large à côté d'une colonne de réglages).
  Dernier recours si l'écran est trop bas : la colonne défile seule, jamais la page.
-->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { span = 1, class: cls = "", children }: { span?: number; class?: string; children?: Snippet } = $props();
</script>

<div class={["sc", cls]} style:grid-column={span > 1 ? `span ${span}` : undefined}>
  {@render children?.()}
</div>

<style>
  .sc { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: var(--win-gap, var(--sp-7)); overflow-y: auto; scrollbar-gutter: auto; }
  @container win (max-width: 760px) {
    .sc { overflow: visible; }
  }
</style>
