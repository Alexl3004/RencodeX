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
  {#if extra}<div class="opt-extra">{@render extra()}</div>{/if}
</div>

<style>
  /* Ligne de réglage : libellé + aide à gauche, choix à droite ; contenu libre en dessous. */
  .opt {
    display: grid;
    grid-template-columns: minmax(170px, 1fr) minmax(0, auto);
    grid-template-areas: "label seg" "note seg" "extra extra";
    column-gap: 24px; row-gap: 3px; align-items: start;
  }
  .opt-label { grid-area: label; font-family: var(--font-ui), sans-serif; font-size: var(--fs-sm); font-weight: 500; line-height: 1.35; color: var(--color-text); }
  .opt-hint, .opt-note { grid-area: note; margin: 0; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .opt-note {
    justify-self: start; padding: 2px 8px; border-radius: var(--radius-full);
    color: var(--color-warning);
    background: color-mix(in srgb, var(--color-warning) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-warning) 28%, transparent);
  }
  .opt-extra { grid-area: extra; display: flex; flex-direction: column; margin-top: 4px; }
  .opt--limited .seg { opacity: 0.55; }

  /* Choix segmenté : un seul bloc, l'option active est « en relief ». */
  .seg {
    grid-area: seg; justify-self: end; display: inline-flex; flex-wrap: wrap; justify-content: flex-end; gap: 2px; padding: 3px;
    background: var(--color-field, var(--color-surface)); border: 1px solid var(--color-border); border-radius: var(--radius-md);
  }
  .seg-btn {
    padding: 5px 12px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); font-weight: 500; white-space: nowrap;
    color: var(--color-subtext); background: transparent; border: 1px solid transparent; border-radius: var(--radius-sm); cursor: pointer;
    transition: color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1));
  }
  .seg-btn:hover { color: var(--color-text); background: color-mix(in srgb, var(--color-accent) 8%, transparent); }
  .seg-btn--on, .seg-btn--on:hover {
    color: var(--color-text);
    background: color-mix(in srgb, var(--color-accent) 16%, var(--color-surface));
    border-color: color-mix(in srgb, var(--color-accent) 45%, transparent);
  }
  .seg-hint { margin-left: 4px; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); opacity: 0.6; }

  @media (max-width: 720px) {
    .opt { grid-template-columns: minmax(0, 1fr); grid-template-areas: "label" "note" "seg" "extra"; row-gap: 6px; }
    .seg { justify-self: start; justify-content: flex-start; margin-top: 4px; }
  }
</style>
