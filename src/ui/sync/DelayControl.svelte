<!--
  DelayControl — réglage du décalage d'une piste (panneau du calage, direction Studio) : grande valeur, phrase qui dit
  ce qu'elle signifie, pas fins (10 ms, 100 ms, 1 s) de part et d'autre d'une saisie libre (ms ou « 1,5 s »),
  « Aucun décalage » et « Valeur du fichier ». Présentation seulement : le parent possède la valeur.
  Mêmes règles que l'ancien panneau (#lib/audio/audioSyncModel, #lib/subtitles/trackDelayModel).
-->
<script lang="ts">
  import { Button, Field, Note } from "#components/base";
  import { MAX_AUDIO_DELAY_MS, NUDGE_STEPS_MS, clampDelayMs, describeDelay, explainDelay, parseDelayInput } from "#lib/audio/audioSyncModel";
  import { explainSubtitleDelay } from "#lib/subtitles/trackDelayModel";

  let { delayMs, initialMs, onchange, kind = "audio", disabled = false }: {
    delayMs: number;
    /** Valeur enregistrée dans le fichier (point de retour). */
    initialMs: number;
    onchange: (ms: number) => void;
    kind?: "audio" | "subtitle";
    disabled?: boolean;
  } = $props();

  const sub = $derived(kind === "subtitle");
  const noun = $derived(sub ? "les sous-titres" : "l'audio");
  let text = $state<string | null>(null);
  let message = $state<string | null>(null);
  const stepLabel = (ms: number) => (ms >= 1000 ? `${ms / 1000} s` : `${ms}`);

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

<div class="dc">
  <div class="dc-value" class:dc-value--zero={delayMs === 0} aria-live="polite">{describeDelay(delayMs)}</div>
  <p class="dc-explain">{sub ? explainSubtitleDelay(delayMs) : explainDelay(delayMs)}</p>

  <div class="dc-grid" role="group" aria-label="Ajuster le décalage">
    {#each [...NUDGE_STEPS_MS].reverse() as step (step)}
      <Button size="sm" variant="secondary" class="dc-step" {disabled} title={`Avancer ${noun} de ${step >= 1000 ? stepLabel(step) : `${step} ms`}`} onclick={() => set(delayMs - step)}>−{stepLabel(step)}</Button>
    {/each}
    {#each NUDGE_STEPS_MS as step (step)}
      <Button size="sm" variant="secondary" class="dc-step" {disabled} title={`Retarder ${noun} de ${step >= 1000 ? stepLabel(step) : `${step} ms`}`} onclick={() => set(delayMs + step)}>+{stepLabel(step)}</Button>
    {/each}
  </div>

  <label class="dc-field">
    <span class="dc-lbl">Valeur (ms)</span>
    <Field
      mono
      size="sm"
      {disabled}
      aria-label={sub ? "Décalage du sous-titre en millisecondes" : "Décalage de la piste audio en millisecondes"}
      value={text ?? String(delayMs)}
      oninput={(e) => (text = e.currentTarget.value)}
      onblur={commit}
      onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }}
    />
  </label>

  <div class="dc-actions">
    <Button size="sm" variant="ghost" disabled={disabled || delayMs === 0} onclick={() => set(0)}>Aucun décalage</Button>
    <Button size="sm" variant="ghost" disabled={disabled || delayMs === initialMs} title={`Revenir à ${describeDelay(initialMs)}`} onclick={() => set(initialMs)}>Valeur du fichier</Button>
  </div>
  {#if message}<Note tone="warn">{message}</Note>{/if}
</div>

<style>
  .dc { display: flex; flex-direction: column; gap: var(--sp-4); }
  .dc-value { font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.1; color: var(--color-accent); font-variant-numeric: tabular-nums; }
  .dc-value--zero { color: var(--color-subtext); }
  .dc-explain { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  /* 3 pas pour avancer (ligne du haut), 3 pour retarder (ligne du bas), largeurs égales. */
  .dc-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-2); }
  .dc-grid :global(.btn.dc-step) { width: 100%; font-variant-numeric: tabular-nums; }
  .dc-field { display: flex; align-items: center; gap: var(--sp-4); }
  .dc-field :global(input.ctl-input) { flex: 1 1 0; min-width: 0; }
  .dc-lbl { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); }
  .dc-actions { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
</style>
