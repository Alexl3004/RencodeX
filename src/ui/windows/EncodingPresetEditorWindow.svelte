<!-- EncodingPresetEditorWindow.svelte — Encodage › Créer / modifier un preset : assistant de création ou éditeur classique, sans la liste. -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import PresetsTab from "#components/encoding/PresetsTab.svelte";
</script>

<WindowBody dense fit>
  <PresetsTab />
</WindowBody>
