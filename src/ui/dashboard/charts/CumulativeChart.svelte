<!-- CumulativeChart.svelte — Go économisés cumulés sur 90 jours + projection au rythme des 30 derniers jours (fourchette 70–130 %).
  Survol : repère du jour sous le curseur (date et cumul). Clic (ou Entrée) sur un jour passé → `onselect(day, anchor)`,
  le même détail qu'un clic sur une case du calendrier d'activité ; reclic sur le jour choisi → `onselect(null)`.
  Clavier : la zone est un curseur (← → Début Fin) ; la projection (jours futurs) n'est pas cliquable. -->
<script lang="ts">
  import { dayKeyAt, type Cumulative } from "#lib/stores/app/dashboardModel";
  import { frNum } from "#lib/utils";
  import { takeChartIntro } from "#lib/actions/chartIntro";

  let { model, height = 168, marker = null, now, onselect }: {
    model: Cumulative;
    height?: number;
    /** Jour choisi (calendrier ou courbe) : repère vertical + point sur la courbe, `gb` = cumul à ce jour. */
    marker?: { day: number; gb: number } | null;
    /** Heure de référence du tableau de bord (pour dater les jours de la courbe). */
    now: number;
    /** Décalage du jour cliqué (≤ 0) et position du point à l'écran ; `null` = reclic sur le jour choisi. */
    onselect?: (day: number | null, anchor: DOMRect | null) => void;
  } = $props();

  /** Tracé de gauche à droite, une fois par ouverture des Statistiques. */
  const intro = takeChartIntro("cumulative");
  let w = $state(0);
  let svg = $state<SVGSVGElement | null>(null);
  /** Jour sous le curseur (ou au clavier) ; `null` hors de la courbe. */
  let hover = $state<number | null>(null);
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
  /** Assez de décimales pour que deux graduations ne s'écrivent jamais pareil. */
  const tickDigits = $derived(Number.isInteger(top / 4) ? 0 : Number.isInteger((top / 4) * 10) ? 1 : 2);
  const line = $derived(model.points.map((p, i) => `${i ? "L" : "M"}${x(p.day).toFixed(1)},${y(p.gb).toFixed(1)}`).join(" "));
  const area = $derived(`${line} L${x(0).toFixed(1)},${y(0)} L${x(first).toFixed(1)},${y(0)}Z`);
  const band = $derived(`M${x(0).toFixed(1)},${y(model.totalGb).toFixed(1)} L${x(model.horizonDays).toFixed(1)},${y(model.projectedHighGb).toFixed(1)} L${x(model.horizonDays).toFixed(1)},${y(model.projectedLowGb).toFixed(1)}Z`);
  const num = (gb: number) => `${frNum(gb, gb >= 100 ? 0 : 1)} Go`;

  const gbAt = (day: number) => model.points.find((p) => p.day === day)?.gb ?? 0;
  const dateLabel = (day: number, long = false) =>
    new Date(`${dayKeyAt(now, day)}T12:00:00`).toLocaleDateString("fr-FR", long ? { weekday: "long", day: "numeric", month: "long" } : { day: "numeric", month: "short" });
  /** Jour le plus proche d'une abscisse, borné aux jours passés (la projection n'a pas de détail). */
  function dayAt(px: number): number {
    const d = Math.round(first + ((px - L) / Math.max(1, w - L - R)) * (model.horizonDays - first));
    return Math.max(first, Math.min(0, d));
  }
  /** Libellé du repère de survol, gardé dans le graphique (ancré à droite près du bord droit). */
  const hoverText = $derived(hover === null ? "" : `${dateLabel(hover)} · ${num(gbAt(hover))}`);
  const hoverAnchor = $derived(hover === null ? "middle" : x(hover) < L + 60 ? "start" : x(hover) > w - R - 60 ? "end" : "middle");

  function select(day: number) {
    if (!svg) return;
    if (marker && marker.day === day) { onselect?.(null, null); return; }
    const r = svg.getBoundingClientRect();
    onselect?.(day, new DOMRect(r.left + x(day) - 5, r.top + y(gbAt(day)) - 5, 10, 10));
  }
  function onMove(e: PointerEvent) {
    if (!svg) return;
    hover = dayAt(e.clientX - svg.getBoundingClientRect().left);
  }
  function onKey(e: KeyboardEvent) {
    const cur = hover ?? marker?.day ?? 0;
    const next = e.key === "ArrowLeft" ? cur - 1 : e.key === "ArrowRight" ? cur + 1 : e.key === "Home" ? first : e.key === "End" ? 0 : null;
    if (next !== null) { e.preventDefault(); hover = Math.max(first, Math.min(0, next)); return; }
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(cur); }
  }
</script>

<div class="cc" bind:clientWidth={w}>
  {#if w > 0}
    <svg bind:this={svg} width={w} {height} viewBox="0 0 {w} {height}" role="img" aria-label="{num(model.totalGb)} économisés, projection {num(model.projectedGb)} dans {model.horizonDays} jours">
      {#each ticks as t (t)}
        <line class="grid" x1={L} x2={w - R} y1={y(t)} y2={y(t)} />
        <text class="lbl" x={L - 6} y={y(t) + 4} text-anchor="end">{frNum(t, tickDigits)}</text>
      {/each}
      <g class={{ "chart-reveal": intro }}>
        <path class="area" d={area} />
        <path class="line" d={line} />
        <path class="band" d={band} />
        <line class="proj" x1={x(0)} y1={y(model.totalGb)} x2={x(model.horizonDays)} y2={y(model.projectedGb)} />
      </g>
      <line class="today" x1={x(0)} x2={x(0)} y1={T} y2={height - B} />
      {#if hover !== null && hover !== marker?.day}
        <line class="hov" x1={x(hover)} x2={x(hover)} y1={T + 16} y2={height - B} />
        <circle class="hov-dot" cx={x(hover)} cy={y(gbAt(hover))} r="3.5" />
      {/if}
      {#if marker}
        <line class="mark" x1={x(marker.day)} x2={x(marker.day)} y1={T} y2={height - B} />
        <circle class="mark-dot" cx={x(marker.day)} cy={y(marker.gb)} r="4.5" />
      {/if}
      <circle class="dot" cx={x(0)} cy={y(model.totalGb)} r="4" />
      {#if hover !== null}
        <text class="hov-lbl" x={x(hover)} y={T + 8} text-anchor={hoverAnchor}>{hoverText}</text>
      {:else}
        <text class="val" x={x(0) - 8} y={T + 12} text-anchor="end">{num(model.totalGb)}</text>
      {/if}
      <text class="val val--proj" x={x(model.horizonDays)} y={Math.max(T + 12, y(model.projectedHighGb) - 5)} text-anchor="end">≈ {num(model.projectedGb)}</text>
      <text class="lbl" x={x(first)} y={height - 8}>il y a {-first + 1} j</text>
      <text class="lbl" x={x(0)} y={height - 8} text-anchor="middle">aujourd'hui</text>
      <text class="lbl" x={x(model.horizonDays)} y={height - 8} text-anchor="end">+{model.horizonDays} j</text>
    </svg>
    <!-- Zone de survol / clic : ne couvre que les 90 jours passés (pas la projection). -->
    <div
      class="cc-hit"
      role="slider"
      tabindex="0"
      aria-label="Jour de la courbe : Entrée pour afficher son détail"
      aria-valuemin={first}
      aria-valuemax={0}
      aria-valuenow={hover ?? marker?.day ?? 0}
      aria-valuetext="{dateLabel(hover ?? marker?.day ?? 0, true)}, {num(gbAt(hover ?? marker?.day ?? 0))} cumulés"
      style:left="{x(first)}px"
      style:width="{Math.max(0, x(0) - x(first))}px"
      style:top="{T}px"
      style:height="{Math.max(0, height - B - T)}px"
      onpointermove={onMove}
      onpointerleave={() => (hover = null)}
      onblur={() => (hover = null)}
      onclick={() => { if (hover !== null) select(hover); }}
      onkeydown={onKey}
    ></div>
  {/if}
</div>

<style>
  .cc { position: relative; width: 100%; min-width: 0; }
  /* Zone transparente au-dessus du tracé : élargie de quelques px pour attraper le premier et le dernier jour. */
  .cc-hit { position: absolute; margin: 0 calc(-1 * var(--sp-2)); padding: 0 var(--sp-2); border-radius: var(--r-ctl); outline: none; }
  .cc-hit:focus-visible { box-shadow: var(--sh-focus-ring); }
  .grid { stroke: var(--color-border); }
  .lbl { fill: var(--color-subtext2); font-size: var(--fs-2xs); }
  .area { fill: var(--color-accent-fill); fill-opacity: 0.2; }
  .line { fill: none; stroke: var(--color-accent); stroke-width: 2; stroke-linejoin: round; }
  .band { fill: var(--color-accent2); fill-opacity: 0.15; }
  .proj { stroke: var(--color-accent2); stroke-width: 2; stroke-dasharray: 5 4; }
  .today { stroke: var(--color-border2); stroke-dasharray: 2 3; }
  .dot { fill: var(--color-accent); }
  /* Survol : repère discret (plus léger que le jour choisi). */
  .hov { stroke: var(--color-subtext2); stroke-width: 1; }
  .hov-dot { fill: var(--color-layer-0); stroke: var(--color-accent); stroke-width: 2; }
  .hov-lbl { fill: var(--color-text); font-size: var(--fs-2xs); font-variant-numeric: tabular-nums; paint-order: stroke; stroke: var(--color-layer-0); stroke-width: 3; }
  .mark { stroke: var(--color-text); stroke-width: 1; stroke-opacity: 0.55; }
  .mark-dot { fill: var(--color-layer-2); stroke: var(--color-text); stroke-width: 2; }
  .val { fill: var(--color-text); font-size: var(--fs-xs); }
  .val--proj { fill: var(--color-accent2); }
</style>
