<!-- CodecAlertSettings.svelte — Paramètres › Notifications › Sources HEVC / AV1.
     Alertes affichées quand un fichier est déjà en HEVC ou AV1 (réencoder ajoute une seconde
     compression avec perte) : codecs concernés, portée, seuil de « faible débit », affichage dans
     le tableau et dans la fenêtre d'infos. Même mécanique que ToastSettings : appearance.setCodecAlert()
     assainit, persiste et suit l'export / import « Thème & apparence ». -->
<script lang="ts">
  import { RotateCcw } from "@lucide/svelte";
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

<div class="card">
  <h3 class="card-title">Sources déjà en HEVC / AV1</h3>
  <p class="intro">
    Réencoder une vidéo déjà en HEVC ou AV1 ajoute une seconde compression avec perte, pour un gain de taille
    souvent faible. Ces alertes signalent ces fichiers et proposent le mode copie.
  </p>

  <label class="sw-row">
    <span class="sw-text">
      Alerter pour les sources HEVC
      <span class="hint">H.265 / HEVC.</span>
    </span>
    <button type="button" role="switch" aria-checked={prefs.hevc} aria-label="Alerter pour les sources HEVC"
      class="toggle" class:on={prefs.hevc}
      onclick={() => appearance.setCodecAlert({ hevc: !prefs.hevc })}></button>
  </label>

  <label class="sw-row">
    <span class="sw-text">
      Alerter pour les sources AV1
      <span class="hint">AV1.</span>
    </span>
    <button type="button" role="switch" aria-checked={prefs.av1} aria-label="Alerter pour les sources AV1"
      class="toggle" class:on={prefs.av1}
      onclick={() => appearance.setCodecAlert({ av1: !prefs.av1 })}></button>
  </label>

  <div class="opt">
    <span class="opt-label">Quand alerter</span>
    <p class="opt-hint">
      « Toutes les sources » signale chaque fichier HEVC / AV1 dont le profil réencode.
      « Faible débit seulement » ne signale que ceux pour lesquels la copie est réellement conseillée.
    </p>
    <div class="seg" role="group" aria-label="Quand alerter">
      {#each SCOPES as o}
        <button type="button" class="seg-btn" class:seg-btn--on={prefs.scope === o.id} aria-pressed={prefs.scope === o.id}
          onclick={() => appearance.setCodecAlert({ scope: o.id })}>{o.label}</button>
      {/each}
    </div>
  </div>

  <div class="opt">
    <span class="opt-label">Seuil de faible débit</span>
    <p class="opt-hint">
      Débit en dessous duquel la source est jugée déjà bien compressée (bits par pixel et par image).
      Plus le seuil est large, plus de fichiers sont concernés.{#if customBpp} Valeur actuelle : <span class="opt-val">{prefs.bppThreshold} bit/px</span> (importée).{/if}
    </p>
    <div class="seg" role="group" aria-label="Seuil de faible débit">
      {#each BPP_PRESETS as o}
        <button type="button" class="seg-btn" class:seg-btn--on={prefs.bppThreshold === o.bpp} aria-pressed={prefs.bppThreshold === o.bpp}
          onclick={() => appearance.setCodecAlert({ bppThreshold: o.bpp })}>{o.label} <span class="seg-hint">{o.hint}</span></button>
      {/each}
    </div>
  </div>

  <div class="opt">
    <span class="opt-label">Dans le tableau de fichiers</span>
    <p class="opt-hint">Badge sur la ligne du fichier, avec ou sans teinte et liseré de la ligne.</p>
    <div class="seg" role="group" aria-label="Alerte dans le tableau">
      {#each ROWS as o}
        <button type="button" class="seg-btn" class:seg-btn--on={prefs.row === o.id} aria-pressed={prefs.row === o.id}
          onclick={() => appearance.setCodecAlert({ row: o.id })}>{o.label}</button>
      {/each}
    </div>
  </div>

  <label class="sw-row">
    <span class="sw-text">
      Bandeau dans la fenêtre d'infos
      <span class="hint">Message et bouton « Passer en copie » en haut des informations du fichier. La pastille du codec reste affichée.</span>
    </span>
    <button type="button" role="switch" aria-checked={prefs.infoBanner} aria-label="Bandeau dans la fenêtre d'infos"
      class="toggle" class:on={prefs.infoBanner}
      onclick={() => appearance.setCodecAlert({ infoBanner: !prefs.infoBanner })}></button>
  </label>

  {#if off}
    <p class="note" role="status">Les alertes HEVC / AV1 sont désactivées : aucun fichier ne sera signalé.</p>
  {/if}

  {#if changed}
    <div class="actions">
      <button type="button" class="act" onclick={() => appearance.resetCodecAlert()}>
        <RotateCcw class="w-3 h-3" /> Rétablir les valeurs par défaut
      </button>
    </div>
  {/if}
</div>

<style>
  .card { display: flex; flex-direction: column; padding: 18px 20px; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
  .card-title { display: flex; align-items: center; gap: 9px; margin: 0 0 14px; font-size: var(--fs-md); font-weight: 600; letter-spacing: -0.01em; color: var(--color-text); }
  .card-title::before { content: ""; width: 3px; height: 14px; border-radius: 1px; background: var(--color-accent); }
  .card > * + * { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--color-border); }
  .card > .card-title + * { margin-top: 0; padding-top: 0; border-top: 0; }
  .intro { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); max-width: 560px; }

  .sw-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; cursor: pointer; }
  .sw-text { display: flex; flex-direction: column; gap: 3px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-sm); color: var(--color-text); }
  .hint { font-size: var(--fs-xs); color: var(--color-subtext); line-height: 1.5; max-width: 460px; }

  .opt { display: grid; grid-template-columns: minmax(170px, 1fr) minmax(0, auto); grid-template-areas: "label ctl" "hint ctl"; column-gap: 24px; row-gap: 3px; align-items: start; }
  .opt-label { grid-area: label; font-family: var(--font-ui), sans-serif; font-size: var(--fs-sm); font-weight: 500; line-height: 1.35; color: var(--color-text); }
  .opt-hint { grid-area: hint; margin: 0; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); max-width: 420px; }
  .opt-val { font-weight: 600; color: var(--color-text); }
  .opt > .seg { grid-area: ctl; justify-self: end; }

  .seg { display: inline-flex; flex-wrap: wrap; justify-content: flex-end; gap: 2px; padding: 3px; background: var(--color-field, var(--color-surface)); border: 1px solid var(--color-border); border-radius: var(--radius-md); }
  .seg-btn {
    padding: 5px 12px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); font-weight: 500; white-space: nowrap;
    color: var(--color-subtext); background: transparent; border: 1px solid transparent; border-radius: var(--radius-sm); cursor: pointer;
    transition: color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1));
  }
  .seg-btn:hover { color: var(--color-text); background: color-mix(in srgb, var(--color-accent) 8%, transparent); }
  .seg-btn--on, .seg-btn--on:hover { color: var(--color-text); background: color-mix(in srgb, var(--color-accent) 16%, var(--color-surface)); border-color: color-mix(in srgb, var(--color-accent) 45%, transparent); }
  .seg-hint { margin-left: 4px; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); opacity: 0.6; }

  .note { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-warning); }

  .actions { display: flex; }
  .act {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    padding: 6px 12px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); font-weight: 500;
    color: var(--color-subtext); background: transparent;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer;
    white-space: nowrap; transition: border-color calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .act:hover { border-color: var(--color-accent); color: var(--color-text); background: color-mix(in srgb, var(--color-accent) 7%, transparent); }

  @media (max-width: 720px) {
    .opt { grid-template-columns: minmax(0, 1fr); grid-template-areas: "label" "hint" "ctl"; row-gap: 6px; }
    .opt > .seg { justify-self: start; margin-top: 4px; }
    .seg { justify-content: flex-start; }
  }
</style>
