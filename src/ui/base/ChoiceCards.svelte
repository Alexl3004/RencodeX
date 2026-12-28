<!--
  ChoiceCards — question en tête de page et ses réponses en cartes côte à côte (Nommage › Nom de sortie, Encodage ›
  Vérification). Chaque carte : libellé, explication, puis un extrait (`extra`) sous un filet. Groupe de radios :
  flèches pour changer, un seul arrêt de tabulation. À poser dans un <WindowBody> (conteneur `win`).
-->
<script lang="ts" module>
  export interface ChoiceCard { id: string; label: string; description: string; checked: boolean }
</script>

<script lang="ts" generics="T extends ChoiceCard">
  import type { Snippet } from "svelte";
  import Button from "./Button.svelte";

  interface Props {
    title: string;
    /** Précision à droite de la question. */
    hint?: string;
    cards: readonly T[];
    onpick: (id: T["id"]) => void;
    extra: Snippet<[T]>;
  }
  let { title, hint, cards, onpick, extra }: Props = $props();

  const uid = $props.id();
  let root = $state<HTMLElement | null>(null);

  function onKey(e: KeyboardEvent, i: number) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const to = (i + step + cards.length) % cards.length;
    onpick(cards[to].id);
    root?.querySelectorAll<HTMLElement>('[role="radio"]')[to]?.focus();
  }
</script>

<section class="cc">
  <h2 class="cc-title" id="{uid}-t">{title}{#if hint}<span class="cc-sub">{hint}</span>{/if}</h2>
  <div class={["cc-cards", cards.length > 3 && "cc-cards--four"]} role="radiogroup" aria-labelledby="{uid}-t" bind:this={root}>
    {#each cards as c, i (c.id)}
      <Button
        variant="bare"
        role="radio"
        aria-checked={c.checked}
        tabindex={c.checked ? 0 : -1}
        class="cc-card {c.checked ? 'cc-card--on' : ''}"
        onclick={() => { if (!c.checked) onpick(c.id); }}
        onkeydown={(e: KeyboardEvent) => onKey(e, i)}
      >
        <span class="cc-dot" aria-hidden="true"></span>
        <span class="cc-name">{c.label}</span>
        <span class="cc-desc">{c.description}</span>
        <span class="cc-ex">{@render extra(c)}</span>
      </Button>
    {/each}
  </div>
</section>

<style>
  .cc { min-width: 0; }
  .cc-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--sp-4); margin: 0 0 var(--sp-4); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .cc-sub { font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  .cc-cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-5); }
  .cc-cards--four { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .cc-cards :global(.btn-bare.cc-card) {
    display: grid; grid-template-columns: 16px minmax(0, 1fr); align-content: start; gap: var(--sp-1) var(--sp-4);
    padding: var(--sp-5) var(--sp-6); text-align: left; white-space: normal;
    border: 1px solid var(--color-border); border-radius: var(--r-card); background: var(--color-layer-1);
  }
  .cc-cards :global(.btn-bare.cc-card:hover:not(.cc-card--on)) { background: linear-gradient(var(--hover-veil), var(--hover-veil)), var(--color-layer-1); }
  .cc-cards :global(.btn-bare.cc-card--on) { border-color: var(--color-accent); background: var(--row-selected); box-shadow: var(--sh-row-ring); }
  .cc-cards :global(.btn-bare.cc-card:focus-visible) { outline: none; box-shadow: var(--sh-focus-ring); }
  .cc-dot { width: 16px; height: 16px; margin-top: var(--sp-1); box-sizing: border-box; border: 1px solid var(--color-control-stroke); border-radius: var(--radius-full); }
  :global(.cc-card--on) .cc-dot { border: 5px solid var(--color-accent-fill); }
  .cc-name { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .cc-desc, .cc-ex { grid-column: 2; min-width: 0; }
  .cc-desc { font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .cc-ex { margin-top: var(--sp-3); padding-top: var(--sp-4); border-top: 1px solid var(--color-border); font-size: var(--fs-body); line-height: 1.45; overflow-wrap: anywhere; color: var(--color-text); }
  /* Fenêtre étroite : les choix passent l'un sous l'autre, plus serrés. */
  @container win (max-width: 860px) {
    .cc-cards, .cc-cards--four { grid-template-columns: minmax(0, 1fr); gap: var(--sp-3); }
    .cc-cards :global(.btn-bare.cc-card) { padding: var(--sp-4) var(--sp-6); }
    .cc-ex { margin-top: 0; padding-top: 0; border-top: 0; }
  }
</style>
