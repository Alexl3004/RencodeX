<!--
  MachineChart — une mesure de la machine, un point par lot (du plus ancien à gauche au plus récent à droite).
  `usual` : repère « habituel » de chaque lot (tirets) ; `hot` : lots nettement au-dessus (point d'alerte).
  Une valeur illisible coupe la courbe. Le survol (`hover`, indice du lot) est partagé avec les autres graphiques et le
  tableau, qui donne les mêmes valeurs en texte.
-->
<script lang="ts">
  import { runs } from "#lib/stores/app/machineHistory";

  let { values, usual = [], hot = [], domain, unit, label, height, ticks = 3, hover = $bindable(null) }: {
    values: readonly (number | null)[];
    usual?: readonly (number | null)[];
    hot?: readonly boolean[];
    domain: [number, number];
    unit: string;
    label: string;
    height: number;
    /** Graduations de l'échelle, extrémités comprises. */
    ticks?: number;
    hover?: number | null;
  } = $props();

  let w = $state(0);
  const L = 44, R = 10, T = 8, B = 8;
  /** En dessous de cet écart entre deux lots, les points cacheraient la courbe : restent les lots signalés, isolés ou survolés. */
  const MIN_DOT_GAP = 16;

  const n = $derived(values.length);
  const x = $derived((i: number) => (n < 2 ? (L + w - R) / 2 : L + (i / (n - 1)) * Math.max(1, w - L - R)));
  const y = $derived((v: number) => height - B - ((v - domain[0]) / (domain[1] - domain[0])) * (height - B - T));
  const path = $derived((list: readonly (number | null)[]) =>
    runs(list).map((r) => r.map((i, k) => `${k ? "L" : "M"}${x(i).toFixed(1)},${y(list[i] ?? 0).toFixed(1)}`).join(" ")).join(" "));
  const grid = $derived(Array.from({ length: ticks }, (_, i) => domain[0] + ((domain[1] - domain[0]) / (ticks - 1)) * i));
  const roomy = $derived((w - L - R) / Math.max(1, n - 1) >= MIN_DOT_GAP);
  const lone = $derived(new Set(runs(values).filter((r) => r.length === 1).map((r) => r[0])));
  const shown = $derived(hover !== null && hover < n ? hover : null);

  function onMove(e: PointerEvent & { currentTarget: SVGSVGElement }) {
    if (!n) return;
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    hover = n < 2 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((px - L) / Math.max(1, w - L - R)) * (n - 1))));
  }
</script>

<div class="mc" bind:clientWidth={w}>
  {#if w > 0 && height > 0}
    <svg width={w} {height} viewBox="0 0 {w} {height}" role="img" aria-label={label} onpointermove={onMove} onpointerleave={() => (hover = null)}>
      {#each grid as t (t)}
        <line class="grid" x1={L} x2={w - R} y1={y(t)} y2={y(t)} />
        <text class="lbl" x={L - 6} y={y(t) + 4} text-anchor="end">{Math.round(t)} {unit}</text>
      {/each}
      {#if shown !== null}<line class="hov" x1={x(shown)} x2={x(shown)} y1={T} y2={height - B} />{/if}
      <path class="usual" d={path(usual)} />
      <path class="line" d={path(values)} />
      {#each values as v, i (i)}
        {#if v !== null && (hot[i] || i === shown || lone.has(i) || roomy)}
          <circle class="dot" class:dot--hot={hot[i]} cx={x(i)} cy={y(v)} r={hot[i] || i === shown ? 5 : 3} />
        {/if}
      {/each}
    </svg>
  {/if}
</div>

<style>
  .mc { width: 100%; min-width: 0; }
  svg { display: block; }
  .grid { stroke: var(--color-border); }
  .lbl { fill: var(--color-subtext2); font-size: var(--fs-2xs); font-variant-numeric: tabular-nums; }
  .hov { stroke: var(--color-subtext2); }
  .line { fill: none; stroke: var(--color-accent); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
  .usual { fill: none; stroke: var(--color-subtext2); stroke-width: 1.5; stroke-dasharray: 4 4; }
  /* Liseré couleur du fond : le point reste lisible posé sur la courbe ou sur le repère. */
  .dot { fill: var(--color-accent); stroke: var(--color-layer-2); stroke-width: 2; }
  .dot--hot { fill: var(--color-warning); }
</style>
