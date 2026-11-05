<!-- QualityScatter.svelte — un point par fichier : CRF (x) ↔ VMAF (y). Couleur = préréglage, taille = taille de la source. -->
<script lang="ts">
  import { VMAF_THRESHOLD, predictScore, type LineFit, type ScatterPoint } from "#lib/stores/app/dashboardModel";
  import { frNum } from "#lib/utils";

  interface Props { points: readonly ScatterPoint[]; fit: LineFit | null; height?: number; note?: string }
  let { points, fit, height = 300, note }: Props = $props();

  let w = $state(0);
  const L = 36, R = 16, T = 8, B = 46;
  const presets = $derived([...new Set(points.map((p) => p.preset || "?"))].sort().slice(0, 6));
  const crfMin = $derived(Math.floor(Math.min(...points.map((p) => p.crf), 18) / 2) * 2 - 2);
  const crfMax = $derived(Math.ceil(Math.max(...points.map((p) => p.crf), 26) / 2) * 2 + 2);
  const yMin = $derived(Math.min(88, Math.floor(Math.min(...points.map((p) => p.score), 100)) - 1));
  const px = $derived((crf: number) => L + ((crf - crfMin) / (crfMax - crfMin)) * Math.max(1, w - L - R));
  const py = $derived((s: number) => T + ((100 - Math.max(yMin, s)) / (100 - yMin)) * (height - T - B));
  const xTicks = $derived(Array.from({ length: (crfMax - crfMin) / 2 + 1 }, (_, i) => crfMin + i * 2));
  const yTicks = $derived(Array.from({ length: Math.floor((100 - yMin) / 2) + 1 }, (_, i) => 100 - i * 2));
  const radius = (mb: number) => 2 + Math.sqrt(Math.min(1, mb / 30000)) * 4.5;
  const tone = (preset: string) => presets.indexOf(preset || "?") % 4;
  // Léger décalage horizontal déterministe : les CRF sont entiers, les points s'empilent sinon.
  const jitter = (i: number) => (((i * 37) % 11) - 5) * 0.06;
</script>

<div class="qs" bind:clientWidth={w}>
  {#if w > 0}
    <svg width={w} {height} viewBox="0 0 {w} {height}" role="img" aria-label="Nuage de points : CRF contre VMAF, {points.length} fichiers">
      {#each yTicks as t (t)}
        <line class="grid" x1={L} x2={w - R} y1={py(t)} y2={py(t)} />
        <text class="lbl" x={L - 6} y={py(t) + 4} text-anchor="end">{t}</text>
      {/each}
      {#each xTicks as t (t)}<text class="lbl" x={px(t)} y={height - B + 16} text-anchor="middle">{t}</text>{/each}
      <rect class="below" x={L} y={py(VMAF_THRESHOLD)} width={Math.max(0, w - L - R)} height={Math.max(0, height - B - py(VMAF_THRESHOLD))} />
      <line class="thr" x1={L} x2={w - R} y1={py(VMAF_THRESHOLD)} y2={py(VMAF_THRESHOLD)} />
      <text class="thr-lbl" x={w - R - 2} y={py(VMAF_THRESHOLD) - 4} text-anchor="end">seuil {VMAF_THRESHOLD}</text>
      {#each points as p, i (i)}
        <circle class={["pt", `pt--${tone(p.preset)}`]} cx={px(p.crf + jitter(i))} cy={py(p.score)} r={radius(p.originalMb)} />
      {/each}
      {#if fit}
        <line class="fit" x1={px(crfMin)} y1={py(predictScore(fit, crfMin))} x2={px(crfMax)} y2={py(predictScore(fit, crfMax))} />
      {/if}
      {#if note && w > 360}
        <rect class="note-bg" x={w - R - 206} y={T + 2} width="200" height="22" rx="6" />
        <text class="note" x={w - R - 196} y={T + 17}>{note}</text>
      {/if}
      <text class="lbl" x={(L + w - R) / 2} y={height - 8} text-anchor="middle">CRF{fit ? ` · pente ${frNum(fit.slope, 2)} / point` : ""}</text>
      {#each presets as p, i (p)}
        <circle class={["pt", `pt--${i % 4}`]} cx={L + 6 + i * 46} cy={height - 12} r="4" />
        <text class="lbl" x={L + 14 + i * 46} y={height - 8}>{p}</text>
      {/each}
    </svg>
  {/if}
</div>

<style>
  .qs { width: 100%; min-width: 0; }
  .grid { stroke: var(--color-border); }
  .lbl { fill: var(--color-subtext2); font-size: var(--fs-2xs); }
  .below { fill: var(--color-danger); fill-opacity: 0.08; }
  .thr { stroke: var(--color-danger); stroke-dasharray: 5 4; }
  .thr-lbl { fill: var(--color-danger); font-size: var(--fs-2xs); }
  .pt { fill-opacity: 0.7; }
  .pt--0 { fill: var(--color-accent); }
  .pt--1 { fill: var(--color-accent2); }
  .pt--2 { fill: var(--color-warning); }
  .pt--3 { fill: var(--color-success); }
  .fit { stroke: var(--color-text); stroke-width: 1.5; stroke-dasharray: 2 3; }
  .note-bg { fill: var(--color-layer-3); stroke: var(--color-border2); }
  .note { fill: var(--color-text); font-size: var(--fs-2xs); }
</style>
