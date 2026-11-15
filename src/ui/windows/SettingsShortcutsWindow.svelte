<!-- SettingsShortcutsWindow.svelte — Paramètres › Raccourcis : UNE section, sans coquille de navigation (voir windowsModel.ts, WINDOWS_CONTENT). -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import ShortcutsTab from "#components/setting/ShortcutsTab.svelte";
</script>

<WindowBody dense fit>
  <ShortcutsTab />
</WindowBody>
