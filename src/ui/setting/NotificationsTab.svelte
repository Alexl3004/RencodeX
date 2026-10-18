<!-- NotificationsTab.svelte — Paramètres › Notifications (bulles affichées dans l'application).
     Distinct de Discord › Notifications (messages envoyés sur Discord). -->
<script lang="ts">
  import ToastSettings from "./ToastSettings.svelte";
  import CodecAlertSettings from "./CodecAlertSettings.svelte";
  import { SettingGroup, SettingRow, Switch } from "$components/base";
  import { encoder } from "$lib/stores/encoder.svelte";
</script>

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Notifications</h2>
      <p class="section-desc">Bulles de notification (position, durée, apparence), synthèse de fin de lot et alertes sur les sources déjà en HEVC / AV1.</p>
    </div>
  </header>

  <SettingGroup title="Synthèse de fin de lot">
    <SettingRow
      title="Ouvrir automatiquement la synthèse à la fin d'un lot"
      description="Lots de plusieurs fichiers, hors annulation. Sinon, elle reste accessible depuis le bouton « Synthèse » du bandeau du bas et depuis la notification de fin."
    >
      <Switch
        checked={encoder.batchSummaryAuto}
        label="Ouvrir automatiquement la synthèse à la fin d'un lot"
        onchange={(v) => encoder.setBatchSummaryAuto(v)}
      />
    </SettingRow>
  </SettingGroup>

  <ToastSettings />

  <CodecAlertSettings />
</section>

<style>
  .content-section { padding: 28px 32px; display: flex; flex-direction: column; gap: 24px; }
  .section-header {
    display: flex; align-items: flex-start; justify-content: space-between; gap: 16px;
    margin-bottom: 4px; padding-bottom: 20px; border-bottom: 1px solid var(--color-border);
  }
  .section-title { font-size: var(--fs-lg); font-weight: 600; color: var(--color-text); letter-spacing: -0.02em; margin: 0 0 6px; }
  .section-desc { font-size: var(--fs-sm); color: var(--color-subtext); line-height: 1.6; max-width: 380px; margin: 0; }
</style>
