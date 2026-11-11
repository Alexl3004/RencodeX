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
  .qsummary { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); }
  .title, .n { font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Score moyen : valeur en texte (semibold), pas de pastille d'accent. */
  .chip { font-size: var(--fs-xs); font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1; color: var(--color-text); cursor: default; }
</style>
