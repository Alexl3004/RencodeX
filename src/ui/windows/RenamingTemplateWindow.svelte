<!-- RenamingTemplateWindow.svelte — Nommage › Modèle : UNE section, sans coquille de navigation (voir windowsModel.ts, WINDOWS_CONTENT). -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import TemplateEditor from "$components/renaming/TemplateEditor.svelte";
</script>

<WindowBody dense>
  <TemplateEditor />
</WindowBody>
