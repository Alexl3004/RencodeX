<!-- KpiCard.svelte — chiffre clé (cellule du bandeau, sans carte) : valeur, écart avec la période précédente et tendance sur 13 semaines.
     `hero` : chiffre principal (valeur en grand, écart ou contexte sous la valeur, mini-courbe plus large à droite). -->
<script lang="ts">
  import Sparkline from "./Sparkline.svelte";
  import Num from "#components/Num.svelte";

  interface Props {
    label: string;
    value: string;
    /** Écart déjà formaté (« ▲ +18 % »), absent si rien à comparer. */
    delta?: string;
    /** `up` = favorable, `down` = défavorable, `flat` = neutre. */
    tone?: "up" | "down" | "flat";
    deltaTitle?: string;
    /** Ligne de contexte (« méd. 51,8 % ») : à côté de l'écart en mode `hero`, à sa place sinon. */
    note?: string;
    spark?: readonly number[];
    /** Chiffre principal du bandeau. */
    hero?: boolean;
    /** Valeur numérique brute : ses chiffres défilent de 0 à la valeur à l'affichage, une seule fois (`value` reste
     *  le texte lu par les lecteurs d'écran). Absent : `value` affichée telle quelle (tailles, durées). */
    num?: { value: number; decimals?: number; suffix?: string };
  }

  let { label, value, delta, tone = "flat", deltaTitle, note, spark, hero = false, num }: Props = $props();
  let hasSpark = $derived(!!spark && spark.some((v) => v > 0));
</script>

{#snippet shown()}
  {#if num}<span class="sr-only">{value}</span><span aria-hidden="true"><Num value={num.value} decimals={num.decimals ?? 0} suffix={num.suffix} locales="fr-FR" grouping countUp once /></span>{:else}{value}{/if}
{/snippet}

{#if hero}
  <div class="kpi kpi--hero">
    <div class="kpi-main">
      <div class="kpi-label">{label}</div>
      <div class="kpi-value">{@render shown()}</div>
      <div class="kpi-meta">
        {#if delta}<span class={["kpi-delta", `kpi-delta--${tone}`]} title={deltaTitle}>{delta}</span>{/if}
        {#if note}<span class="kpi-note">{note}</span>{/if}
      </div>
    </div>
    {#if hasSpark && spark}<Sparkline values={spark} width={96} height={32} />{/if}
  </div>
{:else}
  <div class="kpi">
    <div class="kpi-main">
      <div class="kpi-label">{label}</div>
      <div class="kpi-value">{@render shown()}</div>
    </div>
    <div class="kpi-side">
      {#if delta}<div class={["kpi-delta", `kpi-delta--${tone}`]} title={deltaTitle}>{delta}</div>
      {:else if note}<div class="kpi-delta">{note}</div>{/if}
      {#if hasSpark && spark}<Sparkline values={spark} />{/if}
    </div>
  </div>
{/if}

<style>
  /* Maquette L5-10 : chaque chiffre dans sa carte. */
  .kpi {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); min-width: 0;
    padding: var(--sp-4) var(--sp-5); background: var(--color-layer-2); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .kpi-main { min-width: 0; }
  .kpi-label { font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .kpi-value { font-size: var(--fs-lg); font-weight: 600; line-height: 1.3; color: var(--color-text); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .kpi-side { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; flex-shrink: 0; }
  .kpi-delta { font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext2); white-space: nowrap; }
  .kpi-delta--up { color: var(--color-success); }
  .kpi-delta--down { color: var(--color-danger); }

  /* Chiffre principal : la valeur porte la hiérarchie, l'écart et le contexte passent dessous. */
  /* Libellé et chiffre calés en haut (mêmes lignes d'une carte à l'autre, avec ou sans note) ; la courbe reste en bas. */
  .kpi--hero { align-items: stretch; padding: var(--sp-5) var(--sp-6); }
  .kpi--hero .kpi-main { display: flex; flex-direction: column; }
  .kpi--hero .kpi-meta { margin-top: auto; }
  .kpi--hero .kpi-value {
    margin: 2px 0; font-family: var(--font-display); font-size: calc(var(--fs-display) * 1.3); line-height: 1.15; letter-spacing: -0.01em;
    /* Hauteur fixe, contenu centré : le chiffre animé (<Num>, boîte plus haute) et un texte simple tombent sur la même ligne. */
    display: flex; align-items: center; height: 1.3em;
  }
  .kpi-meta { display: flex; align-items: baseline; gap: var(--sp-3); min-width: 0; min-height: calc(var(--fs-xs) * 1.5); font-size: var(--fs-xs); white-space: nowrap; }
  .kpi-note { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--color-subtext); }
  .kpi--hero :global(svg) { flex: none; align-self: flex-end; }
  /* Petite fenêtre : le chiffre garde toute la place. */
  @container win (max-width: 720px) { .kpi--hero :global(svg) { display: none; } }
</style>
