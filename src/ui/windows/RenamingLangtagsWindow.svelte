<!-- RenamingLangtagsWindow.svelte — Nommage › Langues : règles (liste + éditeur), alias de région, réinitialisation, via la navigation de LangTagsTab ; bandeau d'aperçu commun en en-tête. -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import NamingPreviewBar from "#components/renaming/NamingPreviewBar.svelte";
  import LangTagsTab from "#components/renaming/LangTagsTab.svelte";
</script>

<WindowBody dense fit>
  {#snippet header()}<NamingPreviewBar langs />{/snippet}
  <LangTagsTab />
</WindowBody>
