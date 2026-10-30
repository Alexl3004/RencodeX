<!-- NotificationsTab.svelte — Paramètres › Notifications (synthèse de fin de lot, alertes codec).
     Les retours d'action vont dans le journal ; pas de bulles. Distinct de Discord › Notifications
     (messages envoyés sur Discord). -->
<script lang="ts">
  import CodecAlertSettings from "./CodecAlertSettings.svelte";
  import { SettingGroup, SettingRow, Switch } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
</script>

<section class="content-section">

  <SettingGroup title="Récapitulatif avant encodage">
    <SettingRow
      title="Afficher le récapitulatif au lancement d'un lot"
      description="Réunit estimation, contrôles, tri en bibliothèque et sort des sources, fichier par fichier. Désactivé : le lot démarre directement (le tableau de tri « avant le lot » reste proposé si ce mode est choisi, et le sort des sources suit les réglages de Vérification)."
    >
      <Switch
        checked={encoder.startRecapAuto}
        label="Afficher le récapitulatif au lancement d'un lot"
        onchange={(v) => encoder.setStartRecapAuto(v)}
      />
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Synthèse de fin de lot">
    <SettingRow
      title="Ouvrir automatiquement la synthèse à la fin d'un lot"
      description="Lots de plusieurs fichiers, hors annulation (sinon : bouton « Synthèse » du bandeau)."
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
</style>
