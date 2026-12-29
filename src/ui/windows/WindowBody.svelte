<!--
  WindowBody.svelte — corps d'une fenêtre d'outil : UNE section, qui défile. Aucune navigation.

  `dense` : voir `.win--dense` (opt-in lot 2).

  Remplace le rôle « zone de contenu » des anciennes pages à barre latérale (EncodingSettings, RenamingSettings,
  Dashboard, Settings) : un conteneur qui remplit la fenêtre, défile verticalement et porte `data-anchor-root`
  (ancres de la palette : `goToAnchor`, voir searchHighlight.ts). `header` / `footer` (facultatifs) restent fixes
  hors du défilement : barre de filtres, bouton « Sauvegarder ».
-->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { header, footer, dense = false, fit = false, steady = false, children }: {
    header?: Snippet; footer?: Snippet; dense?: boolean;
    /** Section « desktop » : pas de défilement de page (la SettingPage `fit` occupe toute la hauteur). */
    fit?: boolean;
    /** Réserve la place de l'ascenseur : la page ne change pas de largeur quand il apparaît. */
    steady?: boolean;
    children?: Snippet;
  } = $props();
</script>

<div class="win" class:win--dense={dense} class:win--fit={fit}>
  {#if header}{@render header()}{/if}
  <div class="win-scroll" class:win-scroll--steady={steady} data-anchor-root>
    {@render children?.()}
  </div>
  {#if footer}<footer class="win-footer">{@render footer()}</footer>{/if}
</div>

<style>
  .win {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;   /* hauteur du contenu (fenêtre auto) ; remplit la fenêtre si elle a une taille imposée */
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    background: var(--color-layer-0);  /* même plan que l'espace qui l'accueille (direction Studio) */
  }
  /* Densité « dense » : opt-in par section, jamais global. Lignes 40→32 px, marges entre groupes resserrées,
     espace titre de groupe ↔ carte 8→4 px. Les listes ne sont plus plafonnées : la section défile en place. */
  .win--dense {
    --win-pad-page: 16px 24px 24px;  /* dans un espace : un peu moins que la page normale, jamais collé aux bords */
    --win-gap: 16px;
    --sr-min-h: 32px;
  }
  .win--dense :global(.sg) { gap: var(--sp-2); }
  .win--dense :global(.setting-row) { padding-block: var(--sp-2); }
  .win-scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    container: win / inline-size;
  }
  .win-scroll--steady { scrollbar-gutter: stable; }
  .win--fit .win-scroll { overflow: hidden; display: flex; flex-direction: column; }
  .win--fit .win-scroll > :global(*) { flex: 1 1 0; min-height: 0; }
  /* Colonne trop étroite pour les colonnes côte à côte : elles s'empilent et la section défile (repli). */
  @container win (max-width: 760px) {
    .win--fit .win-scroll { overflow-y: auto; display: block; }
  }
  .win-footer {
    flex-shrink: 0;
    padding: 10px 16px;
    border-top: 1px solid var(--color-border);
    background: var(--color-layer-2);
    display: flex;
    justify-content: flex-end;
  }
</style>
