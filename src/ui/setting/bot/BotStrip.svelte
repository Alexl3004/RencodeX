<!--
  BotStrip.svelte — bande de cases de même taille sur toute la largeur, avec le contenu de la case choisie dessous.
  Sert aux quatre étapes de la page Bot Discord (numérotées : une coche remplace le numéro une fois l'étape réglée) et à
  ses trois outils (sans numéro, tout peut être refermé). Chaque case dit en une phrase ce qui est réglé.
-->
<script lang="ts" module>
  import type { StepId, StepState } from "./botSteps";
  export interface StripItem { id: StepId; title: string; info: StepState }
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import { Check, ChevronDown } from "@lucide/svelte";
  import { Button } from "#components/base";

  let { items, label, steps = false, value, onpick, children }: {
    items: StripItem[];
    label: string;
    /** Étapes à suivre dans l'ordre : cases numérotées, dont une toujours ouverte. */
    steps?: boolean;
    value: StepId | null;
    onpick: (id: StepId) => void;
    /** Contenu de la case choisie. */
    children: Snippet;
  } = $props();

  const uid = $props.id();
  const current = $derived(items.find((i) => i.id === value));
</script>

<section class="bs" aria-label={label}>
  <div class={["bs-strip", steps && "bs-strip--steps"]} style:--bs-n={items.length}>
    {#each items as it, n (it.id)}
      {@const on = it.id === value}
      <Button variant="ghost" class={on ? "bs-cell bs-cell--on" : "bs-cell"} onclick={() => onpick(it.id)}
        aria-current={steps && on ? "step" : undefined} aria-expanded={steps ? undefined : on} aria-controls={on ? `${uid}-body` : undefined}>
        {#if steps}
          <span class={["bs-num", it.info.done && "bs-num--done"]}>
            {#if it.info.done}<Check class="ico-sm" aria-label="Étape réglée" />{:else}{n + 1}{/if}
          </span>
        {/if}
        <span class="bs-text">
          <span class="bs-title">{it.title}</span>
          <span class={["bs-sum", it.info.tone && `bs-sum--${it.info.tone}`]} title={it.info.text}>{it.info.text}</span>
        </span>
        {#if !steps}<ChevronDown class={on ? "ico bs-chev bs-chev--open" : "ico bs-chev"} aria-hidden="true" />{/if}
      </Button>
    {/each}
  </div>
  {#if current}<div class="bs-body" id="{uid}-body" role="group" aria-label={current.title}>{@render children()}</div>{/if}
</section>

<style>
  /* Le contenu se replie selon la largeur de la bande, pas selon la fenêtre. */
  .bs { container: win / inline-size; background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card); overflow: hidden; }
  /* Filets entre les cases : l'espace de 1px laisse voir le fond de la grille. */
  .bs-strip { display: grid; grid-template-columns: repeat(var(--bs-n), minmax(0, 1fr)); gap: 1px; background: var(--color-border); }
  .bs-strip :global(.btn.bs-cell) {
    display: flex; align-items: flex-start; justify-content: flex-start; gap: var(--sp-5);
    width: 100%; height: 100%; min-height: 0; padding: var(--sp-5) var(--sp-6); border: 0; border-bottom: 2px solid transparent; border-radius: 0;
    background-color: var(--color-layer-1); font-weight: 400; text-align: left; white-space: normal;
  }
  .bs-strip :global(.btn.bs-cell:hover) { background-color: var(--color-layer-2); }
  .bs-strip :global(.btn.bs-cell--on), .bs-strip :global(.btn.bs-cell--on:hover) {
    background-color: var(--color-layer-2); border-bottom-color: var(--color-accent-fill);
  }
  .bs-strip :global(.btn.bs-cell:focus-visible) { outline-offset: -2px; }
  .bs-num {
    flex: none; display: grid; place-items: center; width: var(--sp-7); height: var(--sp-7);
    border: 1px solid var(--color-control-stroke); border-radius: var(--radius-full);
    font-size: var(--fs-xs); font-weight: 600; color: var(--color-text);
  }
  .bs-num--done { border-color: transparent; background: var(--pressed-veil); color: var(--color-success); }
  .bs-text { flex: 1 1 0; min-width: 0; }
  .bs-title { display: block; font-size: var(--fs-body-lg); font-weight: 600; line-height: 1.42; color: var(--color-text); }
  /* Deux lignes au plus : les cases restent courtes, le texte entier est dans l'infobulle. */
  .bs-sum {
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden;
    font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); overflow-wrap: anywhere;
  }
  /* Deux lignes réservées aux étapes : la case garde sa hauteur quand son résumé change. */
  .bs-strip--steps .bs-sum { min-height: calc(var(--fs-xs) * 1.42 * 2); }
  .bs-sum--warn { color: var(--color-warning); }
  .bs-sum--error { color: var(--color-danger); }
  .bs-strip :global(.bs-chev) { flex: none; color: var(--color-subtext); transition: transform calc(120ms * var(--motion-scale, 1)) var(--ease); }
  .bs-strip :global(.bs-chev--open) { transform: rotate(180deg); }
  .bs-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-6); padding: var(--sp-6); border-top: 1px solid var(--color-border); }
  /* Étroit : les étapes passent à deux par ligne, les outils l'un sous l'autre. */
  @container win (max-width: 860px) {
    .bs-strip--steps { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @container win (max-width: 680px) {
    .bs-strip:not(.bs-strip--steps) { grid-template-columns: minmax(0, 1fr); }
  }
</style>
