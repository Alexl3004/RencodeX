<!--
  TrackHead — à gauche d'une rangée de la frise (Audio, Texte) : la piste écoutée ou affichée, « Caler » (outils plus
  rares, dans la zone de réglage) et son décalage, réglable sans rien ouvrir : pas fins de part et d'autre d'une saisie
  libre (« 250 », « -1,5 s »).
-->
<script lang="ts">
  import { Button, Field, Select } from "#components/base";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { MAX_AUDIO_DELAY_MS, NUDGE_STEPS_MS, clampDelayMs, parseDelayInput } from "#lib/audio/audioSyncModel";

  let { label, what, options, value, onpick, none, delay, open, ontune }: {
    label: string;
    /** « l'audio », « les sous-titres ». */
    what: string;
    options: readonly { value: string; label: string }[];
    value: string;
    onpick: (key: string) => void;
    /** Texte du choix quand le fichier n'a pas de piste. */
    none: string;
    delay?: { ms: number; set: (ms: number) => void; disabled?: boolean };
    /** Ses outils sont affichés dans la zone de réglage. */
    open: boolean;
    ontune: () => void;
  } = $props();

  const off = $derived(!delay || !!delay.disabled);
  const ms = $derived(delay?.ms ?? 0);
  const show = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)} ms`;
  let text = $state<string | null>(null);

  function set(v: number) {
    const c = clampDelayMs(v);
    if (c !== v) notice.show(`Décalage limité à ±${MAX_AUDIO_DELAY_MS / 1000} s.`);
    delay?.set(c);
  }
  function commit() {
    const raw = text;
    text = null;
    if (raw === null || raw === show(ms)) return;
    const v = parseDelayInput(raw.replace("−", "-"));
    if (v === null) notice.show("Décalage illisible. Exemples : 250 (millisecondes) ou -1,5 s.");
    else set(v);
  }
  const steps = [...NUDGE_STEPS_MS].reverse();
  const short = (v: number) => (v >= 1000 ? `${v / 1000} s` : String(v));
</script>

<div class="th-line">
  <span class="th-name">{label}</span>
  <Select size="sm" class="th-pick" aria-label="{label} : piste" disabled={options.length === 0} placeholder={none} {value} {options} onchange={onpick} />
  <Button size="sm" variant="secondary" aria-pressed={open} disabled={!delay} title="Autres façons de caler {what}" onclick={ontune}>Caler</Button>
</div>
<div class="th-steps" role="group" aria-label="Décalage : {what}">
  {#each steps as v (v)}<Button size="sm" variant="secondary" disabled={off} title="Avancer {what} de {v} ms" onclick={() => set(ms - v)}>−{short(v)}</Button>{/each}
  <Field size="sm" mono class="th-ms" disabled={off} aria-label="Décalage de {what}" title="Positif : plus tard ; négatif : plus tôt" value={text ?? show(ms)}
    onfocus={(e) => e.currentTarget.select()} oninput={(e) => (text = e.currentTarget.value)} onblur={commit}
    onkeydown={(e) => {
      if (e.key === "Enter") { e.preventDefault(); commit(); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); text = null; e.currentTarget.blur(); }
    }} />
  {#each NUDGE_STEPS_MS as v (v)}<Button size="sm" variant="secondary" disabled={off} title="Retarder {what} de {v} ms" onclick={() => set(ms + v)}>+{short(v)}</Button>{/each}
</div>

<style>
  .th-line { display: flex; align-items: center; gap: var(--sp-3); min-width: 0; }
  .th-name { flex: none; width: 2.6rem; font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .th-line :global(.th-pick) { flex: 1 1 0; min-width: 0; font-size: var(--fs-xs); }
  .th-steps { display: flex; gap: 1px; min-width: 0; }
  .th-steps :global(.btn) { flex: 1 1 0; min-width: 0; padding: 0; justify-content: center; border-radius: 0; font-variant-numeric: tabular-nums; }
  .th-steps :global(.btn:first-child) { border-radius: var(--r-ctl) 0 0 var(--r-ctl); }
  .th-steps :global(.btn:last-child) { border-radius: 0 var(--r-ctl) var(--r-ctl) 0; }
  .th-steps :global(input.th-ms) { flex: 0 0 5rem; width: 5rem; min-width: 0; padding: 0 var(--sp-1); text-align: center; font-size: var(--fs-xs); font-weight: 600; border-radius: 0; }
</style>
