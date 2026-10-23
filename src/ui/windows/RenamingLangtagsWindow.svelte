<!-- RenamingLangtagsWindow.svelte — Nommage › Étiquettes : UNE section, sans coquille de navigation (voir windowsModel.ts, WINDOWS_CONTENT). -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import WindowSearch from "./WindowSearch.svelte";
  import LangTagsTab from "$components/renaming/LangTagsTab.svelte";
</script>

<WindowBody>
  {#snippet header()}<WindowSearch windowId="renaming-langtags" />{/snippet}
  <LangTagsTab />
</WindowBody>
