<!-- BoxPlots.svelte — VMAF par groupe : moustaches min–max, boîte Q1–Q3, trait blanc = médiane, ligne rouge = seuil. -->
<script lang="ts">
  import { VMAF_THRESHOLD, type BoxRow } from "#lib/stores/app/dashboardModel";
  import { frNum } from "#lib/utils";

  let { rows, rowHeight = 36 }: { rows: readonly BoxRow[]; rowHeight?: number } = $props();

  let w = $state(0);
  const L = 52, R = 70;
  const height = $derived(rows.length * rowHeight + 28);
  const lo = $derived(Math.min(88, Math.floor(Math.min(...rows.map((r) => r.stats.min), 100)) - 1));
  const bx = $derived((v: number) => L + ((Math.max(lo, v) - lo) / (100 - lo)) * Math.max(1, w - L - R));
  const ticks = $derived([lo, Math.round((lo + 100) / 2), 100]);
</script>

<div class="bp" bind:clientWidth={w}>
  {#if w > 0 && rows.length > 0}
    <svg width={w} {height} viewBox="0 0 {w} {height}" role="img" aria-label="VMAF par groupe : {rows.map((r) => `${r.label} médiane ${frNum(r.stats.median, 1)}`).join(', ')}">
      <line class="thr" x1={bx(VMAF_THRESHOLD)} x2={bx(VMAF_THRESHOLD)} y1="2" y2={height - 24} />
      {#each rows as r, i (r.label)}
        {@const y = 18 + i * rowHeight}
        <text class="lbl" x="0" y={y + 4}>{r.label}</text>
        <line class="whisker" x1={bx(r.stats.min)} x2={bx(r.stats.max)} y1={y} y2={y} />
        <rect class={["box", `box--${i % 4}`]} x={bx(r.stats.q1)} y={y - 9} width={Math.max(2, bx(r.stats.q3) - bx(r.stats.q1))} height="18" rx="3" />
        <line class="med" x1={bx(r.stats.median)} x2={bx(r.stats.median)} y1={y - 9} y2={y + 9} />
        <text class="val" x={w} y={y + 4} text-anchor="end">{frNum(r.stats.median, 1)} · {r.stats.count}</text>
      {/each}
      {#each ticks as t (t)}<text class="lbl" x={bx(t)} y={height - 6} text-anchor="middle">{t}</text>{/each}
    </svg>
  {:else if w > 0}
    <p class="empty">Aucun fichier noté en VMAF.</p>
  {/if}
</div>

<style>
  .bp { width: 100%; min-width: 0; }
  .lbl { fill: var(--color-subtext); font-size: var(--fs-2xs); }
  .val { fill: var(--color-text); font-size: var(--fs-2xs); }
  .whisker { stroke: var(--color-subtext2); }
  .box { fill-opacity: 0.5; stroke-width: 1; }
  .box--0 { fill: var(--color-accent); stroke: var(--color-accent); }
  .box--1 { fill: var(--color-accent2); stroke: var(--color-accent2); }
  .box--2 { fill: var(--color-warning); stroke: var(--color-warning); }
  .box--3 { fill: var(--color-success); stroke: var(--color-success); }
  .med { stroke: var(--color-text); stroke-width: 2; }
  .thr { stroke: var(--color-danger); stroke-dasharray: 3 3; }
  .empty { margin: 0; padding: var(--sp-6); font-size: var(--fs-xs); color: var(--color-subtext2); }
</style>
