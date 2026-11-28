<!-- RenamingTemplateWindow.svelte — Nommage › Nom de sortie : éditeur du modèle libre par type, puis mise en forme par bloc (ex-« Mise en forme ») ; bandeau d'aperçu du fichier sélectionné en en-tête (le choix Film / Série / Anime est celui de l'éditeur). Pas de `fit` : la zone défile. -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import NamingPreviewBar from "#components/renaming/NamingPreviewBar.svelte";
  import TemplateEditor from "#components/renaming/TemplateEditor.svelte";
</script>

<WindowBody dense>
  {#snippet header()}<NamingPreviewBar fileOnly />{/snippet}
  <TemplateEditor />
</WindowBody>
