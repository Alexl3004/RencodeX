<!--
  ColsGrid — regroupe des sections / champs indépendants sur 2 colonnes quand l'INSPECTEUR est large (container query
  « inspector », posée par InspectorPanel) ; sinon une seule colonne, comme avant. Aucune logique : mise en page seule.
  · from="md" : 2 colonnes au-delà de 520 px d'inspecteur (champs courts).
  · from="lg" : 2 colonnes au-delà de 680 px (sections à contrôles larges : sélecteur + badge + bouton).
  Un filet vertical sépare les colonnes ; un dernier enfant seul sur sa ligne prend toute la largeur.
  Les enfants gardent leurs propres filets du bas (ConfigSection : `border-bottom`).
-->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { from = "md", children }: { from?: "md" | "lg"; children?: Snippet } = $props();
</script>

<div class={["cg", from === "md" ? "cg--md" : "cg--lg"]}>{@render children?.()}</div>

<style>
  .cg { display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; }
  .cg > :global(*) { min-width: 0; }
  @container inspector (min-width: 521px) {
    .cg--md { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .cg--md > :global(:nth-child(even)) { border-left: 1px solid var(--row-line); }
    .cg--md > :global(:last-child:nth-child(odd)) { grid-column: 1 / -1; }
  }
  @container inspector (min-width: 681px) {
    .cg--lg { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .cg--lg > :global(:nth-child(even)) { border-left: 1px solid var(--row-line); }
    .cg--lg > :global(:last-child:nth-child(odd)) { grid-column: 1 / -1; }
  }
</style>
