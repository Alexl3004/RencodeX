<!-- CodecAlertSettings.svelte — Paramètres › Notifications › Sources HEVC / AV1.
     Alertes affichées quand un fichier est déjà en HEVC ou AV1 (réencoder ajoute une seconde
     compression avec perte) : codecs concernés, portée, seuil de « faible débit », affichage dans
     le tableau et dans la fenêtre d'infos. Même mécanique que AppearanceSizeGroup : appearance.setCodecAlert()
     assainit, persiste et suit l'export / import « Thème & apparence ». -->
<script lang="ts">
  import { ALERT_HELP } from "#lib/ui/settingsHelp";
  import { RotateCcw } from "@lucide/svelte";
  import { Button, SettingGroup, SettingRow, Switch, Select } from "#components/base";
  import { fromSegments } from "#lib/ui/selectModel";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import {
    BPP_PRESETS, DEFAULT_CODEC_ALERT_PREFS, isCodecAlertOff,
    type CodecAlertRow, type CodecAlertScope,
  } from "#lib/stores/appearance/codecAlertPrefsModel";

  /** Direction B : groupe posé dans une seule carte (page Notifications). */
  let { boxed = false }: { boxed?: boolean } = $props();
  const prefs = $derived(appearance.codecAlert);
  const off = $derived(isCodecAlertOff(prefs));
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

<SettingGroup
  {boxed}
  title="Sources déjà en HEVC / AV1"
  description="Réencoder une source déjà en HEVC ou AV1 ajoute une seconde compression avec perte, pour un gain souvent faible. Ces alertes la signalent et proposent la copie. Un réencodage vers H.264 est toujours signalé."
>
  <SettingRow title="Alerter pour les sources HEVC" help={ALERT_HELP.hevc}>
    <Switch checked={prefs.hevc} label="Alerter pour les sources HEVC" onchange={(v) => appearance.setCodecAlert({ hevc: v })} />
  </SettingRow>

  <SettingRow title="Alerter pour les sources AV1" help={ALERT_HELP.av1}>
    <Switch checked={prefs.av1} label="Alerter pour les sources AV1" onchange={(v) => appearance.setCodecAlert({ av1: v })} />
  </SettingRow>

  <SettingRow
    title="Quand alerter"
    help={ALERT_HELP.when}
    description="« Toutes » : chaque source HEVC / AV1 dont le profil réencode. « Faible débit » : seulement si la copie est vraiment conseillée (réencodage vers H.264 toujours signalé)."
  >
    <Select size="sm" class="w-48" aria-label="Quand alerter" options={fromSegments(SCOPES)} value={prefs.scope} onchange={(id) => appearance.setCodecAlert({ scope: id })} />
  </SettingRow>

  <SettingRow
    title="Seuil de faible débit"
    help={ALERT_HELP.threshold}
    description={"Sous ce débit (bits par pixel et par image), la source est jugée déjà bien compressée. Plus il est large, plus de fichiers sont concernés." + (customBpp ? ` Valeur actuelle : ${prefs.bppThreshold} bit/px (importée).` : "")}
  >
    <Select size="sm" class="w-48"
      aria-label="Seuil de faible débit"
      options={fromSegments(BPP_PRESETS.map((o) => ({ id: o.bpp, label: o.label, hint: o.hint })))}
      value={prefs.bppThreshold}
      onchange={(id) => appearance.setCodecAlert({ bppThreshold: id })}
    />
  </SettingRow>

  <SettingRow title="Dans le tableau de fichiers" description="Badge sur la ligne du fichier, avec ou sans teinte.">
    <Select size="sm" class="w-48" aria-label="Alerte dans le tableau" options={fromSegments(ROWS)} value={prefs.row} onchange={(id) => appearance.setCodecAlert({ row: id })} />
  </SettingRow>

  <SettingRow
    title="Bandeau dans la fenêtre d'infos"
    description="Message et bouton « Passer en copie » en haut des infos du fichier."
  >
    <Switch checked={prefs.infoBanner} label="Bandeau dans la fenêtre d'infos" onchange={(v) => appearance.setCodecAlert({ infoBanner: v })} />
  </SettingRow>

  {#if off}
    <SettingRow title="Alertes désactivées" description="Les alertes HEVC / AV1 sont désactivées : aucun fichier ne sera signalé." descriptionTone="warn" role="status" />
  {/if}

  {#if changed}
    <SettingRow title="Valeurs par défaut">
      <Button onclick={() => appearance.resetCodecAlert()}><RotateCcw class="ico" /> Rétablir les valeurs par défaut</Button>
    </SettingRow>
  {/if}
</SettingGroup>
