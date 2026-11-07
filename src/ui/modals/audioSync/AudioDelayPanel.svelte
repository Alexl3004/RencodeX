<!--
  AudioDelayPanel — réglage du décalage d'une piste audio : pas fins, saisie libre (ms ou « 1,5 s »), remise à zéro,
  et lecture de ce que le décalage signifie. Composant de présentation : le parent possède la valeur (`delayMs`).
-->
<script lang="ts">
  import { Button, Field, Note } from "#components/base";
  import { MAX_AUDIO_DELAY_MS, NUDGE_STEPS_MS, clampDelayMs, describeDelay, explainDelay, parseDelayInput } from "#lib/audio/audioSyncModel";

  let { delayMs, initialMs, onchange }: { delayMs: number; initialMs: number; onchange: (ms: number) => void } = $props();

  let text = $state<string | null>(null); // null : le champ affiche la valeur courante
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
    if (ms === null) { message = "Saisissez un nombre de millisecondes (ex. 250) ou de secondes (ex. -1,5 s)."; return; }
    set(ms);
  }
</script>

<section class="panel" aria-label="Décalage de la piste audio">
  <div class="head">
    <span class="lbl">Décalage de la piste (ms)</span>
    <span class="now" class:zero={delayMs === 0} aria-live="polite">{describeDelay(delayMs)}</span>
  </div>

  <div class="nudge">
    {#each [...NUDGE_STEPS_MS].reverse() as step (step)}
      <Button size="sm" variant="secondary" title={`Avancer l'audio de ${stepLabel(step)}`} onclick={() => set(delayMs - step)}>−{stepLabel(step)}</Button>
    {/each}
    <Field
      mono
      size="sm"
      class="w-24"
      aria-label="Décalage de la piste audio en millisecondes"
      value={text ?? String(delayMs)}
      oninput={(e) => (text = e.currentTarget.value)}
      onblur={commit}
      onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }}
    />
    {#each NUDGE_STEPS_MS as step (step)}
      <Button size="sm" variant="secondary" title={`Retarder l'audio de ${stepLabel(step)}`} onclick={() => set(delayMs + step)}>+{stepLabel(step)}</Button>
    {/each}
  </div>

  <p class="explain">{explainDelay(delayMs)}</p>

  <div class="actions">
    <Button size="sm" variant="ghost" disabled={delayMs === 0} onclick={() => set(0)}>Aucun décalage</Button>
    <Button size="sm" variant="ghost" disabled={delayMs === initialMs} onclick={() => set(initialMs)}>Revenir à la valeur du fichier ({describeDelay(initialMs)})</Button>
  </div>

  {#if message}<Note tone="warn">{message}</Note>{/if}
</section>

<style>
  .panel { display: flex; flex-direction: column; gap: var(--sp-3, 12px); }
  .head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: var(--sp-2, 8px); }
  .lbl { font-size: var(--fs-xs); color: var(--color-subtext); }
  .now { font-size: var(--fs-sm); font-variant-numeric: tabular-nums; color: var(--color-accent); }
  .now.zero { color: var(--color-subtext2); }
  .nudge { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1, 4px); }
  .explain { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .actions { display: flex; flex-wrap: wrap; gap: var(--sp-2, 8px); }
</style>
