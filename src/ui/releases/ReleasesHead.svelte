<!-- ReleasesHead — barre de tête de l'espace « Sorties » (dans SpaceView) : semaine affichée, nombre de sorties, navigation ; ou Ma liste ; ou les résultats de la recherche. -->
<script lang="ts">
  import { ChevronLeft, ChevronRight } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { releases } from "#lib/stores/app/releases.svelte";
  import { CURRENT_WEEK, WEEKS, countLabel, formatDay } from "#lib/stores/app/releasesModel";

  const followed = $derived(releases.followed.length);
  const found = $derived(releases.found.length);
  const total = $derived(releases.days.reduce((n, d) => n + releases.count(d), 0));
</script>

{#if releases.shown === "search"}
<h1 class="rh-title">Résultats</h1>
<span class="rh-count" role="status">{found} titre{found > 1 ? "s" : ""} du {formatDay(releases.weeks[0]![0]!)} au {formatDay(releases.weeks.at(-1)!.at(-1)!)}</span>
{:else if releases.shown === "list"}
<h1 class="rh-title">Ma liste</h1>
<span class="rh-count" role="status">{followed} titre{followed > 1 ? "s" : ""} suivi{followed > 1 ? "s" : ""}</span>
{:else}
<h1 class="rh-title">Du {formatDay(releases.days[0]!)} au {formatDay(releases.days.at(-1)!)}</h1>
{#if releases.loaded}<span class="rh-count" role="status">{countLabel(total)}</span>{/if}
<div class="rh-nav">
  <Button variant="ghost" size="sm" disabled={releases.week === CURRENT_WEEK} onclick={() => releases.showWeek(CURRENT_WEEK)}>Cette semaine</Button>
  <Button variant="ghost" size="sm" aria-label="Semaine précédente" title="Semaine précédente" disabled={releases.week === 0} onclick={() => releases.showWeek(releases.week - 1)}>
    <ChevronLeft class="ico" aria-hidden="true" />
  </Button>
  <Button variant="ghost" size="sm" aria-label="Semaine suivante" title="Semaine suivante" disabled={releases.week === WEEKS - 1} onclick={() => releases.showWeek(releases.week + 1)}>
    <ChevronRight class="ico" aria-hidden="true" />
  </Button>
</div>
{/if}

<style>
  .rh-title { margin: 0; white-space: nowrap; font-family: var(--font-display); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .rh-count { font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .rh-nav { display: flex; align-items: center; gap: var(--sp-1); margin-left: auto; }
</style>
