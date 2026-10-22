<!-- CodecAlertSettings.svelte — Paramètres › Notifications › Sources HEVC / AV1.
     Alertes affichées quand un fichier est déjà en HEVC ou AV1 (réencoder ajoute une seconde
     compression avec perte) : codecs concernés, portée, seuil de « faible débit », affichage dans
     le tableau et dans la fenêtre d'infos. Même mécanique que AppearanceSizeGroup : appearance.setCodecAlert()
     assainit, persiste et suit l'export / import « Thème & apparence ». -->
<script lang="ts">
  import { RotateCcw } from "@lucide/svelte";
  import { Button, SettingGroup, SettingRow, Segmented, Switch } from "$components/base";
  import { appearance } from "$lib/stores/appearance/appearance.svelte";
  import {
    BPP_PRESETS, DEFAULT_CODEC_ALERT_PREFS, isCodecAlertOff,
    type CodecAlertRow, type CodecAlertScope,
  } from "$lib/stores/appearance/codecAlertPrefsModel";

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
  title="Sources déjà en HEVC / AV1"
  description="Réencoder une vidéo déjà en HEVC ou AV1 ajoute une seconde compression avec perte, pour un gain de taille souvent faible. Ces alertes signalent ces fichiers et proposent le mode copie. Une source HEVC / AV1 réencodée en H.264 est toujours signalée : le fichier sera plus gros, avec deux pertes."
>
  <SettingRow title="Alerter pour les sources HEVC" description="H.265 / HEVC.">
    <Switch checked={prefs.hevc} label="Alerter pour les sources HEVC" onchange={(v) => appearance.setCodecAlert({ hevc: v })} />
  </SettingRow>

  <SettingRow title="Alerter pour les sources AV1" description="AV1.">
    <Switch checked={prefs.av1} label="Alerter pour les sources AV1" onchange={(v) => appearance.setCodecAlert({ av1: v })} />
  </SettingRow>

  <SettingRow
    title="Quand alerter"
    description="« Toutes les sources » signale chaque fichier HEVC / AV1 dont le profil réencode. « Faible débit seulement » ne signale que ceux pour lesquels la copie est réellement conseillée (réencodage en H.264 compris, quel que soit le débit)."
  >
    <Segmented label="Quand alerter" options={SCOPES} value={prefs.scope} onchange={(id) => appearance.setCodecAlert({ scope: id })} />
  </SettingRow>

  <SettingRow
    title="Seuil de faible débit"
    description={"Débit en dessous duquel la source est jugée déjà bien compressée (bits par pixel et par image). Plus le seuil est large, plus de fichiers sont concernés." + (customBpp ? ` Valeur actuelle : ${prefs.bppThreshold} bit/px (importée).` : "")}
  >
    <Segmented
      label="Seuil de faible débit"
      options={BPP_PRESETS.map((o) => ({ id: o.bpp, label: o.label, hint: o.hint }))}
      value={prefs.bppThreshold}
      onchange={(id) => appearance.setCodecAlert({ bppThreshold: id })}
    />
  </SettingRow>

  <SettingRow title="Dans le tableau de fichiers" description="Badge sur la ligne du fichier, avec ou sans teinte et liseré de la ligne.">
    <Segmented label="Alerte dans le tableau" options={ROWS} value={prefs.row} onchange={(id) => appearance.setCodecAlert({ row: id })} />
  </SettingRow>

  <SettingRow
    title="Bandeau dans la fenêtre d'infos"
    description="Message et bouton « Passer en copie » en haut des informations du fichier. La pastille du codec reste affichée."
  >
    <Switch checked={prefs.infoBanner} label="Bandeau dans la fenêtre d'infos" onchange={(v) => appearance.setCodecAlert({ infoBanner: v })} />
  </SettingRow>

  {#if off}
    <SettingRow title="Alertes désactivées" description="Les alertes HEVC / AV1 sont désactivées : aucun fichier ne sera signalé." descriptionTone="warn" role="status" />
  {/if}

  {#if changed}
    <SettingRow title="Valeurs par défaut">
      <Button onclick={() => appearance.resetCodecAlert()}><RotateCcw class="w-3 h-3" /> Rétablir les valeurs par défaut</Button>
    </SettingRow>
  {/if}
</SettingGroup>
