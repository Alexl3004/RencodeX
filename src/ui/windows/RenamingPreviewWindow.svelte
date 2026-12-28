<!-- RenamingPreviewWindow.svelte — Nommage › Banc d'essai : essayer un ou plusieurs noms de fichiers. Sans bandeau d'aperçu : la page montre elle-même le nom essayé. -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import PreviewTab from "#components/renaming/PreviewTab.svelte";
</script>

<WindowBody dense>
  <PreviewTab />
</WindowBody>
