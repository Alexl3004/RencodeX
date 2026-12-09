<!--
  DelayBar — barre de calage sous la vidéo (toujours visible) : décalage de la piste sur une ligne, pas fins de part et
  d'autre d'une saisie libre (ms ou « 1,5 s »), retour à 0 / à la valeur du fichier ; en dessous, les méthodes de calage
  de la vue (`children` : caler sur la réplique, deux points, cadence… ou repères audio).
  Au-dessus, si la vue fournit plusieurs pistes (`audioOptions`) : « Piste audio » entendue pendant le calage.
  Présentation seulement : la vue possède la valeur (règles de #lib/audio/audioSyncModel).
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { Button, Field, Note, Select } from "#components/base";
  import { RotateCcw, Undo2 } from "@lucide/svelte";
  import { MAX_AUDIO_DELAY_MS, NUDGE_STEPS_MS, clampDelayMs, describeDelay, explainDelay, parseDelayInput } from "#lib/audio/audioSyncModel";
  import { explainSubtitleDelay } from "#lib/subtitles/trackDelayModel";

  let { delayMs, initialMs, onchange, kind = "audio", disabled = false, message: outer = null, children, audioOptions = [], audio = 0, onaudio }: {
    delayMs: number;
    /** Valeur enregistrée dans le fichier (point de retour). */
    initialMs: number;
    onchange: (ms: number) => void;
    kind?: "audio" | "subtitle";
    disabled?: boolean;
    /** Message de la vue (ex. décalage refusé par le store). */
    message?: string | null;
    children?: Snippet;
    /** Pistes audio du fichier (rang → libellé) ; la ligne n'apparaît qu'à partir de deux. */
    audioOptions?: readonly { value: number; label: string; title?: string }[];
    /** Rang de la piste entendue. */
    audio?: number;
    onaudio?: (rank: number) => void;
  } = $props();

  const uid = $props.id();
  const sub = $derived(kind === "subtitle");
  const noun = $derived(sub ? "les sous-titres" : "l'audio");
  let text = $state<string | null>(null);
  let message = $state<string | null>(null);
  const stepLabel = (ms: number) => (ms >= 1000 ? `${ms / 1000} s` : `${ms} ms`);

  function set(ms: number) {
    const clamped = clampDelayMs(ms);
    message = clamped !== ms ? `Décalage limité à ±${MAX_AUDIO_DELAY_MS / 1000} s.` : null;
    onchange(clamped);
  }
  function commit() {
    const raw = text;
    text = null;
    if (raw === null) return;
    const ms = parseDelayInput(raw);
    if (ms === null) { message = "Saisissez des millisecondes (ex. 250) ou des secondes (ex. -1,5 s)."; return; }
    set(ms);
  }
</script>

<div class="db">
  {#if audioOptions.length > 1 && onaudio}
    <div class="db-row">
      <span class="db-lbl" id="{uid}-audio">Piste audio</span>
      <Select size="sm" class="db-audio" aria-labelledby="{uid}-audio" title="Piste entendue pendant le calage (n'est pas modifiée)" options={audioOptions} value={audio} onchange={onaudio} />
    </div>
  {/if}
  <div class="db-row" role="group" aria-label="Décalage">
    <span class="db-lbl">Décalage</span>
    <div class="db-steps">
      {#each [...NUDGE_STEPS_MS].reverse() as step (step)}
        <Button size="sm" variant="secondary" class="db-step" {disabled} title={`Avancer ${noun} de ${step >= 1000 ? stepLabel(step) : `${step} ms`}`} onclick={() => set(delayMs - step)}>−{stepLabel(step)}</Button>
      {/each}
      <Field
        mono
        size="sm"
        class="db-field"
        {disabled}
        aria-label={sub ? "Décalage du sous-titre en millisecondes" : "Décalage de la piste audio en millisecondes"}
        title={sub ? explainSubtitleDelay(delayMs) : explainDelay(delayMs)}
        value={text ?? String(delayMs)}
        oninput={(e) => (text = e.currentTarget.value)}
        onblur={commit}
        onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } else if (e.key === "Escape" && text !== null) { e.preventDefault(); text = null; } }}
      />
      {#each NUDGE_STEPS_MS as step (step)}
        <Button size="sm" variant="secondary" class="db-step" {disabled} title={`Retarder ${noun} de ${step >= 1000 ? stepLabel(step) : `${step} ms`}`} onclick={() => set(delayMs + step)}>+{stepLabel(step)}</Button>
      {/each}
    </div>
    <span class="db-file">Valeur du fichier : {describeDelay(initialMs)}</span>
    <span class="db-gap"></span>
    <span class="db-value" class:db-value--zero={delayMs === 0} aria-live="polite">{describeDelay(delayMs)}</span>
    <Button size="sm" variant="ghost" aria-label="Aucun décalage" title="Aucun décalage" disabled={disabled || delayMs === 0} onclick={() => set(0)}><RotateCcw class="ico" aria-hidden="true" /></Button>
    <Button size="sm" variant="ghost" aria-label="Valeur du fichier" title={`Revenir à la valeur du fichier (${describeDelay(initialMs)})`} disabled={disabled || delayMs === initialMs} onclick={() => set(initialMs)}><Undo2 class="ico" aria-hidden="true" /></Button>
  </div>
  {#if children}<div class="db-row db-methods">{@render children()}</div>{/if}
  {#if message || outer}<Note tone="warn">{message ?? outer}</Note>{/if}
</div>

<style>
  /* Maquette L3-06 : barre de décalage en carte sous la scène. */
  .db {
    flex: none; display: flex; flex-direction: column; gap: var(--sp-3); margin: var(--sp-4) var(--sp-5); padding: var(--sp-4) var(--sp-5);
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .db-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-3); min-width: 0; }
  .db-lbl { flex: none; width: 5.5rem; font-size: var(--fs-xs); color: var(--color-subtext); }
  .db-steps { display: flex; align-items: center; gap: var(--sp-3); }
  .db-file { margin-left: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  .db-steps :global(.btn.db-step) { min-width: 0; padding: 0 var(--sp-3); font-variant-numeric: tabular-nums; }
  .db-steps :global(input.db-field) { width: 6.5rem; text-align: center; }
  .db-value { font-size: var(--fs-sm); font-weight: 600; color: var(--color-accent); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .db-value--zero { color: var(--color-subtext); }
  .db-gap { flex: 1 1 0; }
  /* Même largeur que la rangée de pas + saisie : la liste ne s'étire pas sur toute la barre. */
  .db-row :global(.db-audio) { width: min(22rem, 100%); }
  .db-methods { padding-left: calc(5.5rem + var(--sp-3)); }
  .db-methods:empty { display: none; }
</style>
