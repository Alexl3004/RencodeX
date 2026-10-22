<!--
  WindowBody.svelte — corps d'une fenêtre d'outil : UNE section, qui défile. Aucune navigation.

  Remplace le rôle « zone de contenu » des anciennes pages à barre latérale (EncodingSettings, RenamingSettings,
  Dashboard, Settings) : un conteneur qui remplit la fenêtre, défile verticalement et porte `data-anchor-root`
  (ancres de la palette : `goToAnchor`, voir searchHighlight.ts). `header` / `footer` (facultatifs) restent fixes
  hors du défilement : barre de filtres, bouton « Sauvegarder ».
-->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { header, footer, children }: { header?: Snippet; footer?: Snippet; children?: Snippet } = $props();
</script>

<div class="win">
  {#if header}{@render header()}{/if}
  <div class="win-scroll" data-anchor-root>
    {@render children?.()}
  </div>
  {#if footer}<footer class="win-footer">{@render footer()}</footer>{/if}
</div>

<style>
  .win {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    background: var(--color-surface);
  }
  .win-scroll {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
  }
  .win-footer {
    flex-shrink: 0;
    padding: 10px 16px;
    border-top: 1px solid var(--color-border);
    background: var(--color-panel);
    display: flex;
    justify-content: flex-end;
  }
</style>
