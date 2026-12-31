<!--
  ReleasesNav — colonne de l'espace « Sorties » (dans SpaceView, à la place de la liste des sections).
    Recherche : titre dans les cinq semaines, sans tenir compte des filtres. Les résultats remplacent la vue affichée, qui
               revient dès que le champ est vide ; choisir une semaine, une liste ou un filtre efface la recherche.
    Semaines : les cinq semaines du calendrier, un bouton par semaine. Teinte d'un jour = nombre de sorties (filtres compris) ;
               aujourd'hui est cerné, un point signale un titre suivi, la semaine affichée porte le liseré des sections.
    Ma liste : ouvre la liste des titres suivis à la place de la semaine ; semaine ou filtre y ramènent.
    Masqués  : titres et plateformes masqués ; l'entrée n'existe que s'il y en a.
    Filtres  : type d'œuvre, débuts ou fins de saison, plateforme (un second clic retire ces deux-là). Chaque compteur tient
               compte des autres filtres. Clic droit sur une plateforme : la masquer.
    Pied     : date de lecture et sources. ⚠️ La mention JustWatch est exigée par TMDB : ne pas la retirer.
  Entrées `.sp-item` : habillage de la navigation des espaces (SpaceView).
-->
<script lang="ts">
  import { Bookmark, EyeOff } from "@lucide/svelte";
  import { Button, SearchField } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import { releases } from "#lib/stores/app/releases.svelte";
  import ReleaseMenu, { type ReleaseMenuTarget } from "./ReleaseMenu.svelte";
  import {
    MARK_FILTERS, SOURCE_FILTERS, countLabel, dayNumber, dayTint, formatDay, formatUpdated, formatWeekday, matchesFilter, platformCounts,
  } from "#lib/stores/app/releasesModel";

  let menu = $state<ReleaseMenuTarget | null>(null);
  function openMenu(e: MouseEvent, platform: string) {
    e.preventDefault();
    menu = { ...menuPoint(e), platform };
  }

  const max = $derived(Math.max(0, ...releases.weeks.flat().map((d) => releases.count(d))));
  const sources = $derived(SOURCE_FILTERS.map((s) => ({
    ...s, count: releases.all.filter((r) => matchesFilter(r, { source: s.id, platform: releases.platform, mark: releases.mark })).length,
  })));
  const marks = $derived(MARK_FILTERS.map((m) => ({
    ...m, count: releases.all.filter((r) => matchesFilter(r, { source: releases.source, platform: releases.platform, mark: m.id })).length,
  })));
  const platforms = $derived(platformCounts(releases.all, releases));

  const week = $derived(releases.shown === "week");
  const list = $derived(releases.shown === "list");
  const hidden = $derived(releases.shown === "hidden");
  const dayLabel = (day: string) => {
    const mine = releases.followedByDay.get(day)?.length ?? 0;
    return `${formatWeekday(day)} ${formatDay(day)} : ${countLabel(releases.count(day)).toLowerCase()}${mine ? `, ${mine} de ma liste` : ""}`;
  };
  const weekLabel = (days: readonly string[]) =>
    `Du ${formatDay(days[0]!)} au ${formatDay(days.at(-1)!)}, ${countLabel(days.reduce((n, d) => n + releases.count(d), 0)).toLowerCase()}`;
</script>

{#snippet filter(label: string, count: number, on: boolean, pick: () => void, oncontextmenu?: (e: MouseEvent) => void)}
  <Button variant="ghost" class="sp-item {on ? 'sp-item--on' : ''}" aria-pressed={on} onclick={pick} {oncontextmenu}>
    <span class="rn-label">{label}</span><span class="rn-count" class:rn-count--on={on}>{count}</span>
  </Button>
{/snippet}

<ReleaseMenu {menu} onclose={() => (menu = null)} />

<div class="rn-search">
  <SearchField hotkey bind:value={releases.query} placeholder="Rechercher un titre" label="Rechercher un titre dans les sorties" />
</div>

<div class="rn">
  <div class="rn-weeks" role="group" aria-label="Semaines">
    <div class="rn-row rn-row--head" aria-hidden="true">{#each ["L", "M", "M", "J", "V", "S", "D"] as d, i (i)}<span>{d}</span>{/each}</div>
    {#each releases.weeks as days, w (days[0])}
      <Button
        variant="bare"
        class="rn-week {week && w === releases.week ? 'rn-week--on' : ''}"
        aria-label={weekLabel(days)}
        aria-pressed={week && w === releases.week}
        onclick={() => releases.showWeek(w)}
      >
        <span class="rn-row">
          {#each days as day (day)}
            <span
              class="rn-day"
              class:rn-day--today={day === releases.today}
              class:rn-day--mine={releases.followedByDay.has(day)}
              style:--tint="{dayTint(releases.count(day), max)}%"
              title={dayLabel(day)}
            >{dayNumber(day)}</span>
          {/each}
        </span>
      </Button>
    {/each}
  </div>

  <div class="rn-mine">
    <Button variant="ghost" class="sp-item {list ? 'sp-item--on' : ''}" aria-pressed={list} onclick={() => releases.showList()}>
      <Bookmark class="ico-sm" fill={list ? "currentColor" : "none"} aria-hidden="true" />
      <span class="rn-label">Ma liste</span><span class="rn-count" class:rn-count--on={list}>{releases.followed.length}</span>
    </Button>
    {#if releases.hiddenCount > 0}
      <Button variant="ghost" class="sp-item {hidden ? 'sp-item--on' : ''}" aria-pressed={hidden} onclick={() => releases.showHidden()}>
        <EyeOff class="ico-sm" aria-hidden="true" />
        <span class="rn-label">Masqués</span><span class="rn-count" class:rn-count--on={hidden}>{releases.hiddenCount}</span>
      </Button>
    {/if}
  </div>

  <div class="rn-group" role="group" aria-label="Type d'œuvre">
    {#each sources as s (s.id)}{@render filter(s.label, s.count, week && releases.source === s.id, () => releases.showSource(s.id))}{/each}
  </div>

  <span class="sp-nav-cap" id="rn-marks">Débuts et fins de saison</span>
  <div class="rn-group" role="group" aria-labelledby="rn-marks">
    {#each marks as m (m.id)}{@render filter(m.label, m.count, week && releases.mark === m.id, () => releases.toggleMark(m.id))}{/each}
  </div>

  {#if platforms.length > 0}
    <span class="sp-nav-cap" id="rn-platforms">Plateformes</span>
    <div class="rn-group" role="group" aria-labelledby="rn-platforms">
      {#each platforms as p (p.name)}{@render filter(p.name, p.count, week && releases.platform === p.name, () => releases.togglePlatform(p.name), (e) => openMenu(e, p.name))}{/each}
    </div>
  {/if}
</div>

<footer class="rn-foot">
  {#if releases.failed && releases.loaded}
    <span role="status">Actualisation impossible.</span>
    <Button variant="ghost" size="sm" class="rn-retry" busy={releases.loading} onclick={() => void releases.refresh(true)}>Réessayer</Button>
  {:else if releases.updatedAt !== null}
    <span>Mis à jour {formatUpdated(releases.updatedAt, releases.now)}</span>
  {/if}
  <span>Données : AniList, TMDB et JustWatch</span>
</footer>

<style>
  .rn-search { flex: none; padding: 0 var(--sp-4) var(--sp-4); }
  .rn { flex: 1 1 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; padding: 0 var(--sp-4) var(--sp-4); }
  .rn-group { display: flex; flex-direction: column; gap: var(--sp-1); }

  .rn-weeks { flex: none; display: flex; flex-direction: column; gap: var(--sp-1); padding-bottom: var(--sp-5); }
  .rn-row { display: grid; grid-template-columns: repeat(7, 1fr); gap: var(--sp-1); }
  .rn-row--head { padding: 0 var(--sp-1) var(--sp-1) var(--sp-3); font-size: var(--fs-2xs); text-align: center; color: var(--color-subtext2); }
  .rn-weeks :global(.btn-bare.rn-week) { position: relative; display: block; width: 100%; padding: var(--sp-1) var(--sp-1) var(--sp-1) var(--sp-3); border-radius: var(--r-ctl); }
  .rn-weeks :global(.btn-bare.rn-week:hover) { background: var(--hover-veil); }
  .rn-weeks :global(.btn-bare.rn-week:active) { background: var(--press-veil); }
  .rn-weeks :global(.btn-bare.rn-week--on),
  .rn-weeks :global(.btn-bare.rn-week--on:hover) { background: var(--pressed-veil); }
  /* Même liseré que la section affichée d'un espace. */
  .rn-weeks :global(.btn-bare.rn-week--on::before) {
    content: ""; position: absolute; left: 0; top: var(--sp-3); bottom: var(--sp-3); width: 3px; border-radius: 2px; background: var(--color-accent);
  }
  .rn-day {
    position: relative; display: grid; place-items: center; height: var(--ctl-h-sm); border-radius: var(--r-ctl);
    font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-text);
    background: color-mix(in srgb, var(--color-accent-fill) var(--tint), var(--color-layer-1));
  }
  .rn-day--today { font-weight: 600; box-shadow: var(--sh-cell-sel); }
  .rn-day--mine::after {
    content: ""; position: absolute; bottom: var(--sp-1); left: calc(50% - var(--sp-1)); width: var(--sp-2); height: var(--sp-2);
    border-radius: 50%; background: var(--color-text);
  }

  .rn-mine { flex: none; display: flex; flex-direction: column; gap: var(--sp-1); padding-bottom: var(--sp-4); margin-bottom: var(--sp-4); border-bottom: 1px solid var(--color-border); }

  .rn-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .rn-count { margin-left: auto; font-size: var(--fs-xs); font-weight: 400; font-variant-numeric: tabular-nums; color: var(--color-subtext2); }
  /* Sur le fond de sélection, subtext2 passe sous 4,5:1 avec certains thèmes. */
  .rn-count--on { color: var(--color-subtext); }

  /* Titre de groupe : même recette que les familles des Paramètres (SpaceView, `.sp-nav-cap`). */
  .sp-nav-cap { flex: none; padding: var(--sp-5) var(--sp-4) var(--sp-2); font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }

  .rn-foot {
    flex: none; display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-1);
    padding: var(--sp-4) var(--sp-6); border-top: 1px solid var(--color-border);
    font-size: var(--fs-2xs); line-height: 1.4; color: var(--color-subtext2);
  }
  .rn-foot :global(.btn.rn-retry) { margin-left: calc(var(--sp-4) * -1); }
</style>
