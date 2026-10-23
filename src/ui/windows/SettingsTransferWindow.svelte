<!-- SettingsTransferWindow.svelte — Paramètres › Export et import : UNE section, sans coquille de navigation. -->
<script lang="ts">
  import { onMount } from "svelte";
  import WindowBody from "./WindowBody.svelte";
  import ConfigTransfer from "$components/setting/ConfigTransfer.svelte";
  import { settingsConfig as cfg } from "$lib/stores/app/settingsConfig.svelte";

  onMount(() => cfg.load());
</script>

<WindowBody>
  <div class="transfer-wrapper">
    <ConfigTransfer onImported={cfg.load} />
  </div>
</WindowBody>

<style>
  .transfer-wrapper {
    padding: var(--win-pad-page, 28px 32px);
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
</style>
