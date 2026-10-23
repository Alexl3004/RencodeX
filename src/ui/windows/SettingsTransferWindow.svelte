<!-- SettingsTransferWindow.svelte — Paramètres › Transfert : UNE section, sans coquille de navigation. -->
<script lang="ts">
  import { onMount } from "svelte";
  import WindowBody from "./WindowBody.svelte";
  import WindowSearch from "./WindowSearch.svelte";
  import ConfigTransfer from "$components/setting/ConfigTransfer.svelte";
  import { settingsConfig as cfg } from "$lib/stores/app/settingsConfig.svelte";

  onMount(() => cfg.load());
</script>

<WindowBody>
  {#snippet header()}<WindowSearch windowId="settings-transfer" />{/snippet}
  <div class="transfer-wrapper">
    <header class="transfer-page-header">
      <h2 class="transfer-page-title">Transfert de configuration</h2>
      <p class="transfer-page-desc">
        Exportez ou importez la configuration complète pour synchroniser RencodeX entre plusieurs machines.
      </p>
    </header>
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
  .transfer-page-header {
    padding-bottom: 20px;
    border-bottom: 1px solid var(--color-border);
    margin-bottom: 4px;
  }
  .transfer-page-title {
    font-size: var(--fs-lg);
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--color-text);
    margin: 0 0 6px;
  }
  .transfer-page-desc {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    margin: 0;
    max-width: 420px;
    line-height: 1.6;
  }
</style>
