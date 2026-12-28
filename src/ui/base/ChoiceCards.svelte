<!--
  ChoiceCards — question et ses réponses en cartes côte à côte (Nommage › Nom de sortie, Encodage › Vérification,
  assistant de premier lancement). Chaque carte : libellé, explication, puis un extrait facultatif (`extra`) sous un
  filet. Groupe de radios : flèches pour changer, un seul arrêt de tabulation. Dans un <WindowBody> (conteneur `win`),
  les cartes passent l'une sous l'autre quand la place manque.
-->
<script lang="ts" module>
  export interface ChoiceCard { id: string; label: string; description: string; checked: boolean;
    /** Mention discrète après le libellé (« Recommandé »). */
    note?: string;
    /** Occupe toute la largeur, au-dessus des autres. */
    wide?: boolean;
  }
</script>

<script lang="ts" generics="T extends ChoiceCard">
  import type { Snippet } from "svelte";
  import Button from "./Button.svelte";

  interface Props {
    /** Question affichée ; sans elle, `label` nomme le groupe (question déjà posée au-dessus). */
    title?: string;
    label?: string;
    /** Précision à droite de la question. */
    hint?: string;
    cards: readonly T[];
    onpick: (id: T["id"]) => void;
    extra?: Snippet<[T]>;
    /** Colonnes ; par défaut trois, ou quatre à partir de quatre cartes. Une colonne : cartes plus serrées. */
    columns?: 1 | 2 | 3 | 4;
  }
  let { title, label, hint, cards, onpick, extra, columns }: Props = $props();

  const uid = $props.id();
  const cols = $derived(columns ?? (cards.length > 3 ? 4 : 3));
  /** Aucune réponse cochée dans ce groupe : la première carte reste atteignable au clavier. */
  const entry = $derived(Math.max(0, cards.findIndex((c) => c.checked)));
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
  {#if title}<h2 class="cc-title" id="{uid}-t">{title}{#if hint}<span class="cc-sub">{hint}</span>{/if}</h2>{/if}
  <div class="cc-cards cc-cards--{cols}" role="radiogroup" aria-labelledby={title ? `${uid}-t` : undefined} aria-label={title ? undefined : label} bind:this={root}>
    {#each cards as c, i (c.id)}
      <Button
        variant="bare"
        role="radio"
        aria-checked={c.checked}
        tabindex={i === entry ? 0 : -1}
        class={["cc-card", c.checked && "cc-card--on", c.wide && "cc-card--wide"].filter(Boolean).join(" ")}
        onclick={() => { if (!c.checked) onpick(c.id); }}
        onkeydown={(e: KeyboardEvent) => onKey(e, i)}
      >
        <span class="cc-dot" aria-hidden="true"></span>
        <span class="cc-name">{c.label}{#if c.note}<span class="cc-note">{c.note}</span>{/if}</span>
        <span class="cc-desc">{c.description}</span>
        {#if extra && !c.wide}<span class="cc-ex">{@render extra(c)}</span>{/if}
      </Button>
    {/each}
  </div>
</section>

<style>
  .cc { min-width: 0; }
  .cc-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--sp-4); margin: 0 0 var(--sp-4); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .cc-sub { font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  .cc-cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-5); }
  .cc-cards--4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .cc-cards--2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .cc-cards--1 { grid-template-columns: minmax(0, 1fr); gap: var(--sp-3); }
  .cc-cards--1 :global(.btn-bare.cc-card), .cc-cards :global(.btn-bare.cc-card--wide) { padding-block: var(--sp-4); }
  .cc-cards :global(.cc-card--wide) { grid-column: 1 / -1; }
  .cc-note { margin-left: var(--sp-3); font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  .cc-cards :global(.btn-bare.cc-card) {
    display: grid; grid-template-columns: 16px minmax(0, 1fr); align-content: start; gap: var(--sp-1) var(--sp-4);
    padding: var(--sp-5) var(--sp-6); text-align: left; white-space: normal;
    border: 1px solid var(--color-border); border-radius: var(--r-card); background: var(--color-layer-1);
  }
  .cc-cards :global(.btn-bare.cc-card:hover:not(.cc-card--on)) { background: linear-gradient(var(--hover-veil), var(--hover-veil)), var(--color-layer-1); }
  .cc-cards :global(.btn-bare.cc-card--on) { border-color: var(--color-accent); background: linear-gradient(var(--row-selected), var(--row-selected)), var(--color-layer-1); box-shadow: var(--sh-row-ring); }
  .cc-cards :global(.btn-bare.cc-card:focus-visible) { outline: none; box-shadow: var(--sh-focus-ring); }
  .cc-dot { width: 16px; height: 16px; margin-top: var(--sp-1); box-sizing: border-box; border: 1px solid var(--color-control-stroke); border-radius: var(--radius-full); }
  :global(.cc-card--on) .cc-dot { border: 5px solid var(--color-accent-fill); }
  .cc-name { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .cc-desc, .cc-ex { grid-column: 2; min-width: 0; }
  .cc-desc { font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .cc-ex { margin-top: var(--sp-3); padding-top: var(--sp-4); border-top: 1px solid var(--color-border); font-size: var(--fs-body); line-height: 1.45; overflow-wrap: anywhere; color: var(--color-text); }
  /* Fenêtre étroite : les choix passent l'un sous l'autre, plus serrés. */
  @container win (max-width: 860px) {
    .cc-cards { grid-template-columns: minmax(0, 1fr); gap: var(--sp-3); }
    .cc-cards :global(.btn-bare.cc-card) { padding: var(--sp-4) var(--sp-6); }
    .cc-ex { margin-top: 0; padding-top: 0; border-top: 0; }
  }
</style>
