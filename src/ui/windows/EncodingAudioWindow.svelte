<!-- EncodingAudioWindow.svelte — Encodage › Règles audio (Audio seul) : UNE section, sans coquille de navigation (voir windowsModel.ts, WINDOWS_CONTENT). -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import AudioTab from "#components/encoding/AudioTab.svelte";
</script>

<WindowBody dense steady>
  <AudioTab />
</WindowBody>
