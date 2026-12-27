<!--
  TempPanel — bloc « Températures » de la vue d'ensemble : processeur et carte graphique, un point par lot, avec le repère
  « habituel » et les lots plus chauds signalés. Les autres mesures et le tableau sont dans l'onglet « Machine » (« Détail »).
-->
<script lang="ts">
  import { ChevronRight, TriangleAlert } from "@lucide/svelte";
  import { Button } from "#components/base";
  import StatPanel from "./charts/StatPanel.svelte";
  import MachineChart from "./charts/MachineChart.svelte";
  import { stats } from "#lib/stores/app/stats.svelte";
  import { statsModalUi } from "#lib/stores/app/statsModalUi.svelte";
  import { statsView as v } from "#lib/stores/app/statsView.svelte";
  import { tempDomain, type MachineBatch } from "#lib/stores/app/machineHistory";
  import { UNAVAILABLE } from "#lib/encoding/machineView";

  const lots = $derived(v.machineLots);
  let hover = $state<number | null>(null);
  let h = $state(0);
  /** Lot survolé, sinon le dernier. */
  const shown = $derived((hover === null ? undefined : lots[hover]) ?? lots.at(-1));

  const series = [
    { label: "Processeur", temp: (b: MachineBatch) => b.machine.cpu_temp_avg_c, usual: (b: MachineBatch) => b.cpuUsual, hot: (b: MachineBatch) => b.cpuHot },
    { label: "Carte graphique", temp: (b: MachineBatch) => b.machine.gpu_temp_avg_c, usual: (b: MachineBatch) => b.gpuUsual, hot: (b: MachineBatch) => b.gpuHot },
  ];
  const domain = $derived(tempDomain(series.flatMap((s) => [...lots.map(s.temp), ...lots.map(s.usual)])));
  const deg = (n: number | null) => (n === null ? UNAVAILABLE : `${n}\u00a0°C`);
  const day = (b: MachineBatch) => new Date(b.session.date).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
</script>

<StatPanel fill title="Températures">
  {#snippet actions()}
    {#if lots.length}
      <Button variant="ghost" size="sm" title="Ouvrir l'onglet Machine" onclick={() => statsModalUi.setTab("machine")}>Détail <ChevronRight class="ico-sm" aria-hidden="true" /></Button>
    {/if}
  {/snippet}
  {#if shown}
    <div class="tp">
      {#each series as s (s.label)}
        {@const usual = s.usual(shown)}
        <div class="tp-one">
          <p class="tp-head">
            <span>{s.label}</span>
            <span>
              {hover === null ? "dernier lot" : day(shown)}
              <b class:tp-hot={s.hot(shown)}>{#if s.hot(shown)}<TriangleAlert class="ico-sm" aria-label="Plus chaud que d'habitude" />{/if}{deg(s.temp(shown))}</b>{usual === null ? "" : ` · habituel ${deg(usual)}`}
            </span>
          </p>
          <div class="tp-fill" bind:clientHeight={h}>
            <div>
              <MachineChart values={lots.map(s.temp)} usual={lots.map(s.usual)} hot={lots.map(s.hot)} {domain} unit="°C" ticks={2} height={h}
                label="Température, {s.label.toLowerCase()}, moyenne de chaque lot ; valeurs dans l'onglet Machine" bind:hover />
            </div>
          </div>
        </div>
      {/each}
    </div>
  {:else}
    <p class="tp-none">{stats.encodeSessions.some((x) => x.machine) ? "Aucun lot mesuré sur cette période." : "Les températures apparaissent après le prochain lot."}</p>
  {/if}
</StatPanel>

<style>
  /* Deux courbes l'une sous l'autre ; côte à côte quand le bloc prend toute la largeur (`--tp-dir`, posé par la page). */
  .tp { flex: 1 1 0; min-height: calc(var(--ctl-h-md) * 3); display: flex; flex-direction: var(--tp-dir, column); gap: var(--sp-4) var(--sp-7); }
  .tp-one { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .tp-head { flex: none; display: flex; justify-content: space-between; gap: var(--sp-4); margin: 0; font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .tp-head b { font-weight: 600; color: var(--color-text); }
  .tp-head .tp-hot { color: var(--color-warning); }
  .tp-hot :global(svg) { display: inline-block; margin-right: var(--sp-1); vertical-align: text-bottom; }
  .tp-fill { position: relative; flex: 1 1 0; min-height: 0; }
  .tp-fill > div { position: absolute; inset: 0; }
  .tp-none { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
</style>
