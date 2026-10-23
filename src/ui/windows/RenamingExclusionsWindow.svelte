<!-- RenamingExclusionsWindow.svelte — Nommage › Exclusions (groupes, tags, providers, sources) : UNE section, sans coquille de navigation (voir windowsModel.ts, WINDOWS_CONTENT). -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import WindowSearch from "./WindowSearch.svelte";
  import GroupsTab from "$components/renaming/GroupsTab.svelte";
</script>

<WindowBody>
  {#snippet header()}<WindowSearch windowId="renaming-exclusions" />{/snippet}
  <GroupsTab />
</WindowBody>
