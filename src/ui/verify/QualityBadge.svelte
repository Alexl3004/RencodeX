<!--
  Score de qualité (VMAF / SSIM) d'un fichier encodé, à côté du badge de vérification.
  Rien n'est rendu sans score (calcul désactivé, non calculable ou en échec).
  Usage dans la table : <QualityBadge metric={file.result.quality_metric} score={file.result.quality_score} />
-->
<script lang="ts">
  import { Badge } from "#components/base";
  import { formatQualityScore, formatQualityScoreExact } from "#lib/stores/encoding/qualityMetric";

  interface Props {
    metric?: string | null;
    score?: number | null;
  }
  let { metric = null, score = null }: Props = $props();

  const label = $derived(formatQualityScore(metric, score));
  const exact = $derived(formatQualityScoreExact(metric, score));
</script>

{#if label}
  <Badge tone="on" title={`Score de qualité (sortie comparée à la source) — ${exact}`} role="img" aria-label={`Qualité ${exact}`}>
    {label}
  </Badge>
{/if}
