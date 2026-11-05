<!-- ActivityHeatmap.svelte — calendrier d'activité (une case = un jour, teinte = Go économisés), semaines en colonnes, lundi en haut. -->
<script lang="ts">
  import type { Heatmap } from "#lib/stores/app/dashboardModel";
  import { formatSize } from "#lib/utils";

  let { model }: { model: Heatmap } = $props();

  const CELL = 14;
  const GAP = 3;
  const LEFT = 20;
  const TOP = 16;
  const STEP = CELL + GAP;
  const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  const DAYS = [{ row: 0, label: "L" }, { row: 2, label: "M" }, { row: 4, label: "V" }];
  const width = $derived(LEFT + model.weeks * STEP);
  const height = TOP + 7 * STEP;
  const bestDate = $derived(model.best ? new Date(`${model.best.date}T12:00:00`) : null);
</script>

<div class="hm">
  <svg {width} {height} viewBox="0 0 {width} {height}" role="img" aria-label="Calendrier d'activité : {model.activeDays} jours actifs sur {model.spanDays}">
    {#each model.months as m (m.col)}
      <text class="lbl" x={LEFT + m.col * STEP} y="10">{MONTHS[m.month]}</text>
    {/each}
    {#each DAYS as d (d.row)}
      <text class="lbl" x="0" y={TOP + d.row * STEP + 11}>{d.label}</text>
    {/each}
    {#each model.cells as c (c.date)}
      <rect class={["cell", `cell--${c.level}`]} x={LEFT + c.col * STEP} y={TOP + c.row * STEP} width={CELL} height={CELL} rx="3">
        <title>{c.date}{c.savedMb > 0 ? ` · ${formatSize(c.savedMb)} économisés` : " · aucune activité"}</title>
      </rect>
    {/each}
  </svg>
  <dl class="hm-stats">
    <div><dt>Jours actifs</dt><dd>{model.activeDays} / {model.spanDays}</dd></div>
    <div>
      <dt>Meilleur jour</dt>
      <dd>{model.best ? formatSize(model.best.savedMb, 0) : "—"}{#if bestDate}<span class="hm-sub">{bestDate.getDate()} {MONTHS[bestDate.getMonth()]}</span>{/if}</dd>
    </div>
    <div><dt>Série max</dt><dd>{model.longestStreak} j</dd></div>
  </dl>
</div>

<style>
  .hm { display: flex; align-items: flex-start; gap: var(--sp-6); }
  svg { flex-shrink: 0; }
  .lbl { fill: var(--color-subtext2); font-size: var(--fs-2xs); }
  .cell--0 { fill: var(--color-layer-3); }
  .cell--1 { fill: color-mix(in srgb, var(--color-accent) 25%, var(--color-layer-2)); }
  .cell--2 { fill: color-mix(in srgb, var(--color-accent) 45%, var(--color-layer-2)); }
  .cell--3 { fill: color-mix(in srgb, var(--color-accent) 70%, var(--color-layer-2)); }
  .cell--4 { fill: var(--color-accent); }
  .hm-stats { display: flex; flex-direction: column; gap: var(--sp-4); margin: 0; min-width: 0; }
  dt { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  dd { margin: 0; font-size: var(--fs-sm); color: var(--color-text); font-variant-numeric: tabular-nums; }
  .hm-sub { margin-left: 6px; font-size: var(--fs-2xs); color: var(--color-subtext2); }
</style>
