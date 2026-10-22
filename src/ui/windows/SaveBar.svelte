<!--
  SaveBar.svelte — bouton « Sauvegarder » des fenêtres Paramètres qui éditent la configuration (FFmpeg, Discord).
  Il vivait dans le pied de l'ancienne barre latérale de Paramètres ; mêmes libellés, même style, même action
  (`settingsConfig.save`). Les autres fenêtres Paramètres s'enregistrent d'elles-mêmes et n'en ont pas.
-->
<script lang="ts">
  import { Check } from "@lucide/svelte";
  import Loader from "$components/Loader.svelte";
  import { settingsConfig as cfg } from "$lib/stores/app/settingsConfig.svelte";
</script>

<button
  type="button"
  onclick={cfg.save}
  disabled={cfg.saving}
  class="save-btn"
  title="Sauvegarder les paramètres"
  aria-label={cfg.saving ? "Sauvegarde en cours" : "Sauvegarder les paramètres"}
>
  {#if cfg.saving}
    <Loader size={12} />
    <span>Sauvegarde…</span>
  {:else}
    <Check class="w-3.5 h-3.5" />
    <span>Sauvegarder</span>
  {/if}
</button>

<style>
  .save-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 8px 16px;
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--color-accent) 15%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 30%, transparent);
    color: var(--color-accent);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    cursor: pointer;
    transition:
      background calc(0.15s * var(--motion-scale, 1)),
      border-color calc(0.15s * var(--motion-scale, 1));
  }
  .save-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-accent) 22%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 45%, transparent);
  }
  .save-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
