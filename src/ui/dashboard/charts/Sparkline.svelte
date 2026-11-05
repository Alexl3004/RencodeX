<!-- Sparkline.svelte — mini-courbe décorative (cartes KPI). Pas de texte : l'information est déjà dans la carte. -->
<script lang="ts">
  let { values, width = 56, height = 20 }: { values: readonly number[]; width?: number; height?: number } = $props();

  const points = $derived.by(() => {
    if (values.length < 2) return "";
    const mn = Math.min(...values);
    const span = Math.max(...values) - mn || 1;
    return values
      .map((v, i) => `${((i * width) / (values.length - 1)).toFixed(1)},${(height - 1.5 - ((v - mn) / span) * (height - 3)).toFixed(1)}`)
      .join(" ");
  });
</script>

<svg {width} {height} viewBox="0 0 {width} {height}" aria-hidden="true"><polyline {points} class="line" /></svg>

<style>
  .line { fill: none; stroke: var(--color-accent); stroke-width: 1.5; stroke-linejoin: round; stroke-linecap: round; }
</style>
