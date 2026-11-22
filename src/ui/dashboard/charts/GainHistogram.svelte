<!-- GainHistogram.svelte — nombre de fichiers par tranche de gain (10 points), avec médiane et 90e percentile. -->
<script lang="ts">
  import type { GainHistogram } from "#lib/stores/app/dashboardModel";
  import { frNum } from "#lib/utils";
  import { takeChartIntro } from "#lib/actions/chartIntro";

  let { model, height = 238 }: { model: GainHistogram; height?: number } = $props();

  /** Barres qui montent depuis la base, une fois par ouverture des Statistiques. */
  const intro = takeChartIntro("gain-histogram");
  let w = $state(0);
  const L = 26, R = 6, T = 24, B = 34;
  const max = $derived(Math.max(1, ...model.bins.map((b) => b.count)));
  const bw = $derived(Math.max(1, w - L - R) / model.bins.length);
  const base = $derived(height - B);
  const bh = $derived((c: number) => (c / max) * (base - T));
  const gx = $derived((g: number) => L + (g / 90) * Math.max(1, w - L - R));
  const ticks = $derived(Array.from(new Set([0, Math.round(max / 2), max])));
</script>

<div class="gh" bind:clientWidth={w}>
  {#if w > 0 && model.count > 0}
    <svg width={w} {height} viewBox="0 0 {w} {height}" role="img" aria-label="Distribution des gains : médiane {model.median === null ? 'inconnue' : frNum(model.median, 1) + ' %'}">
      {#each ticks as t (t)}
        <line class="grid" x1={L} x2={w - R} y1={base - bh(t)} y2={base - bh(t)} />
        <text class="lbl" x={L - 4} y={base - bh(t) + 4} text-anchor="end">{t}</text>
      {/each}
      {#each model.bins as b, i (b.from)}
        <rect class={["bar", intro && "chart-grow-y"]} x={L + i * bw + 2} y={base - bh(b.count)} width={Math.max(1, bw - 4)} height={bh(b.count)} rx="2"><title>{b.from}–{b.from + 10} % : {b.count} fichier{b.count > 1 ? "s" : ""}</title></rect>
        <text class="lbl" x={L + i * bw + bw / 2} y={base + 14} text-anchor="middle">{b.from}</text>
      {/each}
      {#if model.median !== null}
        <line class="med" x1={gx(model.median)} x2={gx(model.median)} y1="8" y2={base} />
        <text class="med-lbl" x={gx(model.median) + 5} y="16">médiane {frNum(model.median, 1)} %</text>
      {/if}
      {#if model.p90 !== null}
        <line class="p90" x1={gx(model.p90)} x2={gx(model.p90)} y1="26" y2={base} />
        <text class="p90-lbl" x={gx(model.p90) + 5} y="38">P90 {frNum(model.p90, 0)} %</text>
      {/if}
      <text class="lbl" x={w - R} y={height - 4} text-anchor="end">gain (%) par tranche de 10</text>
    </svg>
  {:else if w > 0}
    <p class="empty">Aucun fichier encodé sur cette période.</p>
  {/if}
</div>

<style>
  .gh { width: 100%; min-width: 0; }
  .grid { stroke: var(--color-border); }
  .lbl { fill: var(--color-subtext2); font-size: var(--fs-2xs); }
  .bar { fill: var(--color-accent-fill); fill-opacity: 0.85; }
  .med { stroke: var(--color-text); stroke-width: 1.5; }
  .med-lbl { fill: var(--color-text); font-size: var(--fs-2xs); }
  .p90 { stroke: var(--color-accent2); stroke-dasharray: 4 3; }
  .p90-lbl { fill: var(--color-accent2); font-size: var(--fs-2xs); }
  /* Les libellés peuvent chevaucher une barre (accent de surface) : liseré couleur du fond pour rester lisibles. */
  .med-lbl, .p90-lbl { paint-order: stroke; stroke: var(--color-layer-0); stroke-width: 3px; stroke-linejoin: round; }
  .empty { margin: 0; padding: var(--sp-6); font-size: var(--fs-xs); color: var(--color-subtext2); }
</style>
