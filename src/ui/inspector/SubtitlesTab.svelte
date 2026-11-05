<!--
  SubtitlesTab — onglet « Sous-titres » de l'inspecteur : recherche et téléchargement OpenSubtitles.
  Mono : état (désactivé / repos / recherche / résultats / vide / erreur / quota épuisé) décidé par `subtitlesView`
  (modèle pur, testé) ; filtres (langue, malentendants, traductions automatiques) ; une carte par résultat, triée par
  pertinence (`searchModel`). « Télécharger » consomme 1 unité de quota. « Prévisualiser / Caler » ouvre `SubtitleSyncModal` (fenêtre non modale ; fermée, elle est rouvrable via « Reprendre le calage »).
  Multi : « Rechercher (N) » lance une recherche par fichier, en séquence ; les résultats se lisent fichier par fichier.
  Aucune cible : fantôme (prop `ghost`), inerte.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { Badge, Button, EmptyState, Note, Segmented, Switch } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { openSubtitlesSettings as settings } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { resetIn, languageLabel } from "#lib/stores/prefs/opensubtitlesModel";
  import { subtitleSearch as search } from "#lib/subtitles/searchStore.svelte";
  import {
    DEFAULT_FILTERS, dedupeResults, flagsOf, formatDownloads, formatRating, formatUploadDate,
    prepareResults, resultLanguages, type ResultFilters,
  } from "#lib/subtitles/searchModel";
  import { QUOTA_NOTE, subtitlesView } from "#lib/inspector/subtitlesViewModel";
  import type { AppFile } from "#lib/stores/types";
  import type { SubtitleSearchResult } from "#lib/subtitles/searchModel";
  import SubtitleSyncModal from "#components/modals/SubtitleSyncModal.svelte";
  import { hasSession, sessionKey } from "#lib/subtitles/syncSessions.svelte";

  let { ghost = false }: { ghost?: boolean } = $props();

  let files = $derived.by<AppFile[]>(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.map((p) => byPath.get(p)).filter((f): f is AppFile => !!f);
  });
  let single = $derived(files.length === 1 ? files[0] : null);
  let current = $derived(search.forFile(single?.path ?? null));

  let filters = $state<ResultFilters>({ ...DEFAULT_FILTERS });
  let all = $derived(dedupeResults(current.results));
  let shown = $derived(prepareResults(current.results, filters));
  let langs = $derived(resultLanguages(all, settings.languages));
  let langOptions = $derived([{ id: "all", label: "Toutes" }, ...langs.map((l) => ({ id: l, label: l.toUpperCase() }))]);

  let view = $derived(
    subtitlesView({
      enabled: settings.enabled,
      configured: settings.configured,
      status: current.status,
      quotaExhausted: search.quotaExhausted,
      shown: shown.length,
      total: all.length,
      error: current.error,
      resetIn: resetIn(search.quota?.reset_at ?? null, Date.now()),
      targetCount: files.length,
    }),
  );

  onMount(() => {
    if (!ghost && settings.configured) void search.refreshQuota();
  });

  const run = () => void search.startSearches(files);
  /** Résultat téléchargé dont on ouvre la fenêtre de calage (un seul à la fois). On garde le CHEMIN, pas l'AppFile :
   *  la fenêtre est non modale, le fichier peut changer derrière (sous-titre ajouté, encodage…) et doit rester à jour. */
  let syncTarget = $state<{ filePath: string; result: SubtitleSearchResult; path: string } | null>(null);
  let syncFile = $derived(syncTarget ? (encoder.files.find((f) => f.path === syncTarget!.filePath) ?? null) : null);
  // Fichier retiré de la liste pendant que la fenêtre est ouverte : elle se ferme.
  $effect(() => { if (syncTarget && !syncFile) syncTarget = null; });

  const openSettings = () => void windows.open({ id: "settings-opensubtitles" });
</script>

<div class="sub" class:sub--ghost={ghost}>
  {#if ghost}
    <EmptyState title={view.title || "Aucun sous-titre recherché."} />
  {:else if files.length === 0}
    <EmptyState title="Sélectionnez un fichier pour rechercher ses sous-titres." />
  {:else}
    {#if view.kind === "disabled"}
      <EmptyState title={view.title} />
      {#if view.settingsLink}
        <div class="actions"><Button size="sm" variant="secondary" onclick={openSettings}>Ouvrir Paramètres › OpenSubtitles</Button></div>
      {/if}
    {:else}
      <div class="actions">
        {#if view.search}
          <Button size="sm" variant="primary" disabled={view.search.disabled} onclick={run}>{view.search.label}</Button>
        {/if}
        {#if view.cancel}
          <Button size="sm" variant="secondary" onclick={() => search.cancelSearch()}>Annuler</Button>
        {/if}
      </div>

      {#if view.loader}
        <p class="status" role="status"><Loader size={12} stroke={2} color="var(--color-accent)" speed={0.8} /> {view.title}</p>
      {:else if view.title}
        <p class="status" class:status--warn={view.kind === "quota_exhausted" || view.kind === "error"} role="status">{view.title}</p>
      {/if}

      {#if files.length > 1 && !single}
        <Note>Sélectionnez un seul fichier pour lire ses résultats ; la recherche est lancée pour chacun des {files.length} fichiers, l'un après l'autre.</Note>
      {/if}

      {#if view.showFilters}
        <div class="filters">
          <Segmented
            label="Langue des résultats"
            compact
            options={langOptions}
            value={filters.language}
            onchange={(id) => (filters = { ...filters, language: id })}
          />
          <label class="flt"><Switch checked={filters.hearingImpairedOnly} label="Malentendants uniquement" onchange={(v) => (filters = { ...filters, hearingImpairedOnly: v })} /> Malentendants uniquement</label>
          <label class="flt"><Switch checked={filters.hideMachineTranslated} label="Masquer les traductions automatiques" onchange={(v) => (filters = { ...filters, hideMachineTranslated: v })} /> Masquer les traductions automatiques</label>
        </div>
      {/if}

      {#if view.showResults}
        <ul class="results" aria-label="Résultats OpenSubtitles">
          {#each shown as r (r.file_id)}
            {@const dl = search.downloads[r.file_id]}
            <li class="card">
              <div class="head">
                <Badge tone="muted">{r.language.toUpperCase()}</Badge>
                <span class="title" title={languageLabel(r.language)}>{r.title ?? r.release}</span>
              </div>
              <p class="release">{r.release}</p>
              {#if r.file_name && r.file_name !== r.release}<p class="release">{r.file_name}</p>{/if}
              <div class="flags">
                {#each flagsOf(r) as f (f.key)}<Badge tone={f.tone}>{f.label}</Badge>{/each}
              </div>
              <p class="meta">
                {formatDownloads(r.download_count)} · {formatRating(r.ratings, r.votes)} · {formatUploadDate(r.upload_date)}{#if r.uploader_name} · {r.uploader_name}{/if}
              </p>
              <div class="dl">
                {#if dl?.state === "loading"}
                  <span class="status"><Loader size={12} stroke={2} color="var(--color-accent)" speed={0.8} /> Téléchargement…</span>
                {:else if dl?.state === "done"}
                  <Badge tone="success">Téléchargé</Badge>
                  {@const resumable = !!single && hasSession(sessionKey(single.path, r.file_id))}
                  <Button size="sm" variant="secondary" disabled={!single} title={resumable ? "Rouvrir le calage là où vous l'aviez laissé" : "Prévisualiser et caler ce sous-titre"} onclick={() => { if (single) syncTarget = { filePath: single.path, result: r, path: dl.path }; }}>{resumable ? "Reprendre le calage" : "Prévisualiser / Caler"}</Button>
                {:else}
                  <Button size="sm" variant="secondary" disabled={view.downloadsDisabled} onclick={() => void search.download(r.file_id)}>
                    {dl?.state === "error" && !view.downloadsDisabled ? "Réessayer" : "Télécharger"}
                  </Button>
                  {#if dl?.state === "error"}<span class="status status--warn" role="alert">{dl.message}</span>{/if}
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      {/if}

      <Note>{QUOTA_NOTE}</Note>
    {/if}
  {/if}
</div>

{#if syncTarget && syncFile}
  <SubtitleSyncModal
    file={syncFile}
    result={syncTarget.result}
    srtPath={syncTarget.path}
    onclose={() => (syncTarget = null)}
  />
{/if}

<style>
  .sub { display: flex; flex-direction: column; gap: var(--sp-3, 12px); padding: var(--sp-3, 12px); }
  .sub--ghost { opacity: 0.6; }
  .actions { display: flex; flex-wrap: wrap; gap: var(--sp-2, 8px); align-items: center; }
  .status { margin: 0; display: flex; align-items: center; gap: var(--sp-2, 8px); font-size: var(--fs-sm); color: var(--color-text); }
  .status--warn { color: var(--color-warning); }
  .filters { display: flex; flex-wrap: wrap; gap: var(--sp-3, 12px); align-items: center; }
  .flt { display: inline-flex; align-items: center; gap: var(--sp-2, 8px); font-size: var(--fs-xs); color: var(--color-subtext); }
  .results { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2, 8px); }
  .card { display: flex; flex-direction: column; gap: var(--sp-1, 4px); padding: var(--sp-2, 8px) var(--sp-3, 12px); border: 1px solid var(--color-border); border-radius: var(--r-ctl); background: var(--color-layer-2); }
  .head { display: flex; align-items: center; gap: var(--sp-2, 8px); min-width: 0; }
  .title { font-size: var(--fs-sm); color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .release { margin: 0; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-subtext); word-break: break-all; user-select: text; }
  .flags { display: flex; flex-wrap: wrap; gap: var(--sp-1, 4px); }
  .meta { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .dl { display: flex; flex-wrap: wrap; gap: var(--sp-2, 8px); align-items: center; }
</style>
