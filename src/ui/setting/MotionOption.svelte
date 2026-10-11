<!-- MotionOption.svelte — une ligne de réglage de Paramètres › Animations :
     libellé, choix segmentés (ou simple interrupteur), aide et mention « limité par le niveau ».
     Générique : `value` et `onpick` portent le type de l'option (« fade », « slide »…). -->
<script lang="ts" generics="T extends string | boolean">
  import type { Snippet } from "svelte";

  type Opt = { id: T; label: string; hint?: string };

  let {
    label,
    options,
    value,
    onpick,
    hint,
    limited = false,
    limitedNote = "",
    extra,
  }: {
    label: string;
    options: readonly Opt[];
    value: T;
    onpick: (v: T) => void;
    /** Aide sous les choix. */
    hint?: string;
    /** Le niveau global (Réduit / Aucun) neutralise ce réglage : ligne atténuée + mention. */
    limited?: boolean;
    limitedNote?: string;
    /** Contenu libre sous les choix (aperçu, bouton « Tester »…). */
    extra?: Snippet;
  } = $props();
</script>

<div class="opt" class:opt--limited={limited}>
  <span class="opt-label">{label}</span>
  <div class="seg" role="group" aria-label={label}>
    {#each options as o (String(o.id))}
      <button type="button" class="seg-btn" class:seg-btn--on={value === o.id} aria-pressed={value === o.id}
        onclick={() => onpick(o.id)}>
        {o.label}{#if o.hint} <span class="seg-hint">{o.hint}</span>{/if}
      </button>
    {/each}
  </div>
  {#if limited && limitedNote}
    <p class="opt-note" role="status">{limitedNote}</p>
  {:else if hint}
    <p class="opt-hint">{hint}</p>
  {/if}
  {@render extra?.()}
</div>

<style>
  .opt { display: flex; flex-direction: column; }
  .opt-label { display: block; margin-bottom: 6px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext); }
  .opt-hint  { margin: 6px 0 0; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); opacity: 0.8; }
  .opt-note  { margin: 6px 0 0; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-warning); }
  .opt--limited .seg { opacity: 0.5; }

  .seg { display: flex; flex-wrap: wrap; gap: 6px; }
  .seg-btn {
    padding: 6px 10px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs);
    color: var(--color-subtext); background: var(--color-surface);
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer;
    transition: border-color calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .seg-btn:hover { border-color: var(--color-accent); color: var(--color-text); }
  .seg-btn--on { color: var(--color-text); border-color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 12%, var(--color-surface)); }
  .seg-hint { margin-left: 4px; opacity: 0.6; }
</style>
