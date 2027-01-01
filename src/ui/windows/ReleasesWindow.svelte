<!--
  ReleasesWindow — espace « Sorties » : une semaine de sorties en streaming, une colonne par jour.
  Chaque sortie : affiche (monogramme en repli), étiquette « Début » ou « Fin » de saison, titre, épisode et heure, plateforme ; un clic ouvre sa fiche (ReleaseSheet).
  Marque-page : au survol ou au focus, toujours visible sur un titre suivi, qui garde sa place dans la journée.
  Clic droit : fiche, suivi et masquage (ReleaseMenu).
  « Ma liste », les résultats de la recherche (ReleasesList) et « Masqués » (ReleasesHidden) prennent la place de la semaine, selon `releases.shown`.
  Semaine affichée et navigation : ReleasesHead. Filtres et sources : ReleasesNav (posée par SpaceView). Données : store `releases`.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { Button, EmptyState } from "#components/base";
  import FollowButton from "#components/releases/FollowButton.svelte";
  import ReleaseMenu, { type ReleaseMenuTarget } from "#components/releases/ReleaseMenu.svelte";
  import ReleasePoster from "#components/releases/ReleasePoster.svelte";
  import ReleaseSheet from "#components/releases/ReleaseSheet.svelte";
  import ReleasesHead from "#components/releases/ReleasesHead.svelte";
  import ReleasesHidden from "#components/releases/ReleasesHidden.svelte";
  import ReleasesList from "#components/releases/ReleasesList.svelte";
  import { menuPoint } from "#components/menus/menuPoint";
  import { releases, RELEASES_RETRY_MS } from "#lib/stores/app/releases.svelte";
  import { releaseSheet } from "#lib/stores/app/releaseSheet.svelte";
  import { formatColumn, formatDay, formatWeekday, fullDetail, markLabel, releaseKey, shortDetail, type Release } from "#lib/stores/app/releasesModel";

  let scrollEl = $state<HTMLElement | null>(null);
  let menu = $state<ReleaseMenuTarget | null>(null);
  function openMenu(e: MouseEvent, r: Release) {
    e.preventDefault();
    menu = { ...menuPoint(e), release: r, view: () => releaseSheet.open(r) };
  }

  // Espace affiché : liste relue si elle date, et « aujourd'hui » qui avance si l'app reste ouverte la nuit.
  onMount(() => {
    void releases.refresh();
    const timer = setInterval(() => void releases.refresh(), RELEASES_RETRY_MS);
    return () => { clearInterval(timer); releaseSheet.close(); };
  });

  // Autre semaine ou autre filtre : on repart du haut.
  $effect(() => {
    void [releases.week, releases.source, releases.platform, releases.mark];
    scrollEl?.scrollTo({ top: 0 });
  });

  const details = (r: Release) => [r.title, fullDetail(r), r.platforms.join(", ")].filter(Boolean).join("\n");
</script>

{#if releaseSheet.current}<ReleaseSheet release={releaseSheet.current} />{/if}
<ReleaseMenu {menu} onclose={() => (menu = null)} />

<div class="rw">
<ReleasesHead />
<div class="rw-body">
{#if releases.loaded && releases.shown === "search"}
  <ReleasesList search />
{:else if releases.loaded && releases.shown === "list"}
  <ReleasesList />
{:else if releases.loaded && releases.shown === "hidden"}
  <ReleasesHidden />
{:else if releases.loaded && releases.period.length > 0}
  <div class="rl" bind:this={scrollEl}>
    <div class="rl-grid">
      {#each releases.days as day (day)}
        {@const today = day === releases.today}
        {@const list = releases.byDay.get(day) ?? []}
        <section class="rl-day" class:rl-day--today={today} aria-label="{formatWeekday(day)} {formatDay(day)}">
          <h2 class="rl-head"><span>{today ? "Aujourd'hui" : formatColumn(day)}</span>{#if list.length > 0}<span class="rl-count">{list.length}</span>{/if}</h2>
          <ul class="rl-list">
            {#each list as r (releaseKey(r))}
              <li class="rl-card" class:rl-card--on={releases.isFollowed(r.id)}>
                <Button variant="bare" class="rl-item" title={details(r)} onclick={() => releaseSheet.open(r)} oncontextmenu={(e: MouseEvent) => openMenu(e, r)}>
                  <ReleasePoster title={r.title} poster={r.poster} mark={markLabel(r)} />
                  <span class="rl-text">
                    <span class="rl-title">{r.title}</span>
                    <span>{shortDetail(r)}</span>
                    <span class="rl-platforms">{r.platforms.join(", ")}</span>
                  </span>
                </Button>
                <FollowButton id={r.id} title={r.title} />
              </li>
            {:else}
              <li class="rl-none">Aucune sortie</li>
            {/each}
          </ul>
        </section>
      {/each}
    </div>
  </div>
{:else if releases.loading}
  <EmptyState variant="zone" title="Lecture du calendrier…" busy delay={200} />
{:else if releases.failed}
  <EmptyState
    variant="zone" title="Calendrier indisponible"
    description="Vérifiez la connexion à Internet, puis réessayez."
    action={{ label: "Réessayer", onClick: () => void releases.refresh(true) }}
  />
{:else}
  <EmptyState
    variant="zone" title="Aucune sortie pour le moment"
    description="Le calendrier est en cours de préparation."
    action={{ label: "Actualiser", onClick: () => void releases.refresh(true) }}
  />
{/if}
</div>
</div>

<style>
  .rw { display: flex; flex-direction: column; }
  .rw-body { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; border-top: 1px solid var(--color-border); }
  .rw-body > :global(*) { flex: 1 1 0; min-height: 0; min-width: 0; }
  .rl { --poster-w: 44px; --poster-h: 66px; overflow-y: auto; container: releases / inline-size; }
  .rl-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); min-height: 100%; }
  .rl-day { min-width: 0; border-left: 1px solid var(--color-border); }
  .rl-day:first-child { border-left: 0; }
  .rl-day--today { background: var(--color-layer-1); }

  /* Bandeau de tête : même recette que l'en-tête de colonnes de la file. */
  .rl-head {
    position: sticky; top: 0; z-index: 1; display: flex; align-items: center; justify-content: space-between;
    height: var(--head-h); margin: 0; padding: 0 var(--sp-4);
    font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); background: var(--head-bg); box-shadow: var(--sh-head);
  }
  .rl-day--today .rl-head { font-weight: 600; color: var(--color-text); border-bottom: 2px solid var(--color-accent); box-shadow: none; }
  .rl-count { font-weight: 400; font-variant-numeric: tabular-nums; color: var(--color-subtext2); }

  .rl-list { margin: 0; padding: var(--sp-2); list-style: none; }
  .rl-list :global(.btn-bare.rl-item) { display: flex; align-items: flex-start; gap: var(--sp-4); width: 100%; padding: var(--sp-2); border-radius: var(--r-ctl); }
  .rl-list :global(.btn-bare.rl-item:hover) { background: var(--hover-veil); }
  .rl-list :global(.btn-bare.rl-item:active) { background: var(--press-veil); }
  .rl-card { position: relative; border-radius: var(--r-ctl); }
  .rl-card + .rl-card { margin-top: var(--sp-1); }
  .rl-card--on { background: var(--row-selected); }
  .rl-card--on .rl-title { font-weight: 600; }
  .rl-card > :global(.btn-bare.follow) { position: absolute; right: var(--sp-1); bottom: var(--sp-1); opacity: 0; }
  .rl-card:hover > :global(.btn-bare.follow), .rl-card > :global(.btn-bare.follow:focus-visible), .rl-card--on > :global(.btn-bare.follow) { opacity: 1; }
  /* Place du marque-page, réservée seulement quand il se voit. */
  .rl-card--on .rl-platforms, .rl-card:hover .rl-platforms, .rl-card:focus-within .rl-platforms { padding-right: var(--sp-7); }
  .rl-text { min-width: 0; display: flex; flex-direction: column; font-size: var(--fs-xs); line-height: 1.35; color: var(--color-subtext); }
  .rl-title {
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden;
    overflow-wrap: break-word; font-size: var(--fs-sm); line-height: 1.3; color: var(--color-text);
  }
  .rl-platforms { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rl-none { padding: var(--sp-4) var(--sp-2); font-size: var(--fs-xs); color: var(--color-subtext2); }

  /* Fenêtre étroite : affiches réduites, les titres gardent leur place. */
  @container releases (max-width: 1000px) {
    .rl-grid { --poster-w: 32px; --poster-h: 48px; }
    .rl-list :global(.btn-bare.rl-item) { gap: var(--sp-3); }
  }
</style>
