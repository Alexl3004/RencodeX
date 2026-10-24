<!--
  Résumé de fin d'encodage : score de qualité moyen (VMAF / SSIM), à côté du résumé de vérification.
  Rien n'est rendu quand aucun score n'a été calculé.
  Usage : <QualitySummary results={summary.files} />
-->
<script lang="ts">
  import type { FileResult } from "#lib/stores/types";
  import {
    formatQualityScore, formatQualityScoreExact, summarizeQuality,
  } from "#lib/stores/encoding/qualityMetric";

  interface Props { results: readonly FileResult[] }
  let { results }: Props = $props();

  const q = $derived(summarizeQuality(results));
  const tip = $derived(
    q
      ? `Score moyen sur ${q.count} fichier${q.count > 1 ? "s" : ""} — min ${formatQualityScoreExact(q.metric, q.min)}, max ${formatQualityScoreExact(q.metric, q.max)}`
      : "",
  );
</script>

{#if q}
  <div class="qsummary" role="group" aria-label="Résumé de la qualité">
    <span class="title">Qualité</span>
    <span class="chip" title={tip}>{formatQualityScore(q.metric, q.mean)}</span>
    {#if q.count > 1}<span class="n">moy. de {q.count}</span>{/if}
  </div>
{/if}

<style>
  .qsummary { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .title, .n { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .chip {
    padding: 3px 8px; border-radius: var(--radius-full, 999px);
    border: 1px solid color-mix(in srgb, var(--color-accent) 28%, transparent);
    color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 11%, transparent);
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); font-weight: 600; line-height: 1; cursor: default;
  }
</style>
