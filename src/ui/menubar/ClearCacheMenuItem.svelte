<!--
  ClearCacheMenuItem — « Vider le cache » (Paramètres ▸ Détection), confirmé DANS le menu comme « Vider la session » :
  un premier clic arme l'entrée (le menu reste ouvert), un second supprime les recherches TMDB gardées.
  Revient à l'état initial quand le sous-menu se ferme (l'entrée est démontée avec lui).
-->
<script lang="ts">
  import { MenuItem } from "#components/base";
  import { detectionSettings as detection } from "#lib/stores/prefs/detectionSettings.svelte";

  let { label, disabled }: { label: string; disabled: boolean } = $props();
  let armed = $state(false);

  function onclick() {
    if (disabled) return;
    if (armed) void detection.clearCache();
    armed = !armed;
  }
</script>

<MenuItem reserve="check" danger={armed && !disabled} aria-disabled={disabled} {onclick}
  title={armed ? "Cliquez encore pour supprimer toutes les recherches gardées : TMDB sera interrogé de nouveau" : undefined}>
  <span class="preset-label">{armed && !disabled ? "Confirmer : tout supprimer" : label}</span>
</MenuItem>
