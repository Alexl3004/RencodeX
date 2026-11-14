<!-- RenamingPreviewWindow.svelte — Nommage › Banc d'essai : tester un nom de fichier brut. UNE section, sans coquille de navigation. -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import NamingPreviewBar from "#components/renaming/NamingPreviewBar.svelte";
  import PreviewTab from "#components/renaming/PreviewTab.svelte";
</script>

<WindowBody dense fit>
  {#snippet header()}<NamingPreviewBar />{/snippet}
  <PreviewTab />
</WindowBody>
