<!--
  SaveBar.svelte — bouton « Sauvegarder » des fenêtres Paramètres qui éditent la configuration (FFmpeg, Discord).
  Il vivait dans le pied de l'ancienne barre latérale de Paramètres ; mêmes libellés, même action (`settingsConfig.save`).
  C'est l'action principale de la fenêtre : bouton primaire de base. Les autres fenêtres Paramètres s'enregistrent
  d'elles-mêmes et n'en ont pas.
-->
<script lang="ts">
  import { Check } from "@lucide/svelte";
  import Loader from "#components/Loader.svelte";
  import { Button } from "#components/base";
  import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";
</script>

<Button
  variant="primary"
  onclick={cfg.save}
  disabled={cfg.saving}
  title="Sauvegarder les paramètres"
  aria-label={cfg.saving ? "Sauvegarde en cours" : "Sauvegarder les paramètres"}
>
  {#if cfg.saving}
    <Loader size={12} />
    <span>Sauvegarde…</span>
  {:else}
    <Check class="ico" aria-hidden="true" />
    <span>Sauvegarder</span>
  {/if}
</Button>
