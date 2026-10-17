<!-- NotificationsTab.svelte — Paramètres › Notifications (bulles affichées dans l'application).
     Distinct de Discord › Notifications (messages envoyés sur Discord). -->
<script lang="ts">
  import ToastSettings from "./ToastSettings.svelte";
  import CodecAlertSettings from "./CodecAlertSettings.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
</script>

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Notifications</h2>
      <p class="section-desc">Bulles de notification (position, durée, apparence), synthèse de fin de lot et alertes sur les sources déjà en HEVC / AV1.</p>
    </div>
  </header>

  <div class="card">
    <h3 class="card-title">Synthèse de fin de lot</h3>
    <label class="sw-row">
      <span class="sw-text">
        Ouvrir automatiquement la synthèse à la fin d'un lot
        <span class="sw-hint">Lots de plusieurs fichiers, hors annulation. Sinon, elle reste accessible depuis le bouton « Synthèse » du bandeau du bas et depuis la notification de fin.</span>
      </span>
      <button type="button" role="switch" aria-checked={encoder.batchSummaryAuto} aria-label="Ouvrir automatiquement la synthèse à la fin d'un lot"
        class="toggle" class:on={encoder.batchSummaryAuto}
        onclick={() => encoder.setBatchSummaryAuto(!encoder.batchSummaryAuto)}></button>
    </label>
  </div>

  <ToastSettings />

  <CodecAlertSettings />
</section>

<style>
  .content-section { padding: 28px 32px; display: flex; flex-direction: column; gap: 20px; }
  .section-header {
    display: flex; align-items: flex-start; justify-content: space-between; gap: 16px;
    margin-bottom: 4px; padding-bottom: 20px; border-bottom: 1px solid var(--color-border);
  }
  .section-title { font-size: var(--fs-lg); font-weight: 600; color: var(--color-text); letter-spacing: -0.02em; margin: 0 0 6px; }
  .card { display: flex; flex-direction: column; gap: 12px; padding: 14px 16px; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-md); }
  .card-title { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .sw-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; cursor: pointer; }
  .sw-text { display: flex; flex-direction: column; gap: 3px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-sm); color: var(--color-text); }
  .sw-hint { font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; max-width: 460px; }
  .section-desc { font-size: var(--fs-sm); color: var(--color-subtext); line-height: 1.6; max-width: 380px; margin: 0; }
</style>
