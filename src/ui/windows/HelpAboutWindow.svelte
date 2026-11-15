<!-- HelpAboutWindow.svelte — Aide › À propos (version et mises à jour) : UNE section, sans coquille de navigation (voir windowsModel.ts, WINDOWS_CONTENT). -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import AboutTab from "#components/setting/AboutTab.svelte";
</script>

<WindowBody fit>
  <AboutTab />
</WindowBody>
