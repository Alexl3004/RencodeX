<!--
  ReleaseSheet — fiche d'une sortie, en fenêtre modale : bandeau, affiche, épisode et résumé à gauche, détails à droite.
  Ce que le calendrier sait déjà (titre, date, plateforme) s'affiche tout de suite ; le reste arrive ensuite.
  ‹ › et les flèches passent à la sortie voisine. Données : store `releaseSheet`.
-->
<script lang="ts">
  import { Bookmark, ChevronLeft, ChevronRight, ExternalLink, Eye, EyeOff, Play } from "@lucide/svelte";
  import { Button, Modal } from "#components/base";
  import { fadeIn } from "#lib/actions/fadeIn";
  import { openReleasePage, openTrailer } from "#lib/actions/openReleasePage";
  import { releases } from "#lib/stores/app/releases.svelte";
  import { releaseSheet as sheet } from "#lib/stores/app/releaseSheet.svelte";
  import { detailRows, formatFacts, noEpisodeOverview } from "#lib/stores/app/releaseSheetModel";
  import { SOURCE_LABEL, formatColumn, formatDay, formatWhen, markLabel, markSentence, releaseKey, shortDetail, type Release } from "#lib/stores/app/releasesModel";
  import ReleasePoster from "./ReleasePoster.svelte";

  let { release: r }: { release: Release } = $props();

  const ABOUT = { anime: "L'anime", series: "La série", movies: "Le film" } as const;

  let scrollEl = $state<HTMLElement | null>(null);
  /** Images qui ne se chargent pas : la mise en page se fait sans elles. */
  let broken = $state.raw<string[]>([]);
  const usable = (url: string | null | undefined) => (url && !broken.includes(url) ? url : null);
  const drop = (url: string) => (broken = [...broken, url]);

  const d = $derived(sheet.details);
  const english = $derived(d?.overviewFrom === "anilist");
  const banner = $derived(usable(d?.banner));
  const still = $derived(usable(d?.episode?.still));
  const pending = $derived(!d && !sheet.failed);
  const on = $derived(releases.isFollowed(r.id));
  const when = $derived(formatWhen(r, releases.today));
  /** L'heure d'AniList est celle de la première diffusion, pas de la mise en ligne en France. */
  const aired = $derived(r.ts === undefined ? when : `${when}, heure de la diffusion d'origine`);
  const season = $derived(markSentence(r, releases.today));
  const platforms = $derived(r.platforms.join(", ") || "sortie numérique (VOD)");
  const rows = $derived(d ? detailRows(r, d) : []);
  const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

  // Autre fiche : on repart du haut.
  $effect(() => {
    void releaseKey(r);
    scrollEl?.scrollTo({ top: 0 });
  });

  function toggleHidden() {
    if (releases.isHidden(r.id)) { releases.showTitle(r.id); return; }
    releases.hideTitle(r.id);
    sheet.close(); // « Annuler » est dans la barre de tête, derrière la fiche
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.defaultPrevented || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    sheet.step(e.key === "ArrowLeft" ? -1 : 1);
  }
</script>

<svelte:window {onkeydown} />

{#snippet nav()}
  <div class="rs-nav">
    <Button variant="ghost" size="sm" aria-label="Sortie précédente" title="Sortie précédente (←)" disabled={sheet.index <= 0} onclick={() => sheet.step(-1)}>
      <ChevronLeft class="ico" aria-hidden="true" />
    </Button>
    {#if sheet.index >= 0}<span>{sheet.index + 1} / {sheet.siblings.length}</span>{/if}
    <Button variant="ghost" size="sm" aria-label="Sortie suivante" title="Sortie suivante (→)" disabled={sheet.index < 0 || sheet.index >= sheet.siblings.length - 1} onclick={() => sheet.step(1)}>
      <ChevronRight class="ico" aria-hidden="true" />
    </Button>
  </div>
{/snippet}

<Modal title={SOURCE_LABEL[r.source]} width={880} height={720} dim flush headerActions={nav} onclose={() => sheet.close()}>
  <div class="rs" bind:this={scrollEl}>
    {#if banner}
      <img class="rs-banner" use:fadeIn src={banner} alt="" draggable="false" referrerpolicy="no-referrer" onerror={() => drop(banner)} />
    {:else if pending}
      <div class="rs-banner"></div>
    {/if}

    <header class="rs-head" class:rs-head--over={banner || pending}>
      <div class="rs-poster"><ReleasePoster title={r.title} poster={d?.poster ?? r.poster} /></div>
      <div class="rs-id">
        <h2 class="rs-title" aria-live="polite">{r.title}</h2>
        <p>{(d && formatFacts(d)) || "\u00a0"}</p>
        <p>{r.source === "movies" ? `${when}, ${platforms}` : platforms}</p>
        <div class="rs-actions">
          <Button variant={on ? "default" : "primary"} aria-pressed={on} onclick={() => releases.toggleFollow(r.id)}>
            <Bookmark class="ico-sm" fill={on ? "currentColor" : "none"} aria-hidden="true" />{on ? "Suivi" : "Suivre"}
          </Button>
          {#if d?.trailer}
            {@const trailer = d.trailer}
            <Button onclick={() => void openTrailer(trailer)}><Play class="ico-sm" aria-hidden="true" />Bande-annonce</Button>
          {/if}
          <Button onclick={() => void openReleasePage(r)}><ExternalLink class="ico-sm" aria-hidden="true" />Voir sur {r.source === "anime" ? "AniList" : "TMDB"}</Button>
          <Button title={releases.isHidden(r.id) ? undefined : "Ne plus afficher ce titre dans le Calendrier"} onclick={toggleHidden}>
            {#if releases.isHidden(r.id)}<Eye class="ico-sm" aria-hidden="true" />Réafficher{:else}<EyeOff class="ico-sm" aria-hidden="true" />Masquer{/if}
          </Button>
        </div>
      </div>
    </header>

    <div class="rs-cols">
      <div class="rs-main">
        {#if r.source !== "movies"}
          <section>
            <h3>{d?.episode?.name || r.detail}</h3>
            <p class="rs-meta">{d?.episode?.name ? `${r.detail}, ${lower(aired)}` : aired}</p>
            {#if season}<p class="rs-meta rs-season">{season}</p>{/if}
            {#if d}
              <div class:rs-episode={still}>
                {#if still}<img use:fadeIn src={still} alt="" draggable="false" referrerpolicy="no-referrer" onerror={() => drop(still)} />{/if}
                {#if d.episode?.overview}<p class="rs-text">{d.episode.overview}</p>{:else}<p class="rs-none">{noEpisodeOverview(r.detail)}</p>{/if}
              </div>
            {/if}
          </section>
        {/if}
        <section>
          {#if d}
            <h3>{ABOUT[r.source]}</h3>
            {#if r.source === "anime" && d.overview}<p class="rs-meta">{english ? "Résumé en anglais, fourni par AniList" : "Résumé fourni par TMDB"}</p>{/if}
            {#if d.overview}<p class="rs-text" lang={english ? "en" : undefined}>{d.overview}</p>{:else}<p class="rs-none">Pas de résumé pour ce titre.</p>{/if}
          {:else if sheet.failed}
            <h3>Fiche indisponible</h3>
            <p class="rs-none">Vérifiez la connexion à Internet, puis réessayez.</p>
            <div class="rs-retry"><Button onclick={() => sheet.retry()}>Réessayer</Button></div>
          {:else}
            <p class="rs-none" role="status">Lecture de la fiche…</p>
          {/if}
        </section>
      </div>

      <div class="rs-side">
        {#if sheet.episodes.length > 1}
          <section>
            <h3>Dans le calendrier</h3>
            <ul>
              {#each sheet.episodes as e (releaseKey(e))}
                {@const current = e.day === r.day}
                <li>
                  <Button variant="bare" class="rs-ep {current ? 'rs-ep--on' : ''}" aria-current={current || undefined} onclick={() => sheet.showEpisode(e)}>
                    <span class="rs-ep-name" class:rs-ep-name--on={current}>{e.source === "series" ? shortDetail(e) : e.detail}{#if markLabel(e)}<span class="rs-ep-mark">{markLabel(e)}</span>{/if}</span>
                    <span>{e.day === releases.today ? "Aujourd'hui" : `${formatColumn(e.day).split(" ")[0]}. ${formatDay(e.day)}`}</span>
                  </Button>
                </li>
              {/each}
            </ul>
          </section>
        {/if}
        {#if rows.length > 0}
          <dl>
            {#each rows as row (row.label)}<div><dt>{row.label}</dt><dd>{row.value}</dd></div>{/each}
          </dl>
        {/if}
      </div>
    </div>
  </div>
</Modal>

<style>
  .rs { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; user-select: text; }
  .rs h2, .rs h3, .rs p, .rs ul, .rs dl, .rs dd { margin: 0; padding: 0; }

  .rs-nav { display: flex; align-items: center; gap: var(--sp-1); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }

  /* Image cadrée vers le haut : c'est là que sont les visages. */
  .rs-banner { flex: none; display: block; width: 100%; height: 220px; object-fit: cover; object-position: 50% 10%; background: var(--win-footer-bg); }

  .rs-head { flex: none; display: flex; gap: var(--sp-6); padding: var(--sp-6) var(--sp-7) var(--sp-7); }
  .rs-poster { --poster-w: 140px; --poster-h: 210px; position: relative; flex: none; align-self: flex-end; border-radius: var(--r-card); }
  .rs-poster > :global(.rp) { border-radius: var(--r-card); font-size: var(--fs-display); }
  /* À cheval sur le bandeau, détachée par un liseré de la couleur de la fenêtre. */
  .rs-head--over .rs-poster { margin-top: -96px; outline: 4px solid var(--win-bg); }
  .rs-id { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--color-subtext); }
  .rs-title {
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere;
    font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.3; color: var(--color-text);
  }
  .rs-actions { display: flex; flex-wrap: wrap; gap: var(--sp-4); margin-top: auto; padding-top: var(--sp-4); user-select: none; }

  .rs-cols { flex: 1 0 auto; display: grid; grid-template-columns: minmax(0, 1fr) 264px; border-top: 1px solid var(--color-border); }
  .rs-main, .rs-side { display: flex; flex-direction: column; gap: var(--sp-7); padding: var(--sp-7); }
  .rs-side { background: var(--win-footer-bg); border-left: 1px solid var(--color-border); }
  .rs-main h3 { font-size: var(--fs-subtitle); font-weight: 600; line-height: 1.35; color: var(--color-text); }
  .rs-side h3 { padding-bottom: var(--sp-3); font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .rs-meta { font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .rs-season { color: var(--color-text); }
  .rs .rs-text { margin-top: var(--sp-4); font-size: var(--fs-body-lg); line-height: 1.5; white-space: pre-line; color: var(--color-text); }
  .rs .rs-none { margin-top: var(--sp-4); font-size: var(--fs-sm); color: var(--color-subtext); }
  .rs-retry { margin-top: var(--sp-5); }
  .rs-episode { display: grid; grid-template-columns: 216px minmax(0, 1fr); gap: var(--sp-6); margin-top: var(--sp-5); }
  .rs-episode img { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: var(--r-card); }
  .rs .rs-episode > p { margin-top: 0; }

  .rs-side ul { list-style: none; }
  .rs-side dl { display: flex; flex-direction: column; gap: var(--sp-5); }
  .rs-side dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .rs-side dd { font-size: var(--fs-sm); line-height: 1.4; color: var(--color-text); }
  /* Le fond déborde de la colonne, le texte reste aligné sur elle. */
  .rs-side :global(.btn-bare.rs-ep) {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4);
    width: calc(100% + 2 * var(--sp-4)); min-height: var(--ctl-h-sm); margin-inline: calc(-1 * var(--sp-4)); padding: var(--sp-1) var(--sp-4);
    border-radius: var(--r-ctl); font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .rs-side :global(.btn-bare.rs-ep:hover) { background: var(--hover-veil); }
  .rs-side :global(.btn-bare.rs-ep:active) { background: var(--press-veil); }
  .rs-side :global(.btn-bare.rs-ep--on) { background: var(--row-selected); }
  .rs-ep-name { color: var(--color-text); }
  .rs-ep-mark { margin-left: var(--sp-3); font-weight: 600; }
  .rs-ep-name--on { font-weight: 600; }
</style>
