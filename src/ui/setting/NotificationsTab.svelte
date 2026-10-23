<!-- NotificationsTab.svelte — Paramètres › Notifications (synthèse de fin de lot, alertes codec).
     Les retours d'action vont dans le journal ; pas de bulles. Distinct de Discord › Notifications
     (messages envoyés sur Discord). -->
<script lang="ts">
  import CodecAlertSettings from "./CodecAlertSettings.svelte";
  import { SettingGroup, SettingRow, Switch } from "$components/base";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { inspector } from "$lib/stores/app/inspector.store.svelte";
</script>

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Notifications</h2>
      <p class="section-desc">Synthèse de fin de lot, rapport de fin de fichier et alertes sur les sources déjà en HEVC / AV1 (surtout si elles sont réencodées en H.264).</p>
    </div>
  </header>

  <SettingGroup title="Synthèse de fin de lot">
    <SettingRow
      title="Ouvrir automatiquement la synthèse à la fin d'un lot"
      description="Lots de plusieurs fichiers, hors annulation. Sinon, elle reste accessible depuis le bouton « Synthèse » du bandeau du bas."
    >
      <Switch
        checked={encoder.batchSummaryAuto}
        label="Ouvrir automatiquement la synthèse à la fin d'un lot"
        onchange={(v) => encoder.setBatchSummaryAuto(v)}
      />
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Rapport de fin de fichier">
    <SettingRow
      title="Ouvrir l'onglet Infos quand le fichier inspecté se termine"
      description="Affiche le rapport (vérification, tailles, durée…) dès la fin du fichier, seulement s'il est le seul fichier inspecté et que l'inspecteur est sur « Pistes ». Rien ne bouge si vous êtes sur un autre onglet, dans une fenêtre ou en train de saisir."
    >
      <Switch
        checked={inspector.autoOpenInfos}
        label="Ouvrir l'onglet Infos quand le fichier inspecté se termine"
        onchange={(v) => inspector.setAutoOpenInfos(v)}
      />
    </SettingRow>
  </SettingGroup>

  <CodecAlertSettings />
</section>

<style>
  .content-section { padding: var(--win-pad-page, 28px 32px); display: flex; flex-direction: column; gap: var(--win-gap, 24px); }
  .section-header {
    display: flex; align-items: flex-start; justify-content: space-between; gap: 16px;
    margin-bottom: 4px; padding-bottom: 20px; border-bottom: 1px solid var(--color-border);
  }
  .section-title { font-size: var(--fs-lg); font-weight: 600; color: var(--color-text); letter-spacing: -0.02em; margin: 0 0 6px; }
  .section-desc { font-size: var(--fs-sm); color: var(--color-subtext); line-height: 1.6; max-width: 380px; margin: 0; }
</style>
