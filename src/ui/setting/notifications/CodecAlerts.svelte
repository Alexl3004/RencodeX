<!-- CodecAlerts.svelte — Paramètres › Notifications et Windows › Alertes de codec : sources déjà en HEVC ou AV1
     (appearance.setCodecAlert() persiste). -->
<script lang="ts">
  import { ALERT_HELP } from "#lib/ui/settingsHelp";
  import { Button, Select, Switch } from "#components/base";
  import ServiceChoices from "#components/setting/service/ServiceChoices.svelte";
  import ServiceFoot from "#components/setting/service/ServiceFoot.svelte";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { fromSegments } from "#lib/ui/selectModel";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { BPP_PRESETS, DEFAULT_CODEC_ALERT_PREFS, type CodecAlertRow, type CodecAlertScope } from "#lib/stores/appearance/codecAlertPrefsModel";

  const prefs = $derived(appearance.codecAlert);
  const changed = $derived(JSON.stringify(prefs) !== JSON.stringify(DEFAULT_CODEC_ALERT_PREFS));
  const customBpp = $derived(!BPP_PRESETS.some((p) => p.bpp === prefs.bppThreshold));

  const SCOPES: { id: CodecAlertScope; label: string; desc: string }[] = [
    { id: "lowBitrate", label: "Faible débit seulement", desc: "La source est déjà bien compressée." },
    { id: "all", label: "Toutes les sources", desc: "À chaque vidéo HEVC ou AV1." },
  ];
  const ROWS: { id: CodecAlertRow; label: string }[] = [
    { id: "tint", label: "Teinte + badge" },
    { id: "badge", label: "Badge seul" },
    { id: "off", label: "Aucune" },
  ];
</script>

<ServiceGrid>
  <ServicePanel title="Quand alerter" note="Réencoder une vidéo déjà en HEVC ou AV1 l'abîme pour peu de gain">
    <ServiceRow label="Alerter pour HEVC" help={ALERT_HELP.hevc}>
      <Switch checked={prefs.hevc} label="Alerter pour les sources HEVC" onchange={(v) => appearance.setCodecAlert({ hevc: v })} />
    </ServiceRow>
    <ServiceRow label="Alerter pour AV1" help={ALERT_HELP.av1}>
      <Switch checked={prefs.av1} label="Alerter pour les sources AV1" onchange={(v) => appearance.setCodecAlert({ av1: v })} />
    </ServiceRow>
    <ServiceChoices label="Quand alerter" options={SCOPES} value={prefs.scope} onchange={(id) => appearance.setCodecAlert({ scope: id })} />
    <ServiceRow disabled={prefs.scope === "all"} label="Seuil de faible débit" help={ALERT_HELP.threshold} detail={customBpp ? `Valeur importée : ${prefs.bppThreshold.toLocaleString("fr-FR")} bit/px` : "Sous ce débit, la source est jugée déjà bien compressée"} wrap>
      <Select class="w-48" disabled={prefs.scope === "all"} aria-label="Seuil de faible débit" options={fromSegments(BPP_PRESETS.map((o) => ({ id: o.bpp, label: o.label, hint: o.hint })))}
        value={prefs.bppThreshold} onchange={(id) => appearance.setCodecAlert({ bppThreshold: id })} />
    </ServiceRow>
  </ServicePanel>

  <ServicePanel title="Où l'afficher" note="L'alerte propose de copier la vidéo au lieu de la réencoder">
    <ServiceRow label="Dans le tableau de fichiers" detail="Sur la ligne du fichier" wrap>
      <Select class="w-48" aria-label="Alerte dans le tableau" options={fromSegments(ROWS)} value={prefs.row} onchange={(id) => appearance.setCodecAlert({ row: id })} />
    </ServiceRow>
    <ServiceRow label="Bandeau dans l'inspecteur" detail="Avec le bouton « Passer en copie »" wrap>
      <Switch checked={prefs.infoBanner} label="Bandeau dans l'inspecteur" onchange={(v) => appearance.setCodecAlert({ infoBanner: v })} />
    </ServiceRow>
    <ServiceFoot note="Un réencodage vers H.264 est toujours signalé.">
      <Button variant="ghost" disabled={!changed} aria-label="Rétablir les valeurs par défaut des alertes de codec" onclick={() => appearance.resetCodecAlert()}>Valeurs par défaut</Button>
    </ServiceFoot>
  </ServicePanel>
</ServiceGrid>
