<!-- SettingsDetectionWindow.svelte — Paramètres › Détection : UNE section, sans coquille de navigation.
     Pas de barre d'enregistrement : l'interrupteur s'applique tout de suite et la clé s'enregistre par son propre bouton (voir DetectionTab). -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import DetectionTab from "#components/setting/DetectionTab.svelte";
</script>

<WindowBody dense steady>
  <DetectionTab />
</WindowBody>
