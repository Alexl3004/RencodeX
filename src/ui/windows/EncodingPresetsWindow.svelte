<!-- EncodingPresetsWindow.svelte — Encodage › Préréglages : UNE section, sans coquille de navigation (voir windowsModel.ts, WINDOWS_CONTENT). -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import WindowSearch from "./WindowSearch.svelte";
  import PresetsTab from "$components/encoding/PresetsTab.svelte";
</script>

<WindowBody>
  {#snippet header()}<WindowSearch windowId="encoding-presets" />{/snippet}
  <PresetsTab />
</WindowBody>
