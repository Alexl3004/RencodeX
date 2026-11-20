<!-- RenamingTemplateWindow.svelte — Nommage › Structure du nom : choix du mode (ordre des tags ou modèle libre), seul l'éditeur actif est affiché ; bandeau d'aperçu commun en en-tête. Pas de `fit` : la page n'a pas de colonnes à hauteur fixe, la zone défile (la liste « Ordre des tags » dépasse l'écran). -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import NamingPreviewBar from "#components/renaming/NamingPreviewBar.svelte";
  import TemplateEditor from "#components/renaming/TemplateEditor.svelte";
</script>

<WindowBody dense>
  {#snippet header()}<NamingPreviewBar fileOnly />{/snippet}
  <TemplateEditor />
</WindowBody>
