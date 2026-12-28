<!--
  LiveChart — petite courbe en direct du panneau « Activité » (Lot en cours) : 2 dernières minutes, le présent à droite.
  Occupe toute la largeur donnée ; la valeur du moment est écrite à côté, la courbe est donc décorative.
  `max` = haut de l'échelle (100 pour une charge) ; absent = adapté au plus haut relevé (vitesse).
-->
<script lang="ts">
  import { autoMax, chartSegments, type Series } from "#lib/encoding/liveSeries";

  let { series, max }: { series: Series; max?: number } = $props();
  const W = 100;
  const H = 32;
  const segments = $derived(chartSegments(series, max ?? autoMax(series), W, H));
</script>

<svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" aria-hidden="true">
  <line class="base" x1="0" x2={W} y1={H} y2={H} />
  {#each segments as s, i (i)}
    <polygon class="area" points={s.area} />
    <polyline class="line" points={s.line} />
  {/each}
</svg>

<style>
  svg { display: block; width: 100%; height: var(--ctl-h-md); }
  .base { stroke: var(--color-border2); stroke-width: 1; vector-effect: non-scaling-stroke; }
  .area { fill: var(--color-accent); opacity: 0.12; }
  .line { fill: none; stroke: var(--color-accent); stroke-width: 1.5; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
</style>
