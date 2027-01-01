<!--
  FicheAlerts — « à vérifier » de la fiche détaillée : une seule ligne, quel que soit le nombre de points (‹ › pour passer
  de l'un à l'autre), pour laisser la hauteur au reste. Le bouton mène là où le point se règle.
-->
<script lang="ts">
  import { ChevronLeft, ChevronRight, CircleAlert, Info, TriangleAlert } from "@lucide/svelte";
  import { Button } from "#components/base";
  import type { ApercuAlert } from "#lib/inspector/apercuModel";

  let { alerts, actionOf }: {
    alerts: readonly ApercuAlert[];
    /** Où se règle ce point ; `null` : rien à ouvrir. */
    actionOf: (a: ApercuAlert) => { label: string; run: () => void } | null;
  } = $props();

  let at = $state(0);
  const i = $derived(Math.min(at, alerts.length - 1));
  const a = $derived(alerts[i]);
  const action = $derived(a ? actionOf(a) : null);
</script>

{#if a}
  <section class="fa fa--{a.tone}" aria-label="À vérifier">
    {#if a.tone === "error"}<CircleAlert class="ico" aria-hidden="true" />{:else if a.tone === "info"}<Info class="ico" aria-hidden="true" />{:else}<TriangleAlert class="ico" aria-hidden="true" />{/if}
    <p title={a.text} aria-live="polite">{a.text}</p>
    {#if action}<Button size="sm" variant="secondary" onclick={action.run}>{action.label}</Button>{/if}
    {#if alerts.length > 1}
      <span class="fa-nav">
        <Button size="sm" variant="ghost" class="fa-go" disabled={i === 0} aria-label="Point précédent" onclick={() => (at = i - 1)}><ChevronLeft class="ico" aria-hidden="true" /></Button>
        <span class="fa-n">{i + 1} / {alerts.length}</span>
        <Button size="sm" variant="ghost" class="fa-go" disabled={i >= alerts.length - 1} aria-label="Point suivant" onclick={() => (at = i + 1)}><ChevronRight class="ico" aria-hidden="true" /></Button>
      </span>
    {/if}
  </section>
{/if}

<style>
  .fa { grid-column: 1 / -1; display: flex; align-items: center; gap: var(--sp-4); min-width: 0; min-height: 44px; padding: var(--sp-2) var(--sp-4) var(--sp-2) var(--sp-5); border: 1px solid var(--color-border); border-radius: var(--r-card); background: var(--color-layer-2); }
  .fa > :global(svg) { flex: none; color: var(--color-warning); }
  .fa--error > :global(svg) { color: var(--color-danger); }
  .fa--info > :global(svg) { color: var(--color-subtext); }
  .fa p { flex: 1 1 0; min-width: 0; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-body); font-weight: 600; color: var(--color-text); }
  .fa :global(.btn) { flex: none; }
  .fa-nav { flex: none; display: flex; align-items: center; gap: var(--sp-1); }
  .fa-nav :global(.btn.fa-go) { width: var(--ctl-h-sm); padding: 0; justify-content: center; }
  .fa-n { min-width: 2.5rem; text-align: center; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
</style>
