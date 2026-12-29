<!--
  SubtitleFinderModal — fenêtre « Rechercher des sous-titres » (OpenSubtitles), pour un fichier ou une saison entière.
  Haut : œuvre recherchée, langue et filtres. Plusieurs fichiers : la liste à gauche, les résultats du fichier choisi à
  droite. Saison et épisode corrigeables, et la correction s'étend aux autres épisodes. Rien n'est téléchargé avant
  « Ajouter » ; le pied annonce ce que cela prend sur le quota du jour. « Changer… » cherche une autre œuvre dans la même
  fenêtre, sans toucher à la détection. État : subtitleFinder (testé). Une seule instance, dans la page.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { Button, EmptyState, Field, Modal, Segmented } from "#components/base";
  import WorkOptions from "#components/inspector/WorkOptions.svelte";
  import ReleasePoster from "#components/releases/ReleasePoster.svelte";
  import SubtitleFileList from "#components/sync/SubtitleFileList.svelte";
  import SubtitleResultList from "#components/sync/SubtitleResultList.svelte";
  import { workFacts, workKey } from "#lib/inspector/workChoice";
  import { tmdb, WorkChooser } from "#lib/inspector/workChooser.svelte";
  import { posters } from "#lib/stores/app/posters.svelte";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import type { TmdbPreview } from "#lib/stores/files/remoteKind";
  import { languageLabel } from "#lib/stores/prefs/opensubtitlesModel";
  import { costText, parseNumber, spreadLabel } from "#lib/subtitles/finderModel";
  import { subtitleFinder as f } from "#lib/subtitles/subtitleFinder.svelte";
  import { hasSession, sessionKey } from "#lib/subtitles/syncSessions.svelte";

  const works = new WorkChooser(tmdb);

  const row = $derived(f.current);
  const work = $derived(row?.target.work ?? null);
  const multi = $derived(f.rows.length > 1);
  const isMovie = $derived(work?.type === "movie");
  const poster = $derived(work ? posters.get({ id: work.id, mediaType: work.type }) : undefined);
  $effect(() => { if (work) posters.request({ id: work.id, mediaType: work.type }); });

  const facts = $derived.by(() => {
    if (!work) return "";
    const remote = row?.file.remote_kind;
    return work.facts ?? (remote && workKey(remote) === `${work.type}:${work.id}` ? workFacts({ remote }) : "");
  });
  const scope = $derived(multi && f.group.length < f.rows.length ? `${f.group.length} fichier${f.group.length > 1 ? "s" : ""} sur ${f.rows.length}` : "");

  const languages = $derived([
    ...f.languages.map((id) => ({ id, label: f.languages.length > 3 ? id.toUpperCase() : languageLabel(id) })),
    { id: "all", label: "Toutes" },
  ]);
  const cost = $derived(costText(f.cost, f.picks.length, f.remaining, multi ? f.undecided : 0));

  const chosen = $derived(row?.chosen ?? null);
  const blocked = $derived(chosen && !f.isCached(chosen) && f.remaining === 0 ? "Quota épuisé pour aujourd'hui" : null);
  const resumable = $derived(!!row && !!chosen && hasSession(sessionKey(row.file.path, chosen.file_id)));

  let bodyEl = $state<HTMLElement | null>(null);
  let opening = $state(false);

  async function changeWork() {
    if (!row) return;
    works.open([row.file]);
    f.pickingWork = true;
    await tick();
    bodyEl?.querySelector<HTMLInputElement>("[data-finder-work]")?.select();
  }
  async function leaveWork() {
    f.pickingWork = false;
    works.close();
    await tick();
    bodyEl?.querySelector<HTMLElement>("[data-finder-change]")?.focus();
  }
  function useWork(p: TmdbPreview | null) {
    const { media_type, provider_id, title } = p?.remote ?? {};
    if (!p || !media_type || !provider_id) return;
    f.setWork({ type: media_type, id: provider_id, title: title || p.original_title, facts: workFacts(p) });
    void leaveWork();
  }
  function onWorkKey(e: KeyboardEvent) {
    if (e.key === "Enter") { e.preventDefault(); if (!works.searching) useWork(works.selected); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); works.move(e.key === "ArrowDown" ? 1 : -1); }
  }

  async function commit(e: Event & { currentTarget: HTMLInputElement }, field: "season" | "episode") {
    const input = e.currentTarget;
    const n = parseNumber(input.value, field === "season" ? 0 : 1);
    if (n !== undefined) { f.setNumbers({ [field]: n }); return; }
    // Saisie invalide : le numéro en place revient, une fois la frappe prise en compte par le champ.
    await tick();
    input.value = String(row?.target[field] ?? "");
  }

  /** Aperçu sur la vidéo et calage, où le sous-titre s'ajoute ensuite au fichier. */
  async function preview() {
    if (!row || !chosen) return;
    const { path } = row.file;
    opening = true;
    const srtPath = await f.cachedPath(chosen);
    opening = false;
    if (!srtPath) { f.message = "Téléchargement impossible."; return; }
    f.close();
    syncView.open({ kind: "download", path, result: chosen, srtPath });
  }

  // Échap depuis la recherche d'œuvre revient aux résultats.
  const close = () => (f.pickingWork ? void leaveWork() : f.close());
</script>

{#if f.isOpen && row}
  <Modal
    title={f.pickingWork ? "Changer l'œuvre recherchée" : "Rechercher des sous-titres"} subtitle={multi ? `${f.rows.length} fichiers` : row.file.filename}
    width={multi ? 960 : 640} height={multi ? 640 : 600} dim flush busy={!!f.progress} initialFocus="[data-finder-change]" onclose={close}
  >
    <div class="sfm" bind:this={bodyEl}>
      {#if f.pickingWork}
        <div class="sfm-query">
          <Field
            data-finder-work class="sfm-search" aria-label="Titre, identifiant ou lien TMDB" placeholder="Titre, identifiant ou lien TMDB" autocomplete="off" spellcheck={false}
            value={works.query} oninput={(e: Event & { currentTarget: HTMLInputElement }) => works.typeText(e.currentTarget.value)} onkeydown={onWorkKey}
          />
        </div>
        <div class={["sfm-works", works.searching && "sfm-works--old"]} aria-busy={works.searching}>
          {#if works.results.length > 0}
            <WorkOptions options={works.results} selected={works.selected} current={work && `${work.type}:${work.id}`} nearest={null} onpick={(p) => works.pick(p)} onchoose={useWork} />
          {:else if works.searching}
            <EmptyState title="Recherche sur TMDB…" busy delay={200} />
          {:else}
            <p class="sfm-note" role="status">{works.error ?? (works.query.trim() ? "Aucun résultat. Essayez un titre plus court, le titre original, ou collez le lien de la fiche TMDB." : "Saisissez un titre à chercher.")}</p>
          {/if}
        </div>
      {:else}
        <div class="sfm-work">
          <ReleasePoster title={work?.title || "?"} poster={poster?.status === "ok" ? poster.url : undefined} />
          <div class="sfm-id">
            <span class="sfm-title">{work ? work.title || "Œuvre reconnue" : "Œuvre non reconnue"}</span>
            {#if !work}<span class="sfm-warn">Recherche faite avec le nom du fichier, donc peu fiable.</span>
            {:else}<span>{[facts, scope].filter(Boolean).join(" · ")}</span>{/if}
          </div>
          <Button data-finder-change disabled={!!f.progress} onclick={() => void changeWork()}>{work ? "Changer…" : "Choisir l'œuvre…"}</Button>
        </div>

        <div class="sfm-filters">
          {#if f.languages.length > 1}<Segmented label="Langue des sous-titres" compact options={languages} value={f.language} onchange={(l) => (f.language = l)} />{/if}
          <label><input type="checkbox" bind:checked={f.hearingImpairedOnly} />Malentendants</label>
          <label><input type="checkbox" bind:checked={f.hideMachineTranslated} />Masquer les traductions automatiques</label>
        </div>

        <div class={["sfm-cols", multi && "sfm-cols--multi"]}>
          {#if multi}<SubtitleFileList rows={f.rows} current={row} onshow={(i) => f.show(i)} />{/if}
          <div class="sfm-main">
            {#if !isMovie}
              <div class="sfm-ep">
                {#key row.file.path}
                  <label>Saison <Field size="sm" class="sfm-num" inputmode="numeric" autocomplete="off" value={String(row.target.season ?? "")} onchange={(e: Event & { currentTarget: HTMLInputElement }) => void commit(e, "season")} /></label>
                  <label>Épisode <Field size="sm" class="sfm-num" inputmode="numeric" autocomplete="off" value={String(row.target.episode ?? "")} onchange={(e: Event & { currentTarget: HTMLInputElement }) => void commit(e, "episode")} /></label>
                {/key}
                {#if f.spread}<Button size="sm" onclick={() => f.spreadOut()}>{spreadLabel(f.spread, f.group.length)}</Button>
                {:else if row.target.season === null && row.target.episode !== null}<span class="sfm-warn">Indiquez la saison pour une recherche précise.</span>
                {:else if work && row.target.episode === null}<span class="sfm-warn">Indiquez la saison et l'épisode.</span>
                {:else if multi}<span class="sfm-file" title={row.file.filename}>{row.file.filename}</span>{/if}
              </div>
            {/if}
            <div class="sfm-results">
              {#if row.state === "searching"}
                <EmptyState title="Recherche sur OpenSubtitles…" busy delay={200} />
              {:else if row.results.length > 0}
                <SubtitleResultList
                  results={row.results} selected={chosen} target={row.target} fps={row.file.fps} saveHint={blocked}
                  onpick={(r) => f.pick(r)} onsave={(r) => f.saveAs(r)}
                />
              {:else if row.error}
                <EmptyState title={row.error} action={{ label: "Réessayer", onClick: () => f.retry() }} variant="zone" />
              {:else}
                <p class="sfm-note" role="status">
                  {isMovie ? "Aucun sous-titre pour ce film avec ces filtres." : "Aucun sous-titre pour cet épisode avec ces filtres. Vérifiez la saison et l'épisode."}
                  {f.language !== "all" && f.languages.length > 1 ? " Vous pouvez aussi choisir « Toutes » les langues." : ""}
                </p>
              {/if}
            </div>
          </div>
        </div>
      {/if}
    </div>

    {#snippet footer()}
      {#if f.pickingWork}
        <span class="sfm-foot">Ne change que cette recherche, pas la détection.</span>
        <Button onclick={() => void leaveWork()}>Retour</Button>
      {:else}
        {#if f.progress}<span class="sfm-foot" role="status">Ajout : {f.progress.done} sur {f.progress.total}</span>
        {:else if f.message}<span class="sfm-foot sfm-warn" role="alert">{f.message}</span>
        {:else}<span class={["sfm-foot", cost.short && "sfm-warn"]}>{cost.text}{cost.short && f.toAdd.length > 0 ? " Les derniers resteront à faire." : ""}</span>{/if}
        <div class="sfm-actions">
          {#if multi}
            {#if row.state === "picked" && !f.progress}<Button variant="ghost" onclick={() => f.pickNone()}>{row.target.episode !== null && !isMovie ? `Rien pour É${String(row.target.episode).padStart(2, "0")}` : "Rien pour ce fichier"}</Button>{/if}
          {:else}
            <Button busy={opening} disabled={!chosen || row.state === "locked" || !!blocked || !!f.progress} title={blocked ?? "Voir le sous-titre sur la vidéo et le caler avant de l'ajouter (compte dans le quota la première fois)"} onclick={() => void preview()}>
              {resumable ? "Reprendre le calage" : "Prévisualiser et caler…"}
            </Button>
          {/if}
          {#if f.progress}<Button onclick={() => f.stop()}>Arrêter</Button>{:else}<Button onclick={() => f.close()}>{f.rows.some((r) => r.state === "added") ? "Fermer" : "Annuler"}</Button>{/if}
          <Button variant="primary" busy={!!f.progress} disabled={f.toAdd.length === 0 || opening} onclick={() => void f.validate()}>
            {!multi ? "Ajouter au fichier" : f.toAdd.length > 0 ? `Ajouter à ${f.toAdd.length} fichier${f.toAdd.length > 1 ? "s" : ""}` : "Ajouter"}
          </Button>
        </div>
      {/if}
    {/snippet}
  </Modal>
{/if}

<style>
  .sfm { flex: 1; min-height: 0; display: flex; flex-direction: column; font-size: var(--fs-xs); color: var(--color-subtext); }
  .sfm-query { flex: none; padding: var(--sp-5) var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .sfm-query :global(.sfm-search) { width: 100%; }
  .sfm-works { flex: 1; min-height: 0; overflow-y: auto; background: var(--color-layer-0); transition: opacity calc(0.12s * var(--motion-scale, 1)) ease-out; }
  .sfm-works--old { opacity: 0.6; }
  .sfm-work { --poster-w: 32px; --poster-h: 48px; flex: none; display: flex; align-items: center; gap: var(--sp-5); padding: var(--sp-5) var(--sp-6); }
  .sfm-id { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.42; }
  .sfm-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .sfm-warn { color: var(--color-warning); }
  .sfm-filters { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-6); padding: var(--sp-4) var(--sp-6); border-block: 1px solid var(--color-border); color: var(--color-text); }
  .sfm-filters label { display: inline-flex; align-items: center; gap: var(--sp-3); }
  /* Sur le fond d'une fenêtre, le gris des options non choisies passe sous 4,5:1 avec certains thèmes. */
  .sfm-filters :global(.segmented-btn) { color: var(--color-text); }
  .sfm-cols { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr); }
  .sfm-cols--multi { grid-template-columns: 300px minmax(0, 1fr); }
  .sfm-main { min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--color-layer-0); }
  .sfm-ep { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-5); padding: var(--sp-4) var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .sfm-ep label { display: inline-flex; align-items: center; gap: var(--sp-3); color: var(--color-text); }
  .sfm-ep :global(.sfm-num) { width: 56px; font-variant-numeric: tabular-nums; }
  .sfm-file { flex: 1; min-width: 0; overflow: hidden; text-align: right; text-overflow: ellipsis; white-space: nowrap; }
  .sfm-results { flex: 1; min-height: 0; overflow-y: auto; }
  .sfm-note { margin: 0; padding: var(--sp-6); font-size: var(--fs-sm); line-height: 1.42; }
  .sfm-foot { min-width: 0; padding-left: var(--sp-2); font-size: var(--fs-xs); }
  .sfm-foot:not(.sfm-warn) { color: var(--color-subtext); }
  .sfm-actions { flex: none; display: flex; align-items: center; gap: var(--sp-4); }
</style>
