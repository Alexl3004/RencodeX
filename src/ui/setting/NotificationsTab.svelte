<!-- NotificationsTab.svelte — Paramètres › Notifications, une vue à la fois (choisie par SettingsNotificationsWindow) :
       app      — récapitulatif avant le lot, synthèse de fin de lot, rapport de fin de fichier (fenêtres de l'application) ;
       windows  — notifications Windows (centre de notifications), envoyées par le backend, qui relit ces réglages sur disque ;
       codec    — alertes HEVC / AV1.
     Les retours d'action vont dans le journal ; pas de bulles dans l'app. Distinct de Discord › Notifications
     (messages envoyés sur Discord). Textes volontairement courts : une ligne d'explication par réglage. -->
<script lang="ts">
  import CodecAlertSettings from "./CodecAlertSettings.svelte";
  import { SettingColumn, SettingGroup, SettingPage, SettingRow, Switch } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";

</script>

<!-- Page à navigation : une section à la fois (avant et après l'encodage · Windows · alertes codec). -->
<SettingPage title="Notifications" nav>
  <SettingColumn>
    <SettingGroup title="Avant et après l'encodage">
      <SettingRow
        title="Revue avant le lot"
        description="La file laisse place à la revue du lot : estimation, contrôles, réglages, notifications et sort des sources, fichier par fichier. Désactivé : le lot démarre directement."
      >
        <Switch
          checked={encoder.startRecapAuto}
          label="Afficher le récapitulatif au lancement d'un lot"
          onchange={(v) => encoder.setStartRecapAuto(v)}
        />
      </SettingRow>
      <SettingRow
        title="Synthèse à la fin d'un lot"
        description="S'ouvre seule pour les lots de plusieurs fichiers, hors annulation (sinon : bouton « Synthèse » du bandeau)."
      >
        <Switch
          checked={encoder.batchSummaryAuto}
          label="Ouvrir automatiquement la synthèse à la fin d'un lot"
          onchange={(v) => encoder.setBatchSummaryAuto(v)}
        />
      </SettingRow>
      <SettingRow
        title="Rapport à la fin d'un fichier"
        description="Ouvre l'onglet Infos dès que le fichier inspecté se termine, s'il est le seul inspecté et que l'inspecteur est sur « Pistes »."
      >
        <Switch
          checked={inspector.autoOpenInfos}
          label="Ouvrir l'onglet Infos quand le fichier inspecté se termine"
          onchange={(v) => inspector.setAutoOpenInfos(v)}
        />
      </SettingRow>
    </SettingGroup>
  </SettingColumn>
  <SettingColumn>
    <SettingGroup title="Notifications Windows">
      <SettingRow
        title="À la fin d'un lot"
        description="Résumé : fichiers, réduction, espace économisé, durée. Inclut l'annulation de la file. Un lot d'un seul fichier n'envoie que la notification du fichier."
      >
        <Switch
          checked={encoder.nativeNotifyBatch}
          label="Notification Windows à la fin d'un lot"
          onchange={(v) => encoder.setNativeNotifyBatch(v)}
        />
      </SettingRow>
      <SettingRow
        title="Pour chaque fichier"
        description="Fichier terminé, en échec, ignoré ou annulé. À couper pour les gros lots : le centre de notifications se remplit vite."
      >
        <Switch
          checked={encoder.nativeNotifyFile}
          label="Notification Windows pour chaque fichier"
          onchange={(v) => encoder.setNativeNotifyFile(v)}
        />
      </SettingRow>
    </SettingGroup>
  </SettingColumn>
  <SettingColumn>
    <CodecAlertSettings />
  </SettingColumn>
</SettingPage>

<style>
</style>
