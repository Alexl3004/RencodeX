<!-- RenamingExclusionsWindow.svelte — Nommage › Mots exclus du nom (groupes, tags, providers, sources) : UNE section, sans coquille de navigation (voir windowsModel.ts, WINDOWS_CONTENT). -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import GroupsTab from "#components/renaming/GroupsTab.svelte";
</script>

<WindowBody dense fit>
  <GroupsTab />
</WindowBody>
