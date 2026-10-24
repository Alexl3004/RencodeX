<!-- EncodingAutoAssignWindow.svelte — Encodage › Attribution automatique : les réglages d'attribution (méthode, profils, règles), sans la liste des presets. -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import { SettingPage } from "#components/base";
  import AutoAssignment from "#components/encoding/AutoAssignment.svelte";
</script>

<WindowBody dense>
  <SettingPage title="Attribution automatique" description="Choisit le préréglage de chaque nouveau fichier.">
    <AutoAssignment />
  </SettingPage>
</WindowBody>
