<!-- EncodingVerifyWindow.svelte — Encodage › Vérification : UNE section, sans coquille de navigation (voir windowsModel.ts, WINDOWS_CONTENT). -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import WindowSearch from "./WindowSearch.svelte";
  import VerifyTab from "$components/encoding/VerifyTab.svelte";
</script>

<WindowBody>
  {#snippet header()}<WindowSearch windowId="encoding-verify" />{/snippet}
  <VerifyTab />
</WindowBody>
