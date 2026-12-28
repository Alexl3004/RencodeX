<!--
  NameChoice — « Comment nommer vos fichiers ? » (Nommage › Nom de sortie) : trois modèles prêts, et une quatrième carte
  quand un modèle personnalisé existe. Chaque carte montre le nom qu'elle donnerait à l'exemple. Groupe de radios :
  flèches pour changer, un seul arrêt de tabulation.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { nameCards } from "#lib/stores/app/namingMenuModel";
  import { nameModels } from "#lib/stores/app/nameModels.svelte";
  import { nameExample } from "#lib/renaming/nameExample.svelte";

  let root = $state<HTMLElement | null>(null);
  const cards = $derived(nameCards(encoder.namingTemplates, nameModels.savedCustom));

  function onKey(e: KeyboardEvent, i: number) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const id = cards[(i + step + cards.length) % cards.length].id;
    nameModels.pick(id);
    requestAnimationFrame(() => root?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
  }
</script>

<section class="nc">
  <h2 class="nc-title" id="nc-title">Comment nommer vos fichiers ?<span class="nc-sub">S'applique aux films, aux séries et aux animés.</span></h2>
  <div class={["nc-cards", cards.length > 3 && "nc-cards--four"]} role="radiogroup" aria-labelledby="nc-title" bind:this={root}>
    {#each cards as c, i (c.id)}
      {@const name = nameExample.nameWith(c.templates)}
      <Button
        variant="bare"
        role="radio"
        aria-checked={c.checked}
        tabindex={c.checked ? 0 : -1}
        class="nc-card {c.checked ? 'nc-card--on' : ''}"
        onclick={() => { if (!c.checked) nameModels.pick(c.id); }}
        onkeydown={(e: KeyboardEvent) => onKey(e, i)}
      >
        <span class="nc-dot" aria-hidden="true"></span>
        <span class="nc-name">{c.label}</span>
        <span class="nc-desc">{c.description}</span>
        <span class="nc-ex">{name || "Nom vide"}<span class="nc-ext">{nameExample.ext}</span></span>
      </Button>
    {/each}
  </div>
</section>

<style>
  .nc { min-width: 0; }
  .nc-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--sp-4); margin: 0 0 var(--sp-4); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .nc-sub { font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  .nc-cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-5); }
  .nc-cards--four { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .nc-cards :global(.btn-bare.nc-card) {
    display: grid; grid-template-columns: 16px minmax(0, 1fr); align-content: start; gap: var(--sp-1) var(--sp-4);
    padding: var(--sp-5) var(--sp-6); text-align: left; white-space: normal;
    border: 1px solid var(--color-border); border-radius: var(--r-card); background: var(--color-layer-1);
  }
  .nc-cards :global(.btn-bare.nc-card:hover:not(.nc-card--on)) { background: linear-gradient(var(--hover-veil), var(--hover-veil)), var(--color-layer-1); }
  .nc-cards :global(.btn-bare.nc-card--on) { border-color: var(--color-accent); background: var(--row-selected); box-shadow: var(--sh-row-ring); }
  .nc-cards :global(.btn-bare.nc-card:focus-visible) { outline: none; box-shadow: var(--sh-focus-ring); }
  .nc-dot { width: 16px; height: 16px; margin-top: var(--sp-1); box-sizing: border-box; border: 1px solid var(--color-control-stroke); border-radius: var(--radius-full); }
  :global(.nc-card--on) .nc-dot { border: 5px solid var(--color-accent-fill); }
  .nc-name { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .nc-desc, .nc-ex { grid-column: 2; min-width: 0; }
  .nc-desc { font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .nc-ex { margin-top: var(--sp-3); padding-top: var(--sp-4); border-top: 1px solid var(--color-border); font-size: var(--fs-body); line-height: 1.45; overflow-wrap: anywhere; color: var(--color-text); }
  .nc-ext { color: var(--color-subtext); }
  /* Fenêtre étroite : les choix passent l'un sous l'autre, plus serrés. */
  @container win (max-width: 860px) {
    .nc-cards, .nc-cards--four { grid-template-columns: minmax(0, 1fr); gap: var(--sp-3); }
    .nc-cards :global(.btn-bare.nc-card) { padding: var(--sp-4) var(--sp-6); }
    .nc-ex { margin-top: 0; padding-top: 0; border-top: 0; }
  }
</style>
