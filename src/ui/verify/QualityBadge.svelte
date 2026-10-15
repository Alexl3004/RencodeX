<!--
  Score de qualité (VMAF / SSIM) d'un fichier encodé, à côté du badge de vérification.
  Rien n'est rendu sans score (calcul désactivé, non calculable ou en échec).
  Usage dans la table : <QualityBadge metric={file.result.quality_metric} score={file.result.quality_score} />
-->
<script lang="ts">
  import { formatQualityScore, formatQualityScoreExact } from "$lib/stores/encoding/qualityMetric";

  interface Props {
    metric?: string | null;
    score?: number | null;
  }
  let { metric = null, score = null }: Props = $props();

  const label = $derived(formatQualityScore(metric, score));
  const exact = $derived(formatQualityScoreExact(metric, score));
</script>

{#if label}
  <span class="qbadge" title={`Score de qualité (sortie comparée à la source) — ${exact}`} role="img" aria-label={`Qualité ${exact}`}>
    {label}
  </span>
{/if}

<style>
  .qbadge {
    display: inline-flex; align-items: center; padding: 3px 8px;
    border-radius: var(--radius-full, 999px);
    border: 1px solid color-mix(in srgb, var(--color-accent) 28%, transparent);
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 11%, transparent);
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); font-weight: 600; line-height: 1;
    white-space: nowrap; cursor: default;
  }
</style>
