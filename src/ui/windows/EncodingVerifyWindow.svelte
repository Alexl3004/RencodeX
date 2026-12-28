<!-- EncodingVerifyWindow.svelte — Encodage › Vérification des encodages : UNE section, sans coquille de navigation (voir windowsModel.ts, WINDOWS_CONTENT). Bandeau fixe en en-tête, la zone défile. -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import VerifyHeadline from "#components/encoding/VerifyHeadline.svelte";
  import VerifyTab from "#components/encoding/VerifyTab.svelte";
</script>

<WindowBody dense>
  {#snippet header()}<VerifyHeadline />{/snippet}
  <VerifyTab />
</WindowBody>
