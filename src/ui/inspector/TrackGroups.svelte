<!--
  TrackGroups — onglet Pistes, PLUSIEURS fichiers. Les fichiers qui ont les mêmes pistes forment un groupe, lu et réglé en une seule
  liste (TrackLines) : case, étoile, drapeau, langue et titre s'appliquent à tous ses fichiers. Un fichier réglé autrement est nommé
  sur la ligne (« Gardée, sauf dans E05 ») et dans « Voir les fichiers ».
  · Le plus grand groupe est ouvert ; un groupe d'un seul fichier est replié, avec ses langues et ses alertes.
  · Fichier en file, encodé, en analyse : une ligne, jamais modifiable.
  · Sous-titres trouvés à côté des vidéos : une case ajoute à chaque fichier le sien (SubtitleFileLines).
  · Décalage et ordre des pistes : fichier par fichier (« Ouvrir seul »).
  Regroupement, fusion et textes : `trackGroupsModel.ts`. Écritures : `fileTracks.ts`.
-->
<script lang="ts">
  import { ChevronRight } from "@lucide/svelte";
  import { tick, untrack } from "svelte";
  import { Button } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { sortedLangs } from "#lib/stores/naming";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { openSubtitlesSettings } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { subtitleFinder } from "#lib/subtitles/subtitleFinder.svelte";
  import { addedSubRows, sideLeftText, sideSubRows } from "#lib/inspector/subtitleFilesModel";
  import { sideSubs } from "#lib/subtitles/sideSubs.svelte";
  import { fileTracksOf, forEachTrack, setTrackFlag, setTrackIncluded, setTrackLang, setTrackRegion, setTrackTitle, type FileTracks } from "#lib/inspector/fileTracks";
  import type { PisteCardMode, TrackFlag } from "#lib/inspector/pisteCardModel";
  import { trackWarningMessages } from "#lib/inspector/pistesContext";
  import { pisteExtrasOf } from "#lib/inspector/pisteColumns";
  import { aggregateTracks, externalDefaults, type TrackView } from "#lib/inspector/tracksModel";
  import { applyFilterAndSort, emptyFilter, outputSort, type TrackFilter } from "#lib/inspector/tracksFilters";
  import { countSummary, fileAlerts, fileNamer, groupAlerts, groupByTracks, groupTitle, groupsHead, langSummary, lockedText, majority, mergeTracks } from "#lib/inspector/trackGroupsModel";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import SubtitleFileLines from "./SubtitleFileLines.svelte";
  import PisteProps from "./PisteProps.svelte";
  import TrackLines from "./TrackLines.svelte";
  import TracksHead from "./TracksHead.svelte";
  import TracksMenu from "./TracksMenu.svelte";

  let mode = $state<PisteCardMode>("after");
  let filter = $state<TrackFilter>(emptyFilter());
  /** Groupes dont l'état diffère du défaut (ouvert / replié). */
  let toggled = $state<ReadonlySet<string>>(new Set());
  /** Groupes dont la liste des fichiers est affichée. */
  let listed = $state<ReadonlySet<string>>(new Set());
  /** Piste dont les réglages sont ouverts : une seule à la fois, tous groupes confondus. */
  let opened = $state<{ key: string; index: number } | null>(null);
  /** … ou ceux d'un sous-titre venu d'un fichier (SubtitleFileLines). */
  let openedSub = $state<{ key: string; sub: string } | null>(null);
  let rootEl = $state<HTMLElement | null>(null);

  const flip = (set: ReadonlySet<string>, key: string) => {
    const next = new Set(set);
    if (!next.delete(key)) next.add(key);
    return next;
  };

  // Autre sélection : filtre, plis et réglages ouverts repartent de zéro.
  const targetsKey = $derived(inspector.targets.join("\n"));
  let lastKey: string | null = null;
  $effect(() => {
    if (targetsKey === lastKey) return;
    lastKey = targetsKey;
    filter = emptyFilter();
    toggled = new Set();
    listed = new Set();
    opened = null;
    openedSub = null;
    void sideSubs.refresh(untrack(() => inspector.targets));
  });

  const entries = $derived.by(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.flatMap((p) => {
      const f = byPath.get(p);
      return f ? [fileTracksOf(f)] : [];
    });
  });
  const name = $derived(fileNamer(entries.map((e) => e.file)));
  const filtered = $derived(Boolean(filter.kinds?.length || filter.langs?.length || filter.warningsOnly));

  const groups = $derived(groupByTracks(entries).map((g, i) => {
    const merged = mergeTracks(g.entries, mode, name);
    const files = g.entries.map((e) => e.file);
    const sources = g.entries.map((e) => ({ file: e.file, side: g.locked ? [] : sideSubs.of(e.file.path), after: e.views.after, defaults: externalDefaults(e.ctx, e.views.model.subtitle) }));
    const added = sources.map(addedSubRows);
    const side = mode === "before" ? [] : sideSubRows(sources, name);
    // Sous-titres ajoutés : le nombre le plus courant ; les fichiers qui s'en écartent sont « réglés autrement ».
    const { value: external, odd } = majority(files.map((f) => f.external_subs.length));
    if (mode !== "before") for (const i of odd) {
      const n = files[i].external_subs.length;
      merged.exceptions.set(files[i].path, [...(merged.exceptions.get(files[i].path) ?? []), n ? `${n} sous-titre${plural(n)} ajouté${plural(n)}` : "aucun sous-titre ajouté"]);
    }
    const alerts = g.locked || mode === "before" ? [] : groupAlerts(g.entries.map((e) => ({ file: e.file, alerts: fileAlerts(e.ctx, e.views.model, e.views.after) })), name);
    const many = files.length > 1;
    // Un filtre sert à trouver des pistes : tout groupe qui en contient s'ouvre.
    const open = !g.locked && ((filtered || (i === 0 && many)) !== toggled.has(g.key));
    return {
      ...g, merged, files, added, side, aside: sideLeftText(side, files.length), alerts, many, open, external,
      shown: applyFilterAndSort(merged.tracks, filter, outputSort()),
      title: groupTitle(files, name),
      summary: g.locked ? lockedText(files[0].status)
        : open || many ? countSummary(merged.tracks, external, mode)
        : langSummary(merged.tracks, [...added[0], ...side.filter((r) => r.added)].map((r) => r.langLabel)),
    };
  }));
  const visible = $derived(filtered ? groups.filter((g) => !g.locked && g.shown.length > 0) : groups);
  /** Toute la sélection a les mêmes pistes : pas d'en-tête de groupe, la liste se lit comme celle d'un seul fichier. */
  const single = $derived(groups.length === 1 && !groups[0].locked ? groups[0] : null);
  const head = $derived(groupsHead(groups, groups[0]?.merged.tracks ?? [], groups[0]?.external ?? 0, mode, groups[0]?.merged.exceptions.size ?? 0));
  const languages = $derived(sortedLangs(Object.keys(aggregateTracks(entries.flatMap((e) => e.views.after)).byLang)));

  const partial = $derived(
    filtered ? { text: "Liste filtrée", back: "Tout afficher", reset: () => (filter = emptyFilter()) }
    : mode !== "after" ? { text: mode === "before" ? "Pistes des fichiers source" : "Différences avec les sources", back: "Voir les fichiers finaux", reset: () => (mode = "after") }
    : null,
  );

  // ── Réglages : même effet sur chaque fichier du groupe ──
  const setIncluded = (list: readonly FileTracks[], t: TrackView, on: boolean) => forEachTrack(list, t.index, (e, own) => setTrackIncluded(e, own, on));
  const setFlag = (list: readonly FileTracks[], t: TrackView, flag: TrackFlag, on: boolean) => forEachTrack(list, t.index, (e, own) => setTrackFlag(e, own, flag, on));
  const warningsOf = (list: readonly FileTracks[], t: TrackView) => [...new Set(list.flatMap((e) => trackWarningMessages(e.views.model, t)))];

  function toggleTrack(key: string, index: number) {
    opened = opened?.key === key && opened.index === index ? null : { key, index };
    openedSub = null;
  }
  function openSub(key: string, sub: string | null) {
    openedSub = sub ? { key, sub } : null;
    opened = null;
  }
  async function rename(key: string, index: number) {
    opened = { key, index };
    await tick();
    rootEl?.querySelector<HTMLInputElement>(`#piste-${index}-name`)?.select();
  }

  // ── Sous-titres en ligne ──
  const canSearch = $derived(openSubtitlesSettings.enabled && openSubtitlesSettings.configured);
  const searchable = $derived(entries.map((e) => e.file).filter((f) => f.status !== "pending" && f.status !== "analysing"));
  function searchSubtitles(files: readonly FileTracks["file"][]) {
    if (canSearch) subtitleFinder.open(files);
    else void windows.open({ id: "settings-opensubtitles" });
  }

  /** Résolution commune du groupe ; rien si les fichiers n'ont pas tous la même. */
  function extrasOf(list: readonly FileTracks[]) {
    const all = list.map((e) => pisteExtrasOf(e.file.streams, e.file.stream_extras));
    const video = list[0].views.after.find((t) => t.kind === "video");
    return video && new Set(all.map((x) => x.get(video.index)?.channels)).size > 1 ? undefined : all[0];
  }
  const plural = (n: number) => (n > 1 ? "s" : "");
</script>

{#snippet filesButton(key: string)}
  <Button size="sm" variant="ghost" aria-expanded={listed.has(key)} onclick={() => (listed = flip(listed, key))}>{listed.has(key) ? "Masquer les fichiers" : "Voir les fichiers"}</Button>
{/snippet}

<div class="tg" bind:this={rootEl}>
  <TracksHead title={head.title} note={head.note} aside={single?.aside} alerts={single?.alerts} {partial}>
    {#if single}{@render filesButton(single.key)}{/if}
    <TracksMenu
      {mode} onModeChange={(m) => (mode = m)}
      {filter} onFilterChange={(f) => (filter = f)} {languages}
      onSearch={openSubtitlesSettings.enabled && !single && searchable.length > 0 ? () => searchSubtitles(searchable) : undefined}
      searchLabel="Rechercher des sous-titres ({searchable.length} fichier{plural(searchable.length)})…"
    />
  </TracksHead>

  {#each visible as g, i (g.key)}
    {@const path = g.files[0].path}
    <section class={["tg-group", i > 0 && (g.open || visible[i - 1].open) && "tg-group--apart"]} aria-label={g.title}>
      {#if !single}
        <header class="tg-head">
          {#if g.locked}
            <div class="tg-fold tg-fold--locked"><span></span>{@render groupText(g)}</div>
          {:else}
            <Button variant="bare" class="tg-fold" aria-expanded={g.open} onclick={() => (toggled = flip(toggled, g.key))}>
              <span class={["tg-chev", g.open && "tg-chev--open"]} aria-hidden="true"><ChevronRight class="ico-sm" /></span>
              {@render groupText(g)}
            </Button>
          {/if}
          {#if g.many}{@render filesButton(g.key)}
          {:else if g.locked && (g.files[0].status === "done" || g.files[0].status === "error")}
            <Button size="sm" variant="ghost" onclick={() => inspector.showFileInfos(path)}>Voir le résultat</Button>
          {:else}
            <Button size="sm" variant="ghost" title="Afficher ce fichier seul, avec tous ses réglages" onclick={() => inspector.focusSingle(path)}>Ouvrir seul</Button>
          {/if}
        </header>
      {/if}

      {#if g.many && listed.has(g.key)}
        <ul class="tg-files">
          {#each g.files as f (f.path)}
            <li><Button variant="bare" class="tg-file" title="Afficher ce fichier seul" onclick={() => inspector.focusSingle(f.path)}>
              <span class="tg-line">{f.filename}</span>
              {#if g.merged.exceptions.has(f.path)}<span class="tg-line tg-sub">{g.merged.exceptions.get(f.path)?.join(", ")}</span>{/if}
            </Button></li>
          {/each}
        </ul>
      {/if}

      {#if single || g.open}
        <TrackLines
          tracks={g.shown}
          {mode}
          before={g.merged.before}
          cells={g.many ? g.merged.cells : undefined}
          extras={extrasOf(g.entries)}
          editable
          whole={!filtered}
          reorderable={false}
          opened={opened?.key === g.key ? opened.index : null}
          inline
          onToggle={(index) => toggleTrack(g.key, index)}
          onIncludedChange={(t, on) => setIncluded(g.entries, t, on)}
          onFlagChange={(t, flag, on) => setFlag(g.entries, t, flag, on)}
          onRename={(t) => void rename(g.key, t.index)}
          warningsOf={(t) => warningsOf(g.entries, t)}
          label="Pistes : {g.title}"
          externalCount={mode === "before" ? 0 : g.added.flat().length + g.side.length}
        >
          {#snippet detail()}
            {@const t = g.merged.tracks.find((x) => x.index === opened?.index)}
            {#if t}
              <PisteProps
                track={t}
                {mode}
                editable
                shared={g.many ? g.files.length : undefined}
                langDiffers={g.many && g.merged.cells.get(t.index)?.langDiffers}
                titleDiffers={g.many && g.merged.cells.get(t.index)?.titleDiffers}
                extra={extrasOf(g.entries)?.get(t.index)}
                detectedRegion={(g.merged.before.get(t.index) ?? t).region}
                onLangChange={(lang) => forEachTrack(g.entries, t.index, (e, own) => setTrackLang(e, own, lang))}
                onRegionChange={(region) => forEachTrack(g.entries, t.index, (e, own) => setTrackRegion(e, own, region))}
                onNameChange={(title) => forEachTrack(g.entries, t.index, (e, own) => setTrackTitle(e, own, title))}
                onFlagChange={(flag, on) => setFlag(g.entries, t, flag, on)}
                onSync={g.many || t.kind === "video" ? undefined : () => syncView.open({ kind: t.kind === "audio" ? "audio" : "subtitle", path, streamIndex: t.index })}
              />
            {/if}
          {/snippet}
          {#snippet subtitleActions()}
            {#if openSubtitlesSettings.enabled}
              <Button size="sm" variant="ghost" title={canSearch ? "Chercher sur OpenSubtitles ; rien n'est téléchargé avant votre validation" : "Recherche à configurer dans Paramètres › OpenSubtitles"} onclick={() => searchSubtitles(g.files)}>Rechercher…</Button>
            {/if}
          {/snippet}
          {#snippet externals()}
            {#if filtered || mode === "before"}<!-- Hors flux de la source, et jamais filtrés. -->
            {:else}
            {#if g.many}
              {@const withSubs = g.files.filter((_, k) => g.added[k].length > 0)}
              {#if withSubs.length > 0}
                <p class="tg-added">Sous-titres ajoutés {withSubs.length === g.files.length ? "dans tous les fichiers" : `dans ${name(withSubs) ?? `${withSubs.length} fichier${plural(withSubs.length)}`}`}</p>
              {/if}
            {/if}
            <SubtitleFileLines added={g.many ? [] : g.added[0]} side={g.side} files={g.files.length} editable opened={openedSub?.key === g.key ? openedSub.sub : null} onOpen={(sub) => openSub(g.key, sub)} />
            {/if}
          {/snippet}
        </TrackLines>
      {/if}
    </section>
  {:else}
    <p class="tg-none">Aucune piste ne correspond au filtre.</p>
  {/each}
</div>

{#snippet groupText(g: (typeof groups)[number])}
  <span class="tg-text">
    <span class="tg-line tg-title" title={g.title}>{g.title}</span>
    <span class="tg-line tg-sub" title={g.summary}>{g.summary}</span>
    {#if g.aside}<span class="tg-sub">{g.aside}</span>{/if}
    {#each g.alerts as a (a)}<span class="tg-sub tg-sub--warn">{a}</span>{/each}
  </span>
{/snippet}

<style>
  .tg { display: flex; flex-direction: column; min-width: 0; }
  /* Un groupe ouvert est détaché de ses voisins ; deux groupes repliés se suivent. */
  .tg-group--apart { margin-top: var(--sp-5); border-top: 1px solid var(--color-border); }

  .tg-head { display: flex; align-items: center; gap: var(--sp-2); padding-right: var(--sp-4); background: var(--color-layer-2); border-bottom: 1px solid var(--color-border); }
  .tg-head :global(.btn) { flex: none; font-weight: 400; }
  .tg-head :global(.tg-fold), .tg-fold--locked {
    flex: 1; min-width: 0; display: grid; grid-template-columns: var(--sp-6) minmax(0, 1fr); column-gap: var(--sp-5); align-items: start;
    padding: var(--sp-4) var(--sp-3) var(--sp-4) var(--sp-6); border: 0; border-radius: 0; background: transparent; color: inherit; font: inherit; text-align: left; white-space: normal;
  }
  .tg-head :global(button.tg-fold:hover) { background: var(--row-hover); }
  .tg-head :global(button.tg-fold:focus-visible), .tg-files :global(.tg-file:focus-visible) { outline: none; box-shadow: var(--sh-row-ring); }
  .tg-chev { display: flex; align-items: center; justify-content: center; height: 20px; color: var(--color-subtext); transition: transform calc(120ms * var(--motion-scale, 1)) var(--ease); }
  .tg-chev--open { transform: rotate(90deg); }
  .tg-text { display: flex; flex-direction: column; min-width: 0; }
  .tg-line { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tg-title { font-size: var(--fs-sm); line-height: 20px; font-weight: 600; color: var(--color-text); }
  .tg-fold--locked .tg-title { font-weight: 400; color: var(--color-subtext); }
  .tg-sub { font-size: var(--fs-xs); line-height: 17px; color: var(--color-subtext); }
  .tg-sub--warn { color: var(--color-warning); }

  .tg-files { list-style: none; margin: 0; padding: var(--sp-2) 0; border-bottom: 1px solid var(--color-border); }
  .tg-files :global(.tg-file) { display: block; width: 100%; padding: var(--sp-2) var(--sp-6) var(--sp-2) calc(var(--sp-6) * 2 + var(--sp-5)); border: 0; border-radius: 0; background: transparent; color: var(--color-text); font: inherit; font-size: var(--fs-sm); line-height: 20px; text-align: left; }
  .tg-files :global(.tg-file:hover) { background: var(--row-hover); }
  .tg-added { margin: 0; padding: var(--sp-4) var(--sp-6) var(--sp-4) calc(var(--sp-6) * 2 + var(--sp-5)); border-bottom: 1px solid var(--row-line); font-size: var(--fs-xs); color: var(--color-subtext); }
  .tg-none { margin: 0; padding: var(--sp-6); font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
