<!-- CumulativeChart.svelte — Go économisés cumulés sur 90 jours + projection au rythme des 30 derniers jours (fourchette 70–130 %). -->
<script lang="ts">
  import type { Cumulative } from "#lib/stores/app/dashboardModel";
  import { frNum } from "#lib/utils";

  /** `marker` : jour choisi dans le calendrier (repère vertical + point sur la courbe), `gb` = cumul à ce jour. */
  let { model, height = 168, marker = null }: { model: Cumulative; height?: number; marker?: { day: number; gb: number } | null } = $props();

  let w = $state(0);
  const L = 40, R = 16, T = 10, B = 26;
  const first = $derived(model.points[0]?.day ?? -89);
  const x = $derived((day: number) => L + ((day - first) / (model.horizonDays - first)) * Math.max(1, w - L - R));
  const top = $derived.by(() => {
    const raw = Math.max(1, model.projectedHighGb * 1.05);
    const mag = 10 ** Math.floor(Math.log10(raw));
    return Math.ceil(raw / mag) * mag;
  });
  const y = $derived((gb: number) => height - B - (gb / top) * (height - B - T));
  const ticks = $derived([0, 1, 2, 3, 4].map((i) => (top / 4) * i));
  const line = $derived(model.points.map((p, i) => `${i ? "L" : "M"}${x(p.day).toFixed(1)},${y(p.gb).toFixed(1)}`).join(" "));
  const area = $derived(`${line} L${x(0).toFixed(1)},${y(0)} L${x(first).toFixed(1)},${y(0)}Z`);
  const band = $derived(`M${x(0).toFixed(1)},${y(model.totalGb).toFixed(1)} L${x(model.horizonDays).toFixed(1)},${y(model.projectedHighGb).toFixed(1)} L${x(model.horizonDays).toFixed(1)},${y(model.projectedLowGb).toFixed(1)}Z`);
  const num = (gb: number) => `${frNum(gb, gb >= 100 ? 0 : 1)} Go`;
</script>

<div class="cc" bind:clientWidth={w}>
  {#if w > 0}
    <svg width={w} {height} viewBox="0 0 {w} {height}" role="img" aria-label="{num(model.totalGb)} économisés, projection {num(model.projectedGb)} dans {model.horizonDays} jours">
      {#each ticks as t (t)}
        <line class="grid" x1={L} x2={w - R} y1={y(t)} y2={y(t)} />
        <text class="lbl" x={L - 6} y={y(t) + 4} text-anchor="end">{Math.round(t)}</text>
      {/each}
      <path class="area" d={area} />
      <path class="line" d={line} />
      <path class="band" d={band} />
      <line class="proj" x1={x(0)} y1={y(model.totalGb)} x2={x(model.horizonDays)} y2={y(model.projectedGb)} />
      <line class="today" x1={x(0)} x2={x(0)} y1={T} y2={height - B} />
      {#if marker}
        <line class="mark" x1={x(marker.day)} x2={x(marker.day)} y1={T} y2={height - B} />
        <circle class="mark-dot" cx={x(marker.day)} cy={y(marker.gb)} r="4.5" />
      {/if}
      <circle class="dot" cx={x(0)} cy={y(model.totalGb)} r="4" />
      <text class="val" x={x(0) - 8} y={T + 12} text-anchor="end">{num(model.totalGb)}</text>
      <text class="val val--proj" x={x(model.horizonDays)} y={Math.max(T + 12, y(model.projectedHighGb) - 5)} text-anchor="end">≈ {num(model.projectedGb)}</text>
      <text class="lbl" x={x(first)} y={height - 8}>il y a {-first + 1} j</text>
      <text class="lbl" x={x(0)} y={height - 8} text-anchor="middle">aujourd'hui</text>
      <text class="lbl" x={x(model.horizonDays)} y={height - 8} text-anchor="end">+{model.horizonDays} j</text>
    </svg>
  {/if}
</div>

<style>
  .cc { width: 100%; min-width: 0; }
  .grid { stroke: var(--color-border); }
  .lbl { fill: var(--color-subtext2); font-size: var(--fs-2xs); }
  .area { fill: var(--color-accent-fill); fill-opacity: 0.2; }
  .line { fill: none; stroke: var(--color-accent); stroke-width: 2; stroke-linejoin: round; }
  .band { fill: var(--color-accent2); fill-opacity: 0.15; }
  .proj { stroke: var(--color-accent2); stroke-width: 2; stroke-dasharray: 5 4; }
  .today { stroke: var(--color-border2); stroke-dasharray: 2 3; }
  .dot { fill: var(--color-accent); }
  .mark { stroke: var(--color-text); stroke-width: 1; stroke-opacity: 0.55; }
  .mark-dot { fill: var(--color-layer-2); stroke: var(--color-text); stroke-width: 2; }
  .val { fill: var(--color-text); font-size: var(--fs-xs); }
  .val--proj { fill: var(--color-accent2); }
</style>
