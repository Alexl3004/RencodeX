<!-- NotificationsTab.svelte — Paramètres › Notifications (la revue avant le lot, la synthèse et le rapport de fin de fichier
     sont dans Encodage › Déroulement du lot) :
       windows  — notifications Windows (centre de notifications), envoyées par le backend, qui relit ces réglages sur disque ;
       codec    — alertes HEVC / AV1.
     Les retours d'action vont dans le journal ; pas de bulles dans l'app. Distinct de Discord › Notifications
     (messages envoyés sur Discord). Textes volontairement courts : une ligne d'explication par réglage. -->
<script lang="ts">
  import CodecAlertSettings from "./CodecAlertSettings.svelte";
  import { SettingColumn, SettingGroup, SettingPage, SettingRow, Switch } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";

</script>

<!-- Page à navigation : une section à la fois (Windows · alertes codec). -->
<SettingPage title="Notifications" nav heading description="Ce que RenCodeX vous signale pendant et après un lot.">
  <SettingColumn>
    <SettingGroup title="Notifications Windows" description="Affichées dans le centre de notifications, même quand la fenêtre est réduite.">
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
