<!--
  MachineTab — Statistiques › Encodage, onglet « Machine » : mesures enregistrées avec chaque lot.
  En haut, l'état du dernier lot (« plus chaud que d'habitude » ou rien d'inhabituel) ; puis une courbe par mesure, un
  point par lot ; puis le tableau des mêmes valeurs. Le repère « habituel » vient de tout l'historique, même quand une
  période est choisie (voir machineHistory.ts).
-->
<script lang="ts">
  import { TriangleAlert } from "@lucide/svelte";
  import DashEmpty from "./parts/DashEmpty.svelte";
  import StatPanel from "./charts/StatPanel.svelte";
  import MachineChart from "./charts/MachineChart.svelte";
  import { VirtualRows } from "#lib/actions/virtualRows.svelte";
  import { stats } from "#lib/stores/app/stats.svelte";
  import { statsView as v } from "#lib/stores/app/statsView.svelte";
  import { highest, hotText, tempDomain, weightedMean, type MachineBatch, type MachineKey } from "#lib/stores/app/machineHistory";
  import { UNAVAILABLE } from "#lib/encoding/machineView";
  import { formatDateTimeFr, formatTime, plural } from "#lib/utils";

  const lots = $derived(v.machineLots);
  const last = $derived(lots.at(-1));
  const alert = $derived(last ? hotText(last) : null);
  const hotCount = $derived(lots.filter((b) => b.cpuHot || b.gpuHot).length);

  /** Lot survolé (indice dans `lots`), commun aux courbes et au tableau. */
  let hover = $state<number | null>(null);
  const at = $derived(hover === null ? undefined : lots[hover]);

  const col = (key: MachineKey) => lots.map((b) => b.machine[key]);
  const deg = (n: number | null) => (n === null ? UNAVAILABLE : `${n}\u00a0°C`);
  const pct = (n: number | null) => (n === null ? UNAVAILABLE : `${n}\u00a0%`);
  const shortDate = (b: MachineBatch | undefined) =>
    b ? new Date(b.session.date).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";

  const temps = $derived([
    { id: "cpu", title: "Température processeur", avg: "cpu_temp_avg_c", max: "cpu_temp_max_c", usual: (b: MachineBatch) => b.cpuUsual, hot: (b: MachineBatch) => b.cpuHot },
    { id: "gpu", title: "Température carte graphique", avg: "gpu_temp_avg_c", max: "gpu_temp_max_c", usual: (b: MachineBatch) => b.gpuUsual, hot: (b: MachineBatch) => b.gpuHot },
  ] as const);
  /** Même échelle pour les deux températures : elles se comparent d'un graphique à l'autre. */
  const domain = $derived(tempDomain([
    ...col("cpu_temp_avg_c"), ...col("gpu_temp_avg_c"), ...lots.map((b) => b.cpuUsual), ...lots.map((b) => b.gpuUsual),
  ]));
  const loads: { key: MachineKey; label: string }[] = [
    { key: "cpu_load_avg_pct", label: "Processeur" },
    { key: "gpu_load_avg_pct", label: "Carte graphique" },
    { key: "encoder_load_avg_pct", label: "Encodeur" },
  ];

  let tempH = $state(0);
  let loadH = $state(0);

  // Tableau : du plus récent au plus ancien ; seules les lignes proches de la zone visible sont montées.
  const vr = new VirtualRows(() => lots.length);
  const rows = $derived(lots.map((b, i) => ({ b, i })).reverse().slice(vr.win.start, vr.win.end));
</script>

{#snippet temp(value: number | null, max: number | null, hot: boolean, usual: number | null)}
  <td class={["dt-r", hot && "hot", value === null && "off"]} title={hot ? `D'habitude ${deg(usual)}` : undefined}>
    {#if hot}<TriangleAlert class="ico-sm" aria-label="Plus chaud que d'habitude" />{/if}{deg(value)}{#if max !== null}<span class="max">{` · max ${deg(max)}`}</span>{/if}
  </td>
{/snippet}

{#if !last}
  {#if stats.encodeSessions.some((x) => x.machine)}
    <DashEmpty
      label="Aucun lot mesuré pour ces filtres"
      sub="Des mesures existent sur une autre période ou un autre codec."
      action={{ label: "Afficher tout l'historique", onClick: () => { v.setPeriod("all"); v.setCodec("all"); } }}
    />
  {:else}
    <DashEmpty
      label="Aucune mesure enregistrée"
      sub="Les températures et l'utilisation de la machine s'enregistrent à la fin de chaque lot. Les lots déjà faits n'ont pas été mesurés."
    />
  {/if}
{:else}
  <div class="status" class:status--hot={!!alert} role="status">
    {#if alert}
      <TriangleAlert class="ico-sm" aria-hidden="true" />
      <span><b>Dernier lot plus chaud que d'habitude :</b> {alert}.</span>
    {:else if last.machine.cpu_temp_avg_c === null && last.machine.gpu_temp_avg_c === null}
      <span><b>Dernier lot :</b> températures illisibles.</span>
    {:else if last.cpuUsual === null && last.gpuUsual === null}
      <span>Le repère « habituel » apparaît après trois lots encodés d'au moins une minute.</span>
    {:else}
      <span><b>Dernier lot :</b> températures habituelles.</span>
    {/if}
    <span class="status-n">{plural(lots.length, "lot mesuré", "lots mesurés")}{hotCount ? ` · ${plural(hotCount, "lot plus chaud", "lots plus chauds")}` : ""}</span>
  </div>

  <div class="charts">
    {#each temps as t (t.id)}
      <StatPanel fill title={t.title}>
        <p class="nums">
          <span>moyenne <b>{deg(weightedMean(lots, t.avg))}</b></span>
          <span>maximum <b>{deg(highest(lots, t.max))}</b></span>
        </p>
        <div class="fill" bind:clientHeight={tempH}>
          <div>
            <MachineChart values={col(t.avg)} usual={lots.map(t.usual)} hot={lots.map(t.hot)} {domain} unit="°C" height={tempH}
              label="{t.title}, moyenne de chaque lot ; valeurs dans le tableau" bind:hover />
          </div>
        </div>
        <p class="foot">
          {#if at}
            <span>{shortDate(at)}</span>
            <span><b>{deg(at.machine[t.avg])}</b> · max {deg(at.machine[t.max])}{t.usual(at) === null ? "" : ` · habituel ${deg(t.usual(at))}`}</span>
          {:else}
            <span>{shortDate(lots[0])}</span>
            {#if t.usual(last) !== null}<span class="key" title="Médiane des lots précédents d'au moins une minute">habituel</span>{/if}
            {#if lots.length > 1}<span>{shortDate(last)}</span>{/if}
          {/if}
        </p>
      </StatPanel>
    {/each}
    <StatPanel fill title="Utilisation">
      <div class="loads">
        {#each loads as l (l.key)}
          <div class="load">
            <p class="nums"><span>{l.label}</span><span>{at ? shortDate(at) : "moyenne"} <b>{pct(at ? at.machine[l.key] : weightedMean(lots, l.key))}</b></span></p>
            <div class="fill" bind:clientHeight={loadH}>
              <div>
                <MachineChart values={col(l.key)} domain={[0, 100]} unit="%" ticks={2} height={loadH}
                  label="Utilisation, {l.label.toLowerCase()}, moyenne de chaque lot ; valeurs dans le tableau" bind:hover />
              </div>
            </div>
          </div>
        {/each}
      </div>
    </StatPanel>
  </div>

  <div class="lots">
    <StatPanel fill title="Lots mesurés" sub="du plus récent au plus ancien">
      <div class="dt-wrap scroll" {@attach vr.attach}>
        <table class="dt" aria-rowcount={lots.length + 1}>
          <thead>
            <tr>
              <th>Date</th><th class="dt-r">Fichiers</th><th class="dt-r">Durée</th>
              <th class="dt-r" title="Température moyenne et maximale du processeur">Processeur</th>
              <th class="dt-r" title="Température moyenne et maximale de la carte graphique">Carte graphique</th>
              <th class="dt-r" title="Utilisation moyenne du processeur">Util. proc.</th>
              <th class="dt-r" title="Utilisation moyenne de la carte graphique">Util. carte</th>
              <th class="dt-r" title="Utilisation moyenne de l'encodeur matériel (NVENC)">Encodeur</th>
            </tr>
          </thead>
          <tbody>
            {#if vr.win.padTop > 0}<tr class="dt-pad" aria-hidden="true"><td colspan="8" style:height="{vr.win.padTop}px"></td></tr>{/if}
            {#each rows as { b, i } (b.session.date + i)}
              {@const m = b.machine}
              <tr aria-rowindex={lots.length - i + 1} class:dt-hl={i === hover} onpointerenter={() => (hover = i)} onpointerleave={() => (hover = null)}>
                <td class="dt-text">{formatDateTimeFr(b.session.date)}</td>
                <td class="dt-r">{b.session.files}</td>
                <td class="dt-r">{formatTime(b.session.encode_secs)}</td>
                {@render temp(m.cpu_temp_avg_c, m.cpu_temp_max_c, b.cpuHot, b.cpuUsual)}
                {@render temp(m.gpu_temp_avg_c, m.gpu_temp_max_c, b.gpuHot, b.gpuUsual)}
                {#each loads as l (l.key)}<td class="dt-r" class:off={m[l.key] === null}>{pct(m[l.key])}</td>{/each}
              </tr>
            {/each}
            {#if vr.win.padBottom > 0}<tr class="dt-pad" aria-hidden="true"><td colspan="8" style:height="{vr.win.padBottom}px"></td></tr>{/if}
          </tbody>
        </table>
      </div>
    </StatPanel>
  </div>
{/if}

<style>
  .status {
    flex: none; display: flex; align-items: center; gap: var(--sp-4); padding: var(--sp-3) var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext);
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .status b { font-weight: 600; color: var(--color-text); }
  .status--hot { color: var(--color-text); border-color: var(--color-warning); }
  .status--hot :global(svg) { flex: none; color: var(--color-warning); }
  .status-n { margin-left: auto; font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; }

  /* Courbes et tableau se partagent la hauteur : la page ne défile qu'en dessous de leurs minimums. */
  .charts, .lots { flex: 1 1 0; display: grid; min-width: 0; grid-template-rows: minmax(0, 1fr); gap: var(--sp-5); }
  .charts { grid-template-columns: repeat(3, minmax(0, 1fr)); min-height: calc(var(--ctl-h-md) * 6); }
  .lots { min-height: calc(var(--ctl-h-md) * 5); }
  .nums, .foot { flex: none; display: flex; justify-content: space-between; gap: var(--sp-4); margin: 0; font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .nums b, .foot b { font-weight: 600; color: var(--color-text); }
  .key::before { content: ""; display: inline-block; width: var(--sp-6); margin-right: var(--sp-3); vertical-align: middle; border-top: 1px dashed var(--color-subtext2); }
  /* Hauteur donnée par la mise en page (enfant en absolu), puis passée au graphique. */
  .fill { position: relative; flex: 1 1 0; min-height: 0; }
  .fill > div { position: absolute; inset: 0; }
  .loads { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; gap: var(--sp-3); }
  .load { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }

  .scroll { flex: 1 1 0; min-height: 0; max-height: none; overflow: auto; }
  .hot { font-weight: 600; color: var(--color-warning); }
  .hot :global(svg) { display: inline-block; margin-right: var(--sp-2); vertical-align: text-bottom; }
  .off, .max { font-weight: 400; color: var(--color-subtext2); }
</style>
