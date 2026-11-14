<!-- KpiCard.svelte — chiffre clé (cellule du bandeau, sans carte) : valeur, écart avec la période précédente et tendance sur 13 semaines. -->
<script lang="ts">
  import Sparkline from "./Sparkline.svelte";

  interface Props {
    label: string;
    value: string;
    /** Écart déjà formaté (« ▲ +18 % »), absent si rien à comparer. */
    delta?: string;
    /** `up` = favorable, `down` = défavorable, `flat` = neutre. */
    tone?: "up" | "down" | "flat";
    deltaTitle?: string;
    /** Ligne de contexte affichée quand il n'y a pas d'écart à montrer (« méd. 51,8 % »). */
    note?: string;
    spark?: readonly number[];
  }

  let { label, value, delta, tone = "flat", deltaTitle, note, spark }: Props = $props();
</script>

<div class="kpi">
  <div class="kpi-main">
    <div class="kpi-label">{label}</div>
    <div class="kpi-value">{value}</div>
  </div>
  <div class="kpi-side">
    {#if delta}<div class={["kpi-delta", `kpi-delta--${tone}`]} title={deltaTitle}>{delta}</div>
    {:else if note}<div class="kpi-delta">{note}</div>{/if}
    {#if spark && spark.some((v) => v > 0)}<Sparkline values={spark} />{/if}
  </div>
</div>

<style>
  /* Cellule du bandeau de chiffres (pas de carte) : le filet vient de la grille parente. */
  .kpi {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); min-width: 0;
    padding: var(--sp-4) var(--sp-6); background: var(--color-layer-0);
  }
  .kpi-main { min-width: 0; }
  .kpi-label { font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .kpi-value { font-size: var(--fs-lg); font-weight: 600; line-height: 1.3; color: var(--color-text); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .kpi-side { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; flex-shrink: 0; }
  .kpi-delta { font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext2); white-space: nowrap; }
  .kpi-delta--up { color: var(--color-success); }
  .kpi-delta--down { color: var(--color-danger); }
</style>
