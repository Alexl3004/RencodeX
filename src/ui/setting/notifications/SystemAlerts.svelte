<!-- SystemAlerts.svelte — Paramètres › Notifications › Windows et codecs : notifications Windows (envoyées par le backend, qui
     relit ces réglages sur disque) et alertes sur les sources déjà en HEVC ou AV1 (appearance.setCodecAlert() persiste). -->
<script lang="ts">
  import { ALERT_HELP } from "#lib/ui/settingsHelp";
  import { Button, Select, Switch } from "#components/base";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { fromSegments } from "#lib/ui/selectModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { BPP_PRESETS, DEFAULT_CODEC_ALERT_PREFS, type CodecAlertRow, type CodecAlertScope } from "#lib/stores/appearance/codecAlertPrefsModel";

  const prefs = $derived(appearance.codecAlert);
  const changed = $derived(JSON.stringify(prefs) !== JSON.stringify(DEFAULT_CODEC_ALERT_PREFS));
  const customBpp = $derived(!BPP_PRESETS.some((p) => p.bpp === prefs.bppThreshold));

  const SCOPES: { id: CodecAlertScope; label: string }[] = [
    { id: "all", label: "Toutes les sources" },
    { id: "lowBitrate", label: "Faible débit seulement" },
  ];
  const ROWS: { id: CodecAlertRow; label: string }[] = [
    { id: "tint", label: "Teinte + badge" },
    { id: "badge", label: "Badge seul" },
    { id: "off", label: "Aucune" },
  ];
</script>

<div class="sa">
  <ServicePanel title="Notifications Windows">
    <ServiceRow label="À la fin d'un lot" detail="Fichiers, réduction, espace économisé et durée, même si la file est annulée. Un lot d'un seul fichier n'envoie que la notification du fichier." wrap>
      <Switch checked={encoder.nativeNotifyBatch} label="Notification Windows à la fin d'un lot" onchange={(v) => encoder.setNativeNotifyBatch(v)} />
    </ServiceRow>
    <ServiceRow label="Pour chaque fichier" detail="Terminé, en échec, ignoré ou annulé. À désactiver pour les gros lots." wrap>
      <Switch checked={encoder.nativeNotifyFile} label="Notification Windows pour chaque fichier" onchange={(v) => encoder.setNativeNotifyFile(v)} />
    </ServiceRow>
    <div class="screen" aria-hidden="true">
      <div class={["toast", !encoder.nativeNotifyBatch && "toast--off"]}><b>Lot terminé</b><span>12 fichiers, 38 % plus légers</span><span>21,4 Go économisés en 1 h 12</span></div>
    </div>
    <p>Exemple. Affichées dans le centre de notifications, même fenêtre réduite.</p>
  </ServicePanel>

  <ServicePanel title="Sources déjà en HEVC ou AV1" note="Les réencoder dégrade encore l'image, pour un gain souvent faible. L'alerte propose la copie.">
    {#snippet actions()}<Button variant="ghost" disabled={!changed} aria-label="Rétablir les valeurs par défaut des alertes de codec" onclick={() => appearance.resetCodecAlert()}>Valeurs par défaut</Button>{/snippet}
    <ServiceRow label="Alerter pour HEVC" help={ALERT_HELP.hevc}>
      <Switch checked={prefs.hevc} label="Alerter pour les sources HEVC" onchange={(v) => appearance.setCodecAlert({ hevc: v })} />
    </ServiceRow>
    <ServiceRow label="Alerter pour AV1" help={ALERT_HELP.av1}>
      <Switch checked={prefs.av1} label="Alerter pour les sources AV1" onchange={(v) => appearance.setCodecAlert({ av1: v })} />
    </ServiceRow>
    <ServiceRow label="Quand alerter" help={ALERT_HELP.when} detail="Un réencodage vers H.264 est toujours signalé" wrap>
      <Select class="w-48" aria-label="Quand alerter" options={fromSegments(SCOPES)} value={prefs.scope} onchange={(id) => appearance.setCodecAlert({ scope: id })} />
    </ServiceRow>
    <ServiceRow label="Seuil de faible débit" help={ALERT_HELP.threshold} detail={customBpp ? `Valeur importée : ${prefs.bppThreshold.toLocaleString("fr-FR")} bit/px` : "Sous ce débit, la source est jugée déjà bien compressée"} wrap>
      <Select class="w-48" aria-label="Seuil de faible débit" options={fromSegments(BPP_PRESETS.map((o) => ({ id: o.bpp, label: o.label, hint: o.hint })))}
        value={prefs.bppThreshold} onchange={(id) => appearance.setCodecAlert({ bppThreshold: id })} />
    </ServiceRow>
    <ServiceRow label="Dans le tableau de fichiers" detail="Sur la ligne du fichier" wrap>
      <Select class="w-48" aria-label="Alerte dans le tableau" options={fromSegments(ROWS)} value={prefs.row} onchange={(id) => appearance.setCodecAlert({ row: id })} />
    </ServiceRow>
    <ServiceRow label="Bandeau dans l'inspecteur" detail="Avec le bouton « Passer en copie »" wrap>
      <Switch checked={prefs.infoBanner} label="Bandeau dans l'inspecteur" onchange={(v) => appearance.setCodecAlert({ infoBanner: v })} />
    </ServiceRow>
  </ServicePanel>
</div>

<style>
  .sa { flex: 1 0 auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-6); }
  .screen { position: relative; flex: 1 0 calc(var(--ctl-h-lg) * 3); overflow: hidden; margin-top: var(--sp-4); background: var(--color-layer-0); border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .toast { position: absolute; right: var(--sp-5); bottom: var(--sp-5); display: grid; gap: var(--sp-1); box-sizing: border-box; width: 60%; padding: var(--sp-4) var(--sp-5); background: var(--color-layer-3); border: 1px solid var(--color-border2); border-radius: var(--r-card); font-size: var(--fs-xs); color: var(--color-subtext); }
  .toast b { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .toast--off { visibility: hidden; }
  p { margin: var(--sp-4) 0 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  @container win (max-width: 660px) { .sa { grid-template-columns: minmax(0, 1fr); } }
</style>
