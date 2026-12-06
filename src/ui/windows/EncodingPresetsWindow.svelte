<!-- EncodingPresetsWindow.svelte — Préréglages › Bibliothèque des préréglages : bibliothèque à gauche, fiche du préréglage à droite
  (onglet Récap puis onglets d'édition ; création et modification dans la fiche, PresetsLibrary). Pleine hauteur : chaque
  volet défile seul. « Créer un préréglage… » (menus, palette) ouvre aussi cette fenêtre (alias, voir windowsModel.ts). -->
<script lang="ts">
  import PresetsLibrary from "#components/encoding/PresetsLibrary.svelte";
</script>

<div class="presets-window">
  <PresetsLibrary />
</div>

<style>
  .presets-window { flex: 1 1 0; min-height: 0; display: flex; }
</style>
