<!-- RenamingExclusionsWindow.svelte — Nommage › Mots exclus : une section par type (groupes, tags, providers, sources) via la navigation de GroupsTab ; bandeau d'aperçu commun en en-tête. -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import NamingPreviewBar from "#components/renaming/NamingPreviewBar.svelte";
  import GroupsTab from "#components/renaming/GroupsTab.svelte";
</script>

<WindowBody dense fit>
  {#snippet header()}<NamingPreviewBar />{/snippet}
  <GroupsTab />
</WindowBody>
