<!-- ReleasesHidden — vue « Masqués » de l'espace « Sorties » : titres et plateformes masqués, chacun avec « Réafficher ». -->
<script lang="ts">
  import { Button } from "#components/base";
  import { releases } from "#lib/stores/app/releases.svelte";
  import { SOURCE_LABEL, VOD, formatWhen, platformsOf } from "#lib/stores/app/releasesModel";
  import ReleasePoster from "./ReleasePoster.svelte";

  const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

  const titles = $derived(releases.hidden.titles.map((title) => ({
    title, next: releases.period.filter((r) => r.id === title.id && r.day >= releases.today).sort((a, b) => a.day.localeCompare(b.day))[0],
  })).sort((a, b) => a.title.title.localeCompare(b.title.title, "fr")));

  const shown = $derived(new Set(releases.all));
  const platforms = $derived(releases.hidden.platforms.map((name) => ({
    name, count: releases.period.filter((r) => !shown.has(r) && !releases.isHidden(r.id) && platformsOf(r).includes(name)).length,
  })).sort((a, b) => a.name.localeCompare(b.name, "fr")));
</script>

<div class="mh">
  {#if titles.length > 0}
    <section aria-labelledby="mh-titles">
      <h2 class="mh-group" id="mh-titles">Titres</h2>
      <ul class="mh-rows">
        {#each titles as { title, next } (title.id)}
          <li class="mh-row">
            <ReleasePoster title={title.title} poster={title.poster} />
            <div class="mh-cell"><span class="mh-main" title={title.title}>{title.title}</span><span>{SOURCE_LABEL[title.source]}</span></div>
            <div class="mh-cell">{next ? `Prochaine sortie : ${lower(formatWhen(next, releases.today))}` : "Pas de date à venir"}</div>
            <Button size="sm" aria-label="Réafficher {title.title}" onclick={() => releases.showTitle(title.id)}>Réafficher</Button>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
  {#if platforms.length > 0}
    <section aria-labelledby="mh-platforms">
      <h2 class="mh-group" id="mh-platforms">Plateformes</h2>
      <ul class="mh-rows">
        {#each platforms as { name, count } (name)}
          {@const label = name === VOD ? "Films en VOD, sans plateforme" : name}
          <li class="mh-row mh-row--platform">
            <div class="mh-cell">
              <span class="mh-main">{label}</span>
              <span>{count === 0 ? "Aucune sortie masquée" : `${count} sortie${count > 1 ? "s" : ""} masquée${count > 1 ? "s" : ""}`} sur les 5 semaines</span>
            </div>
            <Button size="sm" aria-label="Réafficher {label}" onclick={() => releases.showPlatform(name)}>Réafficher</Button>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

<style>
  .mh { --poster-w: 32px; --poster-h: 48px; overflow-y: auto; }
  .mh-group { margin: 0; padding: var(--sp-6) var(--sp-6) var(--sp-3); font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .mh-rows { margin: 0; padding: 0; list-style: none; }
  .mh-row {
    display: grid; grid-template-columns: var(--poster-w) minmax(0, 1fr) minmax(0, 1fr) auto; align-items: center; column-gap: var(--sp-5);
    padding: var(--sp-3) var(--sp-6); border-bottom: 1px solid var(--color-border);
  }
  .mh-row--platform { grid-template-columns: minmax(0, 1fr) auto; }
  .mh-row:hover { background: var(--row-hover); }
  .mh-cell { min-width: 0; display: flex; flex-direction: column; font-size: var(--fs-xs); line-height: 1.35; color: var(--color-subtext); }
  .mh-main { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
</style>
