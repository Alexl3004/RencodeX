<!-- NotificationsTab.svelte — Paramètres › Notifications (la revue avant le lot, la synthèse et le rapport de fin de fichier
     sont dans Encodage › Déroulement du lot) :
       windows  — notifications Windows (centre de notifications), envoyées par le backend, qui relit ces réglages sur disque ;
       codec    — alertes HEVC / AV1.
     app      — messages flottants de l'application (NoticeBar) : catégories, durées, position, apparence ;
     Les erreurs vont dans le journal. Distinct de Discord › Notifications
     (messages envoyés sur Discord). Textes volontairement courts : une ligne d'explication par réglage. -->
<script lang="ts">
  import CodecAlertSettings from "./CodecAlertSettings.svelte";
  import NoticeSettings from "./NoticeSettings.svelte";
  import { SettingGrid, SettingGroup, SettingPage, SettingRow, SettingStats, Switch } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";

  // Direction B : chiffres clés en tête de page.
  const onOff = (v: boolean) => (v ? "Activée" : "Désactivée");
  const stats = $derived.by((): StatItem[] => {
    const a = appearance.codecAlert;
    const codecs = [a.hevc && "HEVC", a.av1 && "AV1"].filter(Boolean).join(" et ");
    return [
      { label: "Fin de lot", value: onOff(encoder.nativeNotifyBatch), detail: "Notification Windows", tone: encoder.nativeNotifyBatch ? "ok" : "off" },
      { label: "Chaque fichier", value: onOff(encoder.nativeNotifyFile), detail: "Notification Windows", tone: encoder.nativeNotifyFile ? "ok" : "off" },
      { label: "Alertes de codec", value: codecs || "Aucune", detail: codecs ? "Sources déjà compressées" : undefined, tone: codecs ? "ok" : "off" },
      { label: "Quand alerter", value: a.scope === "all" ? "Toutes" : "Faible débit", detail: a.scope === "all" ? "Chaque source HEVC / AV1" : `Sous ${a.bppThreshold.toLocaleString("fr-FR")} bit/px`, tone: codecs ? "ok" : "off" },
    ];
  });

</script>

<!-- Page à navigation : messages dans l'application (pleine largeur), puis notifications Windows | alertes codec. -->
<SettingPage title="Notifications" nav heading description="Ce que RenCodeX vous signale pendant et après un lot.">
  <SettingStats items={stats} label="État des notifications" />
  <SettingGrid>
    <!-- Messages dans l'application : pleine largeur ; puis Windows | alertes de codec, côte à côte. -->
    <NoticeSettings boxed wide />
    <SettingGroup boxed title="Notifications Windows" description="Affichées dans le centre de notifications, même quand la fenêtre est réduite.">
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
    <CodecAlertSettings boxed />
  </SettingGrid>
</SettingPage>

<style>
</style>
