<!-- NotificationsTab.svelte — Paramètres › Notifications (bulles affichées dans l'application).
     Distinct de Discord › Notifications (messages envoyés sur Discord). -->
<script lang="ts">
  import ToastSettings from "./ToastSettings.svelte";
</script>

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Notifications</h2>
      <p class="section-desc">Position, durée et apparence des bulles de notification (succès, erreurs, avertissements…).</p>
    </div>
  </header>

  <ToastSettings />
</section>

<style>
  .content-section { padding: 28px 32px; display: flex; flex-direction: column; gap: 20px; }
  .section-header {
    display: flex; align-items: flex-start; justify-content: space-between; gap: 16px;
    margin-bottom: 4px; padding-bottom: 20px; border-bottom: 1px solid var(--color-border);
  }
  .section-title { font-size: var(--fs-lg); font-weight: 600; color: var(--color-text); letter-spacing: -0.02em; margin: 0 0 6px; }
  .section-desc { font-size: var(--fs-sm); color: var(--color-subtext); line-height: 1.6; max-width: 380px; margin: 0; }
</style>
