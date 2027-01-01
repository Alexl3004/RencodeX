<!-- ReleasesHead — en-tête du Calendrier (<ServiceHeader>) : semaine affichée, nombre de sorties, heure de lecture et navigation ; ou Ma liste ; ou les résultats de la recherche ; ou ce qui est masqué. Après un masquage, « Annuler » s'ajoute aux boutons jusqu'à l'action suivante. -->
<script lang="ts">
  import { CalendarDays, ChevronLeft, ChevronRight } from "@lucide/svelte";
  import { Button } from "#components/base";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import { releases } from "#lib/stores/app/releases.svelte";
  import { CURRENT_WEEK, WEEKS, countLabel, formatDay, formatUpdated } from "#lib/stores/app/releasesModel";

  const followed = $derived(releases.followed.length);
  const found = $derived(releases.found.length);
  const hidden = $derived([
    { n: releases.hidden.titles.length, noun: "titre" }, { n: releases.hidden.platforms.length, noun: "plateforme" },
  ].filter(({ n }) => n > 0).map(({ n, noun }) => `${n} ${noun}${n > 1 ? "s" : ""}`).join(", "));
  const total = $derived(releases.days.reduce((n, d) => n + releases.count(d), 0));

  const readAt = $derived(releases.updatedAt === null ? "" : `mis à jour ${formatUpdated(releases.updatedAt, releases.now)}`);
  const head = $derived.by(() => {
    if (releases.shown === "search") return { title: "Résultats", detail: `${found} titre${found > 1 ? "s" : ""} du ${formatDay(releases.weeks[0]![0]!)} au ${formatDay(releases.weeks.at(-1)!.at(-1)!)}` };
    if (releases.shown === "list") return { title: "Ma liste", detail: `${followed} titre${followed > 1 ? "s" : ""} suivi${followed > 1 ? "s" : ""}` };
    if (releases.shown === "hidden") return { title: "Masqués", detail: hidden };
    return { title: `Du ${formatDay(releases.days[0]!)} au ${formatDay(releases.days.at(-1)!)}`, detail: releases.loaded ? [countLabel(total), readAt].filter(Boolean).join(" · ") : " " };
  });
</script>

<ServiceHeader title={head.title} detail={releases.undoLabel || head.detail} color="var(--color-{releases.failed ? 'warning' : releases.loaded ? 'success' : 'subtext2'})">
  {#snippet mark()}<CalendarDays class="ico" />{/snippet}
  {#snippet actions()}
    {#if releases.undoLabel}<Button variant="secondary" onclick={() => releases.undoHide()}>Annuler</Button>{/if}
    {#if releases.shown !== "search" && releases.shown !== "list" && releases.shown !== "hidden"}
      <div class="nav">
        <Button variant="secondary" disabled={releases.week === CURRENT_WEEK} onclick={() => releases.showWeek(CURRENT_WEEK)}>Cette semaine</Button>
        <Button variant="ghost" aria-label="Semaine précédente" title="Semaine précédente" disabled={releases.week === 0} onclick={() => releases.showWeek(releases.week - 1)}><ChevronLeft class="ico" aria-hidden="true" /></Button>
        <Button variant="ghost" aria-label="Semaine suivante" title="Semaine suivante" disabled={releases.week === WEEKS - 1} onclick={() => releases.showWeek(releases.week + 1)}><ChevronRight class="ico" aria-hidden="true" /></Button>
      </div>
    {/if}
  {/snippet}
</ServiceHeader>

<style>
  .nav { display: flex; align-items: center; gap: var(--sp-2); }
</style>
