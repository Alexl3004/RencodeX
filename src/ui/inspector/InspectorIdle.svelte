<!--
  InspectorIdle — inspecteur sans cible, sous le bandeau « Aucun fichier sélectionné » : les réglages des prochains
  fichiers (NextFilesSettings). Filet de sécurité seulement : file vide, l'inspecteur est masqué ; file pleine, FileTable
  focalise toujours un fichier. Lecture seule.
  Pas de `role="status"` : une région live relirait toutes les lignes à chaque mise à jour d'un réglage.
-->
<script lang="ts">
  import ConfigSection from "./ConfigSection.svelte";
  import NextFilesSettings from "./NextFilesSettings.svelte";
</script>

<ConfigSection title="Prochains fichiers ajoutés" flush>
  <div class="idle"><NextFilesSettings /></div>
</ConfigSection>

<style>
  .idle { padding: var(--sp-3) var(--sp-6); }
</style>
