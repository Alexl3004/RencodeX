<!--
  PistesTab — onglet Pistes de l'inspecteur.
  · Un fichier : ce que la sortie contiendra (une phrase, puis les alertes), le menu « ••• » (TracksMenu : caler, fichiers
    semblables, source / différences, filtre), et la liste TrackLines. Les réglages d'une piste (PisteProps) s'ouvrent au clic
    sous sa ligne ; dans la fiche détaillée (container « inspector » ≥ 960 px), ils restent à droite de la liste.
  · Sous-titres : « Rechercher… » (OpenSubtitles) et « Ajouter… » sur leur titre ; les fichiers ajoutés (`file.external_subs`,
    hors flux de la source) sont listés avec eux.
  · Plusieurs fichiers : un PisteGroup par fichier cible ; Copier / Défaut / Forcé s'éditent dans chaque groupe (fichiers
    « prêts » uniquement ; renommage et langue restent pour un seul fichier). Groupes repliés d'office au-delà de 3 fichiers.
    « Éditer » → `inspector.focusSingle`. Le mode Source / Sortie / Différences et le filtre sont communs à tous les groupes.
  · Fichier terminé / en erreur : un renvoi vers le résultat, jamais l'édition.
  · Contexte et vues : `pistesContext.ts`. Effets : INLINE (voir `commit` / `changeLang`) ; l'historique est tenu par les
    wrappers `recorded()` du store.
  · `inspector.trackFilter` (posé par l'avertissement de l'onglet Infos) : une seule piste est affichée, avec un bouton
    « Tout afficher ».
-->
<script lang="ts">
  import { tick } from "svelte";
  import { ArrowDown, ArrowUp, FileDown, Languages, Pencil, Timer } from "@lucide/svelte";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import { subtitleRankOf } from "#lib/subtitles/trackDelayModel";
  import { Button, Menu, MenuItem, MenuSeparator, Note } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import SimilarApplyModal from "#components/modals/SimilarApplyModal.svelte";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import { addSubtitleFile } from "#lib/sync/addSubtitleFile";
  import { shortDelay, syncEntries, syncUnavailableReason } from "#lib/inspector/syncEntries";
  import PisteProps from "./PisteProps.svelte";
  import TrackLines from "./TrackLines.svelte";
  import TracksMenu from "./TracksMenu.svelte";
  import PisteGroup from "./PisteGroup.svelte";
  import ExternalSubRows from "./ExternalSubRows.svelte";
  import PistesHeader from "./PistesHeader.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { externalSubRows } from "#lib/inspector/externalSubsModel";
  import { roleLabel, tracksHead, unmatchedText } from "#lib/inspector/trackLinesModel";
  import { subtitleFinder } from "#lib/subtitles/subtitleFinder.svelte";
  import { openSubtitlesSettings } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { LANG_ORDER, langName, sortedLangs } from "#lib/stores/naming";
  import { resultSummaryKind } from "#lib/stores/encoding/resultSummary";
  import { hasCorrections } from "#lib/stores/files/sameStructure";
  import { normalizeTrackEdits, setVideoLanguage, setVideoTitle } from "#lib/stores/encoding/trackEdits";
  import type { AppFile, FileTrackEdits } from "#lib/stores/types";
  import { formatSize } from "#lib/utils";
  import { lockedNote } from "#lib/inspector/liveModel";
  import { applicableFlags, flagDef, flagValue, isExcluded, langCode, langOptions, KIND_LABEL, type PisteCardMode, type TrackFlag } from "#lib/inspector/pisteCardModel";
  import { buildTrackContext, derivePistesViews, planFlagEdit, trackWarningMessages } from "#lib/inspector/pistesContext";
  import { fileTracksOf, setTrackFlag, setTrackIncluded, trackEnvOf } from "#lib/inspector/fileTracks";
  import { pisteExtrasOf } from "#lib/inspector/pisteColumns";
  import { aggregateTracks, trackAutoTitle, trackWarningCount, type TrackView } from "#lib/inspector/tracksModel";
  import { moveTrackEdits, planSetLang, setIncludedEdits, setTitleEdits } from "#lib/inspector/tracksEdits";
  import { applyFilterAndSort, emptyFilter, outputSort, type TrackFilter } from "#lib/inspector/tracksFilters";

  /** `search` : bouton « Rechercher… » des sous-titres (la fiche détaillée a déjà le sien). */
  let { search = true }: { search?: boolean } = $props();

  // ── Cible ──
  const multi = $derived(inspector.targets.length > 1);
  const path = $derived(inspector.targets[0] ?? null);
  const file = $derived(path ? (encoder.files.find((f) => f.path === path) ?? null) : null);
  const readonly = $derived(file !== null && file.status !== "ready");

  // ── État local ──
  let mode = $state<PisteCardMode>("after");
  let filter = $state<TrackFilter>(emptyFilter());
  let similar = $state<{ x: number; y: number } | null>(null);
  // Calage d'une piste : affiché en place dans la zone centrale (store `syncView`, voir SyncHost).
  const syncAudio = (f: AppFile, streamIndex: number) => syncView.open({ kind: "audio", path: f.path, streamIndex });
  const syncSub = (f: AppFile, streamIndex: number) => syncView.open({ kind: "subtitle", path: f.path, streamIndex });
  const syncExternal = (f: AppFile, externalPath: string) => syncView.open({ kind: "external", path: f.path, externalPath });
  // Bouton « Synchroniser » de l'en-tête : toutes les pistes calables du fichier (audio, sous-titres internes et externes).
  const syncList = $derived(file ? syncEntries(file, encoder.trackEdits[file.path], langName) : []);
  const syncItems = $derived(syncList.map((e) => ({ key: e.key, label: e.label, value: e.delayMs !== 0 ? shortDelay(e.delayMs) : undefined })));
  const syncReason = $derived(file ? syncUnavailableReason(file, syncList) : null);
  function syncByKey(key: string) {
    const e = syncList.find((x) => x.key === key);
    if (e) syncView.open(e.request);
  }

  // Filtre, dépliage et aperçu repartent de zéro quand le fichier cible change. Le filtre de piste
  // posé par l'onglet Infos n'est effacé qu'au CHANGEMENT de cible (pas au 1er affichage de l'onglet).
  let lastPath: string | null = null;
  $effect(() => {
    const p = path;
    if (p === lastPath) return;
    const hadPrevious = lastPath !== null;
    lastPath = p;
    filter = emptyFilter();
    similar = null;
    if (hadPrevious) inspector.clearTrackFilter();
  });

  // ── Contexte → vues (même construction que l'ancien TrackPanel) ──
  const ctx = $derived(file ? buildTrackContext(file, trackEnvOf(file)) : null);
  const views = $derived(ctx ? derivePistesViews(ctx) : null);
  const agg = $derived(views ? aggregateTracks(views.after) : null);
  // Colonnes élargies (Canaux, Débit, Détails) : valeurs de la source, hors modèle (pisteColumns.ts).
  const extras = $derived(file ? pisteExtrasOf(file.streams, file.stream_extras) : undefined);

  const externalRows = $derived(externalSubRows(file?.external_subs, langName));

  // ── Tête : ce que le fichier final contiendra, puis ce qui mérite l'attention ──
  const head = $derived(views ? tracksHead(views.after, externalRows.length, mode) : null);
  const alerts = $derived.by(() => {
    if (!views || !ctx || readonly || mode === "before") return [];
    return [
      ctx.audioUnmatched ? unmatchedText("audio", ctx.audioUnmatched) : "",
      ctx.subUnmatched ? unmatchedText("subtitle", ctx.subUnmatched) : "",
      views.after.some((t) => t.kind === "audio" && t.included) ? "" : "Le fichier final n'aura pas de son.",
      ...[...views.model.warnings.audio, ...views.model.warnings.subtitle].map((w) => w.message),
    ].filter(Boolean);
  });

  const focusIndex = $derived(inspector.trackFilter);
  const visible = $derived.by(() => {
    if (!views) return [];
    const list = applyFilterAndSort(views.after, filter, outputSort());
    return focusIndex === null ? list : list.filter((t) => t.index === focusIndex);
  });
  const filterLangs = $derived(agg ? sortedLangs(Object.keys(agg.byLang)) : []);

  // ── Sélection (ligne dont PisteProps affiche les propriétés) ──
  // Repart de zéro au changement de fichier. Sous la ligne : rien d'ouvert d'office, la liste se lit d'abord ; à côté
  // (fiche détaillée) : la 1ʳᵉ piste audio ou sous-titre à défaut de choix.
  let selectedIndex = $state<number | null>(null);
  // Large (fiche détaillée, ≥ 960 px) : propriétés à droite du tableau ; sinon elles s'ouvrent sous la ligne choisie.
  let splitW = $state(0);
  const wide = $derived(splitW >= 960);
  const selectedTrack = $derived(visible.find((t) => t.index === selectedIndex) ?? (wide ? (visible.find((t) => t.kind !== "video") ?? visible[0]) : null) ?? null);
  const selectedBefore = $derived(selectedTrack ? views?.before.get(selectedTrack.index) : undefined);
  $effect(() => {
    void path; // dépendance : nouveau fichier ⇒ nouvelle sélection
    selectedIndex = null;
  });

  // ── Même structure ──
  const similarCount = $derived(file ? encoder.similarFiles(file.path).length : 0);
  const corrected = $derived(file ? hasCorrections(encoder.correctionsOf(file.path)) : false);
  const sameAvailable = $derived(!encoder.encoding && corrected && similarCount > 0);
  const sameTitle = $derived.by(() => {
    if (encoder.encoding) return "Indisponible pendant un encodage";
    if (!corrected) return "Ce fichier n'a aucune correction à recopier";
    if (similarCount === 0) return "Aucun autre fichier prêt n'a exactement les mêmes pistes audio / sous-titres";
    return `Ouvre un aperçu des ${similarCount} fichier${similarCount > 1 ? "s" : ""} de même structure. Rien n'est modifié avant votre confirmation.`;
  });

  // ── Multi (B2b-3b) : lecture seule ──
  /** Fichier affiché seul (`null` = tous) ; repart de « Tous » dès que les cibles changent. */
  let fileFilter = $state<string | null>(null);
  /** Groupes dont l'état diffère du défaut (déplié si ≤ 3 fichiers, replié sinon). */
  let toggledGroups = $state<Set<string>>(new Set());
  const targetsKey = $derived(inspector.targets.join("\n"));
  let lastKey: string | null = null;
  $effect(() => {
    const k = targetsKey;
    if (k === lastKey) return;
    lastKey = k;
    fileFilter = null;
    toggledGroups = new Set();
  });

  const groupsOpenByDefault = $derived(inspector.targets.length <= 3);
  const groupOpen = (p: string) => groupsOpenByDefault !== toggledGroups.has(p);
  function toggleGroup(p: string) {
    const next = new Set(toggledGroups);
    if (!next.delete(p)) next.add(p);
    toggledGroups = next;
  }
  /** Tout déplier / replier : les cartes sont toujours dépliées en multi, ce sont les groupes qui bougent. */
  const setAllGroups = (openAll: boolean) =>
    (toggledGroups = openAll === groupsOpenByDefault ? new Set() : new Set(inspector.targets));

  const entries = $derived.by(() => {
    if (!multi) return [];
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.flatMap((p) => {
      const f = byPath.get(p);
      return f ? [fileTracksOf(f)] : [];
    });
  });
  const multiAgg = $derived(aggregateTracks(entries.flatMap((e) => e.views.after)));
  const multiWarnings = $derived(entries.reduce((n, e) => n + trackWarningCount(e.views.model), 0));
  const multiLangs = $derived(sortedLangs(Object.keys(multiAgg.byLang)));
  const fileOptions = $derived(entries.map((e) => ({ value: e.file.path, label: e.file.filename })));
  const filterActive = $derived(Boolean(filter.kinds?.length || filter.langs?.length || filter.warningsOnly));
  /** Groupes à afficher : fichier choisi, et — filtre de pistes actif — seulement ceux qui ont des pistes retenues. */
  const groups = $derived(
    entries
      .filter((e) => fileFilter === null || e.file.path === fileFilter)
      .map((e) => ({ ...e, shown: applyFilterAndSort(e.views.after, filter, outputSort()) }))
      .filter((g) => !filterActive || g.shown.length > 0),
  );

  // ── Effets : écriture dans le store (mêmes appels que TrackPanel) ──
  function commit(next: FileTrackEdits) {
    if (!file) return;
    // `setFileTrackEdits` retire l'entrée du fichier si plus rien n'est corrigé.
    encoder.setFileTrackEdits(file.path, normalizeTrackEdits(next, file.streams));
  }

  function changeLang(t: TrackView, lang: string) {
    if (!file || !ctx || readonly) return;
    const s = file.streams.find((x) => x.index === t.index);
    if (!s) return;
    if (s.codec_type === "video") {
      commit(setVideoLanguage(ctx.edits, s, lang));
      return;
    }
    const plan = planSetLang(ctx, s, lang, t.included);
    if (!plan) return;
    for (const c of plan.langChanges) {
      if (c.kind === "audio") encoder.setAudioOverride(file.path, c.index, c.lang);
      else encoder.setSubOverride(file.path, c.index, c.lang);
    }
    if (plan.changed) commit(plan.edits);
  }

  /** `null` = revenir à la région détectée ; "" = imposer « aucune région ». Audio et sous-titres. */
  function changeRegion(t: TrackView, region: string | null) {
    if (!file || readonly || t.kind === "video") return;
    if (region === null) encoder.clearRegionOverride(file.path, t.index);
    else encoder.setRegionOverride(file.path, t.index, region);
  }

  function changeName(t: TrackView, name: string) {
    if (!file || !ctx || readonly) return;
    const s = file.streams.find((x) => x.index === t.index);
    if (!s) return;
    if (s.codec_type === "video") commit(setVideoTitle(ctx.edits, s, name.trim(), trackAutoTitle(s, ctx)));
    else commit(setTitleEdits(ctx, s, name));
  }

  function removeExternal(trackPath: string) {
    if (file && !readonly) filesStore.removeExternalSub(file.path, trackPath);
  }

  function changeIncluded(t: TrackView, on: boolean) {
    if (!file || !ctx || readonly || t.kind === "video") return;
    const s = file.streams.find((x) => x.index === t.index);
    if (s) commit(setIncludedEdits(ctx, s, on));
  }

  // Ordre de sortie : seulement sur la liste complète (un filtre masque des pistes : « avant / après » y serait ambigu),
  // en mode Sortie / Différences (en « Source », on voit la source), et sur un fichier encore modifiable.
  const filterIsEmpty = $derived(!filter.kinds?.length && !filter.langs?.length && !filter.warningsOnly && !filter.includedOnly);
  /** Liste complète : ni filtre, ni piste isolée. */
  const whole = $derived(filterIsEmpty && focusIndex === null);
  const reorderable = $derived(!readonly && mode !== "before" && whole);

  function changeMove(from: number, to: number, side: "before" | "after") {
    if (!file || !ctx || readonly) return;
    const next = moveTrackEdits(ctx, from, to, side);
    if (next) commit(next);
  }

  function changeFlag(t: TrackView, flag: TrackFlag, value: boolean) {
    if (!file || !ctx || !views || readonly) return;
    const s = file.streams.find((x) => x.index === t.index);
    const next = s ? planFlagEdit(ctx, views.model, s, flag, value) : null;
    if (next) commit(next);
  }

  // ── Menu contextuel d'une piste (mono) : les mêmes actions que la ligne et PisteProps, au même endroit ──
  let lines = $state<ReturnType<typeof TrackLines> | null>(null);
  let splitEl = $state<HTMLElement | null>(null);
  const toggleTrack = (i: number) => (selectedIndex = !wide && selectedIndex === i ? null : i);
  /** Renommer : ouvre les réglages de la piste, titre sélectionné. */
  async function renameTrack(i: number) {
    selectedIndex = i;
    await tick();
    splitEl?.querySelector<HTMLInputElement>(`#piste-${i}-name`)?.select();
  }

  // ── Sous-titres : recherche en ligne ──
  const canSearch = $derived(openSubtitlesSettings.enabled && openSubtitlesSettings.configured);
  function searchSubtitles() {
    if (!canSearch) void windows.open({ id: "settings-opensubtitles" });
    else if (file) subtitleFinder.open([file]);
  }

  /** Ce qui n'est pas la liste complète du fichier final : le dire, et permettre d'y revenir. */
  const partial = $derived(
    focusIndex !== null ? { text: `Piste ${focusIndex} seulement`, back: "Tout afficher", reset: () => inspector.clearTrackFilter() }
    : !filterIsEmpty ? { text: "Liste filtrée", back: "Tout afficher", reset: () => (filter = emptyFilter()) }
    : mode !== "after" ? { text: mode === "before" ? "Pistes du fichier source" : "Différences avec la source", back: "Voir le fichier final", reset: () => (mode = "after") }
    : null,
  );
  let trackMenu = $state<{ x: number; y: number; track: TrackView } | null>(null);
  /** Sous-menu ouvert (« lang »). */
  let trackSub = $state<string | null>(null);
  function openTrackMenu(e: MouseEvent, t: TrackView) {
    trackSub = null;
    trackMenu = { ...menuPoint(e), track: t };
  }
  /** Ferme le menu puis exécute l'action. */
  function act(fn: () => void) {
    trackMenu = null;
    trackSub = null;
    fn();
  }
  /** Clic droit › Extraire… : arguments lus AVANT de fermer le menu (ses `@const` ne valent plus rien ensuite). */
  function extractTrack(f: AppFile | null, streamIndex: number) {
    const rank = f ? subtitleRankOf(f.streams, streamIndex) : null;
    trackMenu = null;
    trackSub = null;
    if (f && rank !== null) void extraction.openForTrack(f.path, rank);
  }
  /** Piste à jour (le menu reste ouvert pendant que les vues se recalculent). */
  const menuTrack = $derived(trackMenu ? (views?.after.find((t) => t.index === trackMenu!.track.index) ?? trackMenu.track) : null);
</script>

{#if multi}
  <div class="flex flex-col">
    <PistesHeader
      {mode}
      onModeChange={(m) => (mode = m)}
      trackCount={multiAgg.count}
      langCount={multiAgg.languages.length}
      warningCount={multiWarnings}
      onExpandAll={() => setAllGroups(true)}
      onCollapseAll={() => setAllGroups(false)}
      anyOpen={inspector.targets.some(groupOpen)}
      {filter}
      onFilterChange={(f) => (filter = f)}
      languages={multiLangs}
      {fileFilter}
      fileFilterOptions={fileOptions}
      onFileFilterChange={(v) => (fileFilter = v)}
    />

    {#each groups as g (g.file.path)}
      <PisteGroup
        file={g.file}
        tracks={g.shown}
        trackTotal={g.views.after.length}
        {mode}
        expanded={fileFilter !== null || groupOpen(g.file.path)}
        onToggleGroup={() => toggleGroup(g.file.path)}
        onEditFile={() => inspector.focusSingle(g.file.path)}
        warningsCount={trackWarningCount(g.views.model)}
        size={g.file.size_mb > 0 ? formatSize(g.file.size_mb) : "—"}
        before={g.views.before}
        extras={pisteExtrasOf(g.file.streams, g.file.stream_extras)}
        warningsOf={(t) => trackWarningMessages(g.views.model, t)}
        externalSubs={externalSubRows(g.file.external_subs, langName)}
        editable={g.file.status === "ready"}
        onIncludedChange={(t, on) => setTrackIncluded(g, t, on)}
        onFlagChange={(t, flag, v) => setTrackFlag(g, t, flag, v)}
      />
    {:else}
      <p class="m-0 py-4 text-center text-meta text-subtext">Aucune piste ne correspond au filtre.</p>
    {/each}
  </div>
{:else if file && ctx && views && agg}
  <div>
    {#if resultSummaryKind(file)}
      <!-- Le rapport de fin vit dans l'onglet Infos (ResultReport) : ici, un simple renvoi. -->
      <div class="flex flex-col items-start gap-3 border-b border-border p-4">
        <Note>{file.status === "error" ? "Cet encodage a échoué" : "Ce fichier est encodé"} : ses pistes ne sont plus modifiables. Le résultat est dans Avancé › Infos.</Note>
        <Button size="sm" variant="secondary" onclick={() => inspector.setActiveTab("infos")}>Voir le résultat</Button>
      </div>
    {:else}
      <div class="flex flex-col">
        {#if head}
          <header class="pt-head">
            <div class="pt-sum">
              <p class="pt-title">{head.title}</p>
              <p class="pt-note">{head.note}</p>
              {#each alerts as a (a)}<p class="pt-note pt-note--warn">{a}</p>{/each}
            </div>
            <TracksMenu
              {mode} onModeChange={(m) => (mode = m)}
              {filter} onFilterChange={(f) => (filter = f)} languages={filterLangs}
              {syncItems} syncDisabledTitle={syncReason} onSync={syncByKey}
              {sameAvailable} {sameTitle} onSame={(at) => (similar = at)}
            />
          </header>
        {/if}

        {#if lockedNote(file.status)}
          <div class="border-b border-border px-4 py-2"><Note>{lockedNote(file.status)}</Note></div>
        {/if}

        {#if partial}
          <div class="pt-partial"><span>{partial.text}</span><Button size="sm" variant="ghost" onclick={partial.reset}>{partial.back}</Button></div>
        {/if}

        {#key file.path}
          <!-- Large (fiche détaillée) : liste à gauche, réglages de la piste à droite ; sinon sous la ligne ouverte. -->
          <div class="pt-split" bind:clientWidth={splitW} bind:this={splitEl}>
            <TrackLines
              bind:this={lines}
              tracks={visible}
              {mode}
              before={views.before}
              {extras}
              editable={!readonly}
              {whole}
              {reorderable}
              opened={selectedTrack?.index ?? null}
              inline={!wide}
              onToggle={toggleTrack}
              onIncludedChange={changeIncluded}
              onFlagChange={changeFlag}
              onRename={(t) => void renameTrack(t.index)}
              onMove={changeMove}
              onContextMenu={openTrackMenu}
              warningsOf={(t) => trackWarningMessages(views.model, t)}
              label="Pistes de {file.filename}"
              detail={propsPanel}
              {subtitleActions}
              externals={whole && mode !== "before" ? externals : undefined}
              externalCount={externalRows.length}
            />
            {#if selectedTrack && wide}<div class="pt-props">{@render propsPanel()}</div>{/if}
          </div>
          {#snippet subtitleActions()}
            {#if search && openSubtitlesSettings.enabled}
              <Button size="sm" variant="ghost" title={canSearch ? "Chercher sur OpenSubtitles ; rien n'est téléchargé avant votre validation" : "Recherche à configurer dans Paramètres › OpenSubtitles"} onclick={searchSubtitles}>Rechercher…</Button>
            {/if}
            {#if !readonly}
              <Button size="sm" variant="ghost" title="Ajouter un fichier .srt ou .ass, avec aperçu sur la vidéo" onclick={() => void addSubtitleFile(file.path)}>Ajouter…</Button>
            {/if}
          {/snippet}
          {#snippet externals()}
            <ExternalSubRows lines rows={externalRows} onRemove={readonly ? undefined : removeExternal} onSync={readonly ? undefined : (p) => syncExternal(file, p)} />
          {/snippet}
          {#snippet propsPanel()}
            {#if selectedTrack}
              {@const t = selectedTrack}
              <PisteProps
                track={mode === "before" ? (selectedBefore ?? t) : t}
                {mode}
                editable={!readonly}
                extra={extras?.get(t.index)}
                onLangChange={(lang) => changeLang(t, lang)}
                onRegionChange={(region) => changeRegion(t, region)}
                detectedRegion={(selectedBefore ?? t).region}
                onNameChange={(name) => changeName(t, name)}
                onFlagChange={(flag, value) => changeFlag(t, flag, value)}
                onSync={readonly || t.kind === "video" ? undefined : () => (t.kind === "audio" ? syncAudio(file, t.index) : syncSub(file, t.index))}
              />
            {/if}
          {/snippet}
        {/key}
      </div>
    {/if}
  </div>

  {#if similar}
    <SimilarApplyModal {file} position={similar} onclose={() => (similar = null)} />
  {/if}

  {#if trackMenu && menuTrack}
    {@const t = menuTrack}
    {@const edit = !readonly && mode !== "before"}
    {@const f = file}
    <Menu x={trackMenu.x} y={trackMenu.y} label="Piste {t.index}" sub={trackSub} flyLabel="Langue"
      onclose={() => { trackMenu = null; trackSub = null; }}>
      <div class="tm-head">
        <span class="truncate">Piste {t.index} · {KIND_LABEL[t.kind]}</span>
        <span class="tm-sub">{[langName(langCode(t.lang)), t.title].filter(Boolean).join(" · ")}</span>
      </div>
      <MenuSeparator />
      {#if t.kind !== "video"}
        <MenuItem reserve="icon" checked={!isExcluded(t)} disabled={!edit} onclick={() => act(() => changeIncluded(t, isExcluded(t)))}>Garder dans le fichier final</MenuItem>
        {#each applicableFlags(t.kind) as flag (flag)}
          {@const on = flagValue(t, flag)}
          <MenuItem reserve="icon" checked={on} disabled={!edit} title={flagDef(flag).hint} onclick={() => act(() => changeFlag(t, flag, !on))}>{roleLabel(t.kind, flag)}</MenuItem>
        {/each}
        <MenuSeparator />
      {/if}
      <MenuItem reserve="check" hint="F2" disabled={!edit} onclick={() => act(() => void renameTrack(t.index))}>
        <Pencil class="ico-sm shrink-0" /> Renommer
      </MenuItem>
      <MenuItem reserve="check" sub="lang" expanded={trackSub === "lang"} disabled={!edit} value={langCode(t.lang)} onclick={() => (trackSub = "lang")}>
        <Languages class="ico-sm shrink-0" /> Langue
      </MenuItem>
      {#if t.kind !== "video"}
        <MenuItem reserve="check" disabled={!edit} onclick={() => act(() => (t.kind === "audio" ? syncAudio(f, t.index) : syncSub(f, t.index)))}>
          <Timer class="ico-sm shrink-0" /> Synchroniser…
        </MenuItem>
      {/if}
      {#if t.kind === "subtitle"}
        <!-- Extraire cette piste : panneau d'extraction ouvert sur ce fichier, seule cette piste cochée (rien ne part sans confirmation). -->
        <MenuItem reserve="check" disabled={!f || subtitleRankOf(f.streams, t.index) === null} title="Ouvrir le panneau d'extraction avec cette seule piste cochée"
          onclick={() => extractTrack(f, t.index)}>
          <FileDown class="ico-sm shrink-0" /> Extraire…
        </MenuItem>
      {/if}
      {#if t.kind !== "video"}
        <MenuSeparator />
        <MenuItem reserve="check" hint="Alt+↑" disabled={!lines?.canStep(t.index, -1)} title={reorderable ? undefined : "Ordre modifiable sur la liste complète"} onclick={() => act(() => void lines?.step(t.index, -1))}>
          <ArrowUp class="ico-sm shrink-0" /> Monter
        </MenuItem>
        <MenuItem reserve="check" hint="Alt+↓" disabled={!lines?.canStep(t.index, 1)} title={reorderable ? undefined : "Ordre modifiable sur la liste complète"} onclick={() => act(() => void lines?.step(t.index, 1))}>
          <ArrowDown class="ico-sm shrink-0" /> Descendre
        </MenuItem>
      {/if}
      {#snippet fly()}
        {#each langOptions(LANG_ORDER, t.lang) as code (code)}
          <MenuItem checked={langCode(t.lang) === code} value={code} onclick={() => act(() => changeLang(t, code))}>{langName(code)}</MenuItem>
        {/each}
      {/snippet}
    </Menu>
  {/if}
{/if}
<style>
  /* Tête : le résultat d'abord, en un regard. */
  .pt-head { display: flex; align-items: flex-start; gap: var(--sp-4); padding: var(--sp-5) var(--sp-4) var(--sp-5) var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .pt-sum { flex: 1; min-width: 0; }
  .pt-title { margin: 0; font-size: var(--fs-subtitle); line-height: 22px; font-weight: 600; color: var(--color-text); }
  .pt-note { margin: 0; font-size: var(--fs-xs); line-height: 17px; color: var(--color-subtext); }
  .pt-note--warn { color: var(--color-warning); }
  .pt-partial { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); padding: var(--sp-2) var(--sp-4) var(--sp-2) var(--sp-6); border-bottom: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-text); }
  /* Tableau et propriétés : empilés dans l'inspecteur ; côte à côte quand il est large (fiche détaillée). */
  .pt-split { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; }
  @container inspector (min-width: 960px) {
    .pt-split { grid-template-columns: minmax(0, 1.7fr) minmax(320px, 1fr); }
    .pt-props { align-self: stretch; border-left: 1px solid var(--color-border); }
    .pt-props :global(.props) { position: sticky; top: 0; border-top: 0; }
  }
  /* En-tête du menu d'une piste : même grammaire que celui d'un fichier (nom, puis sous-ligne estompée). */
  .tm-head { display: flex; flex-direction: column; gap: 1px; padding: var(--sp-3) var(--sp-4); min-width: 0; }
  .tm-head > span:first-child { font-size: var(--fs-sm); font-weight: 500; color: var(--color-text); }
  .tm-sub { font-size: var(--fs-xs); color: var(--color-subtext2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
