<!-- RenamingTemplateWindow.svelte — Nommage › Modèle : UNE section, sans coquille de navigation (voir windowsModel.ts, WINDOWS_CONTENT). -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import WindowSearch from "./WindowSearch.svelte";
  import TemplateEditor from "$components/renaming/TemplateEditor.svelte";
</script>

<WindowBody>
  {#snippet header()}<WindowSearch windowId="renaming-template" />{/snippet}
  <TemplateEditor />
</WindowBody>
