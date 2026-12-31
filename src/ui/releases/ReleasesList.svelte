<!--
  ReleasesList — un titre par ligne, regroupés selon leur prochaine sortie (cette semaine, plus tard, sans date à venir).
    Ma liste : les titres suivis. Un titre retiré reste affiché, estompé, jusqu'à ce qu'on quitte la vue : le marque-page
               permet de le reprendre.
    Un clic ouvre la fiche de la prochaine sortie, sinon de la dernière ; hors calendrier, la page AniList ou TMDB.
    `search` : les titres trouvés par la recherche (`releases.found`), suivis ou non ; un titre masqué le dit et se réaffiche là.
    Clic droit sur un titre : ReleaseMenu.
-->
<script lang="ts">
  import { Button, EmptyState } from "#components/base";
  import { openReleasePage } from "#lib/actions/openReleasePage";
  import { releases } from "#lib/stores/app/releases.svelte";
  import { releaseSheet } from "#lib/stores/app/releaseSheet.svelte";
  import { CURRENT_WEEK, SOURCE_LABEL, formatDay, formatWhen, fullDetail, groupFollowed, platformsOf, type FollowedRow, type Release } from "#lib/stores/app/releasesModel";
  import { menuPoint } from "#components/menus/menuPoint";
  import ReleaseMenu, { type ReleaseMenuTarget } from "./ReleaseMenu.svelte";
  import FollowButton from "./FollowButton.svelte";
  import ReleasePoster from "./ReleasePoster.svelte";

  let { search = false }: { search?: boolean } = $props();

  /** Titres suivis à l'ouverture de la vue. */
  const opened = releases.followed;
  // Version à jour de chaque titre (nouvelle affiche, nouveau nom), sinon celle de l'ouverture s'il vient d'être retiré.
  const titles = $derived(search ? releases.found : opened.filter((t) => !releases.isHidden(t.id)).map((t) => releases.followed.find((f) => f.id === t.id) ?? t));
  const groups = $derived(groupFollowed(titles, releases.period, releases.today, releases.weeks[CURRENT_WEEK]!.at(-1)!, search ? "Déjà sortis" : undefined));

  const sheetOf = ({ next, title }: FollowedRow) => next ?? releases.period.filter((r) => r.id === title.id).sort((a, b) => a.day.localeCompare(b.day)).at(-1);
  function open(row: FollowedRow) {
    const release = sheetOf(row);
    if (release) releaseSheet.open(release, groups.flatMap((g) => g.rows.flatMap((other) => sheetOf(other) ?? [])));
    else void openReleasePage(row.title);
  }

  let menu = $state<ReleaseMenuTarget | null>(null);
  function openMenu(e: MouseEvent, row: FollowedRow) {
    e.preventDefault();
    menu = { ...menuPoint(e), release: row.title, view: () => open(row) };
  }
</script>

{#snippet when(r: Release)}
  <span class="ml-main" class:ml-main--today={r.day === releases.today}>{formatWhen(r, releases.today)}</span>
  {#if r.source !== "movies"}<span class="ml-sub">{fullDetail(r)}</span>{/if}
{/snippet}

<ReleaseMenu {menu} onclose={() => (menu = null)} />

{#if groups.length > 0}
  <div class="ml">
    <div class="ml-cols ml-head" aria-hidden="true"><span class="ml-first">Titre</span><span>Prochaine sortie</span><span>Ensuite</span><span>Plateforme</span></div>
    {#each groups as g (g.id)}
      <section aria-labelledby="ml-{g.id}">
        <h2 class="ml-group" id="ml-{g.id}">{g.label}</h2>
        <ul class="ml-rows">
          {#each g.rows as row (row.title.id)}
            {@const { title, next, then, last, ended } = row}
            <li class="ml-cols ml-row" class:ml-row--off={!search && !releases.isFollowed(title.id)}>
              <ReleasePoster title={title.title} poster={title.poster} />
              <div class="ml-cell">
                <Button variant="bare" class="ml-title" title={title.title} onclick={() => open(row)} oncontextmenu={(e: MouseEvent) => openMenu(e, row)}>{title.title}</Button>
                <span class="ml-sub">{SOURCE_LABEL[title.source]}</span>
              </div>
              <div class="ml-cell">
                {#if next}{@render when(next)}{:else}
                  <span class="ml-main">Pas de date</span>
                  {#if last}<span class="ml-sub">Dernière sortie le {formatDay(last)}{ended ? ", fin de saison" : ""}</span>{/if}
                {/if}
              </div>
              <div class="ml-cell">{#if then}{@render when(then)}{/if}</div>
              {#if releases.isHidden(title.id)}
                <Button size="sm" class="ml-hidden" aria-label="{title.title} est masqué, réafficher" onclick={() => releases.showTitle(title.id)}>Masqué, réafficher</Button>
              {:else}
                <div class="ml-cell"><span class="ml-sub" title={title.platforms.join(", ")}>{platformsOf(title).join(", ")}</span></div>
                <FollowButton id={title.id} title={title.title} known={title} />
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  </div>
{:else if search}
  <EmptyState
    variant="zone" title="Aucun titre trouvé"
    description="La recherche couvre les sorties du {formatDay(releases.weeks[0]![0]!)} au {formatDay(releases.weeks.at(-1)!.at(-1)!)}."
    action={{ label: "Effacer la recherche", onClick: () => (releases.query = "") }}
  />
{:else}
  <EmptyState
    variant="zone" title="Aucun titre suivi"
    description="Dans la semaine, cliquez sur le marque-page d'une sortie pour la suivre."
    action={{ label: "Voir la semaine", onClick: () => releases.showWeek(CURRENT_WEEK) }}
  />
{/if}

<style>
  .ml { --poster-w: 32px; --poster-h: 48px; overflow-y: auto; }
  .ml-cols {
    display: grid; align-items: center; column-gap: var(--sp-5); padding: 0 var(--sp-6);
    grid-template-columns: var(--poster-w) minmax(0, 1.5fr) minmax(0, 1.2fr) minmax(0, 1.2fr) minmax(0, 0.9fr) var(--ctl-h-sm);
  }
  .ml-head {
    position: sticky; top: 0; z-index: 1; height: var(--head-h);
    font-size: var(--fs-xs); color: var(--color-subtext); background: var(--head-bg); box-shadow: var(--sh-head);
  }
  .ml-first { grid-column: 1 / 3; }
  .ml-group { margin: 0; padding: var(--sp-6) var(--sp-6) var(--sp-3); font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .ml-rows { margin: 0; padding: 0; list-style: none; }
  .ml-row { padding-block: var(--sp-3); border-bottom: 1px solid var(--color-border); }
  .ml-row:hover { background: var(--row-hover); }

  .ml-cell { min-width: 0; display: flex; flex-direction: column; align-items: flex-start; line-height: 1.35; }
  /* À la place de la plateforme et du marque-page. */
  .ml-row > :global(.btn.ml-hidden) { grid-column: 5 / 7; justify-self: end; }
  .ml-main, .ml-sub, .ml-cell :global(.btn-bare.ml-title) { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ml-main { font-size: var(--fs-sm); color: var(--color-text); }
  .ml-main--today { font-weight: 600; }
  .ml-sub { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ml-cell :global(.btn-bare.ml-title) { border-radius: var(--r-ctl); font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .ml-cell :global(.btn-bare.ml-title:hover) { text-decoration: underline; }
  /* Retiré : le marque-page garde son contraste, c'est lui qui permet de revenir en arrière. */
  .ml-row--off > :global(:not(.follow)) { opacity: 0.5; }
</style>
