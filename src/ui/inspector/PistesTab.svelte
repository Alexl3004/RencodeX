<!--
  PistesTab — onglet Pistes de l'inspecteur (lot B2b-3a) : remplace TrackPanel.svelte dans InspectorPanel.
  · Large (fiche détaillée, container « inspector » ≥ 960 px) : PisteTable et PisteProps côte à côte.
  · Mono (1 cible) : PistesHeader + PisteTable (une ligne par piste, façon « Pistes, chapitres et balises » de
    MKVToolNix : Copier · Type · Codec · Langue · Nom · ID · Défaut · Forcé) ; Défaut / Forcé s'éditent dans
    la ligne, et PisteProps (sous le tableau) montre Langue, Nom et indicateurs de la piste sélectionnée.
  · Multi (≥ 2, B2b-3b) : un PisteGroup par fichier cible ; Copier / Défaut / Forcé s'éditent dans chaque
    groupe (fichiers « prêts » uniquement ; renommage et langue restent en mono). Groupes repliés d'office au-delà de 3 fichiers. « Éditer » → `inspector.focusSingle`.
    Le mode Source / Sortie / Différences et le filtre de pistes sont globaux (tous les groupes).
  · Inline dans le tableau : activer / désactiver une piste (colonne Copier), Défaut / Forcé, renommer au
    double-clic (ou F2) sur le nom.
  · Sous-titres externes (`file.external_subs`, hors flux de la source) : listés sous le tableau (`ExternalSubRows`),
    retirables tant que le fichier est modifiable ; comptés dans le verdict « Sous-titres » (mono et multi).
  · Fichier terminé / en erreur : le résumé du résultat (comme avant), jamais l'édition.
  · Contexte et vues : `pistesContext.ts` (même construction que l'ancien `ctx_` de TrackPanel).
  · Effets : INLINE (≈ 10 lignes, voir `commit` / `changeLang`) — l'historique est tenu par les
    wrappers `recorded()` du store. Mêmes écritures que TrackPanel : corrections de pistes
    (`setFileTrackEdits`) et langues corrigées (`setAudioOverride` / `setSubOverride`).
  · `inspector.trackFilter` (posé par l'avertissement de l'onglet Infos) : une seule piste est
    affichée, avec un bouton « Tout afficher ».
-->
<script lang="ts">
  import { ArrowDown, ArrowUp, FileDown, Flag, Languages, Pencil, Star, Timer, X } from "@lucide/svelte";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import { subtitleRankOf } from "#lib/subtitles/trackDelayModel";
  import { Badge, Button, Menu, MenuItem, MenuSeparator, Note } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import SimilarApplyModal from "#components/modals/SimilarApplyModal.svelte";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import { addSubtitleFile } from "#lib/sync/addSubtitleFile";
  import { shortDelay, syncEntries, syncUnavailableReason } from "#lib/inspector/syncEntries";
    import PisteProps from "./PisteProps.svelte";
  import PisteTable from "./PisteTable.svelte";
  import PisteGroup from "./PisteGroup.svelte";
  import ExternalSubRows from "./ExternalSubRows.svelte";
  import PistesHeader from "./PistesHeader.svelte";
  import ConfigSection from "./ConfigSection.svelte";
  import ConfigRow from "./ConfigRow.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { externalSubRows } from "#lib/inspector/externalSubsModel";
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
  import { moveTrackEdits, planSetLang, setIncludedEdits, setTitleEdits, stepTrackEdits } from "#lib/inspector/tracksEdits";
  import { applyFilterAndSort, emptyFilter, outputSort, type TrackFilter } from "#lib/inspector/tracksFilters";

  // `ghost` : aucune cible → même structure que le mono (verdict, PistesHeader, PisteTable vide), valeurs « — », rien d'actif.
  let { ghost = false }: { ghost?: boolean } = $props();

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

  // ── Résultat (maquette L2-04) : ce que la sortie gardera, ce qui est retiré, les pistes par défaut ──
  const result = $derived.by(() => {
    if (!views) return null;
    const out = views.after.filter((t) => t.kind !== "video");
    const kept = out.filter((t) => !isExcluded(t));
    const a = kept.filter((t) => t.kind === "audio").length;
    const st = kept.filter((t) => t.kind === "subtitle").length + externalRows.length;
    const removed = out.filter((t) => isExcluded(t)).map((t) => [langCode(t.lang), t.codec, t.title].filter(Boolean).join(" · "));
    const def = kept.filter((t) => flagValue(t, "default"));
    const defAudio = def.filter((t) => t.kind === "audio").map((t) => langCode(t.lang));
    const defSub = def.filter((t) => t.kind === "subtitle").map((t) => langCode(t.lang));
    return {
      aside: [`${a} audio`, `${st} sous-titre${st > 1 ? "s" : ""}`].join(" · "),
      removed: removed.join(", "),
      defaults: [defAudio.length ? `Audio ${defAudio.join(", ")}` : "", defSub.length ? `Sous-titres ${defSub.join(", ")}` : ""].filter(Boolean).join(" · "),
    };
  });

  /** Plusieurs pistes audio gardées, aucune par défaut (en Sortie : ce que fera le fichier encodé). */
  const noDefaultAudio = $derived(!readonly && !!views?.model.warnings.audio.some((w) => w.code === "no_default"));

  /** Pourquoi toutes les pistes d'un type sont gardées : aucune ne correspond aux langues demandées. */
  const unmatchedText = (langs: ReadonlySet<string>) =>
    `Tout est gardé : ${langs.size > 0 ? `aucune piste en ${[...langs].map(langName).join(", ")}` : "aucune langue choisie"}`;

  const focusIndex = $derived(inspector.trackFilter);
  const visible = $derived.by(() => {
    if (!views) return [];
    const sorted = applyFilterAndSort(views.after, filter, outputSort());
    // Affichage seulement : ce qu'on vient régler (audio, sous-titres) d'abord, la vidéo en dernier.
    const list = [...sorted.filter((t) => t.kind !== "video"), ...sorted.filter((t) => t.kind === "video")];
    return focusIndex === null ? list : list.filter((t) => t.index === focusIndex);
  });
  const filterLangs = $derived(agg ? sortedLangs(Object.keys(agg.byLang)) : []);

  // ── Sélection (ligne dont PisteProps affiche les propriétés) ──
  // Repart de zéro au changement de fichier ; par défaut (ou si la piste sélectionnée est filtrée) : la 1ʳᵉ visible.
  let selectedIndex = $state<number | null>(null);
  // Large (fiche détaillée, ≥ 960 px) : propriétés à droite du tableau ; sinon elles s'ouvrent sous la ligne choisie.
  let splitW = $state(0);
  const wide = $derived(splitW >= 960);
  const selectedTrack = $derived(visible.find((t) => t.index === selectedIndex) ?? visible[0] ?? null);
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
  const reorderable = $derived(!readonly && mode !== "before" && filterIsEmpty && focusIndex === null);

  function changeMove(from: number, to: number, side: "before" | "after") {
    if (!file || !ctx || readonly) return;
    const next = moveTrackEdits(ctx, from, to, side);
    if (next) commit(next);
  }

  function changeStep(t: TrackView, delta: -1 | 1) {
    if (!file || !ctx || readonly) return;
    const next = stepTrackEdits(ctx, t.index, delta);
    if (next) commit(next);
  }

  function changeFlag(t: TrackView, flag: TrackFlag, value: boolean) {
    if (!file || !ctx || !views || readonly) return;
    const s = file.streams.find((x) => x.index === t.index);
    const next = s ? planFlagEdit(ctx, views.model, s, flag, value) : null;
    if (next) commit(next);
  }

  // ── Menu contextuel d'une piste (mono) : les mêmes actions que la ligne et PisteProps, au même endroit ──
  let table = $state<{ renameTrack: (index: number) => void } | null>(null);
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
  const menuCanStep = $derived(!!menuTrack && reorderable && menuTrack.kind !== "video");
  const menuSiblings = $derived(menuTrack ? visible.filter((t) => t.kind === menuTrack.kind) : []);
  const menuPos = $derived(menuTrack ? menuSiblings.findIndex((t) => t.index === menuTrack.index) : -1);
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
      mono={false}
      sameStructureAvailable={false}
      onApplySameStructure={() => {}}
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
{:else if ghost}
  <div class="flex flex-col">
    <PistesHeader
      {mode}
      onModeChange={() => {}}
      showExpand={false}
      showSummary={false}
      trackCount={0}
      langCount={0}
      warningCount={0}
      filter={emptyFilter()}
      onFilterChange={() => {}}
      languages={[]}
      mono={true}
      sameStructureAvailable={false}
      onApplySameStructure={() => {}}
      disabled
    />
    <PisteTable tracks={[]} {mode} variant="lines" label="Pistes" emptyText="—" />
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
        <PistesHeader
          {mode}
          onModeChange={(m) => (mode = m)}
          showExpand={false}
          showSummary={false}
          trackCount={agg.count}
          langCount={agg.languages.length}
          warningCount={trackWarningCount(views.model)}
          {filter}
          onFilterChange={(f) => (filter = f)}
          languages={filterLangs}
          mono={true}
          sameStructureAvailable={sameAvailable}
          sameStructureTitle={sameTitle}
          onApplySameStructure={(pos) => (similar = pos)}
          {syncItems}
          syncDisabledTitle={syncReason}
          onSync={syncByKey}
        />

        {#if file && lockedNote(file.status)}
          <div class="border-b border-border px-3 py-2"><Note>{lockedNote(file.status)}</Note></div>
        {/if}

        {#if focusIndex !== null}
          <div class="flex items-center gap-2 border-b border-border px-3 py-2">
            <Badge tone="muted">Piste #{focusIndex} seulement</Badge>
            <Button size="sm" variant="ghost" onclick={() => inspector.clearTrackFilter()}>
              <X class="ico" aria-hidden="true" /> Tout afficher
            </Button>
          </div>
        {/if}

        {#key file.path}
          <!-- Large (fiche détaillée) : tableau à gauche, propriétés de la piste à droite ; sinon empilés. -->
          <div class="pt-split" bind:clientWidth={splitW}>
          <div class="pt-table">
          <PisteTable
            bind:this={table}
            variant="lines"
            detail={wide ? undefined : props}
            tracks={visible}
            {mode}
            before={views.before}
            editable={!readonly}
            selected={selectedTrack?.index ?? null}
            onSelect={(i) => (selectedIndex = i)}
            {extras}
            onFlagChange={changeFlag}
            onIncludedChange={changeIncluded}
            onNameChange={changeName}
            {reorderable}
            onMove={changeMove}
            onStep={changeStep}
            onContextMenu={openTrackMenu}
            warningsOf={(t) => trackWarningMessages(views.model, t)}
            label="Pistes de {file.filename}"
            {headAside}
          />
          </div>
          {#snippet headAside(kind: TrackView["kind"])}
            {#if kind === "audio" && noDefaultAudio}
              <span class="pt-warn" title="Aucune piste audio par défaut : le lecteur choisira à votre place">Aucune piste par défaut</span>
            {:else if kind === "subtitle" && !readonly}
              <Button variant="bare" class="pt-add" title="Ajouter un sous-titre externe (.srt / .ass) avec aperçu vidéo" onclick={() => void addSubtitleFile(file.path)}>Ajouter un fichier…</Button>
            {/if}
          {/snippet}
          {#snippet props(_t: TrackView)}{@render propsPanel()}{/snippet}
          {#if selectedTrack && wide}
            <div class="pt-props">{@render propsPanel()}</div>
          {/if}
          {#snippet propsPanel()}
          {#if selectedTrack}
            <PisteProps
                track={mode === "before" ? (selectedBefore ?? selectedTrack) : selectedTrack}
                {mode}
                editable={!readonly}
                onLangChange={(lang) => changeLang(selectedTrack, lang)}
                onRegionChange={(region) => changeRegion(selectedTrack, region)}
                detectedRegion={(selectedBefore ?? selectedTrack).region}
                onNameChange={(name) => changeName(selectedTrack, name)}
                onFlagChange={(flag, value) => changeFlag(selectedTrack, flag, value)}
                onSyncAudio={file && selectedTrack.kind === "audio" && !readonly ? () => syncAudio(file, selectedTrack.index) : undefined}
                onSyncSub={file && selectedTrack.kind === "subtitle" && !readonly ? () => syncSub(file, selectedTrack.index) : undefined}
              />
          {/if}
          {/snippet}
          </div>
        {/key}
        <ExternalSubRows rows={externalRows} onRemove={readonly ? undefined : removeExternal} onSync={readonly || !file ? undefined : (p) => syncExternal(file, p)} />
        {#if !readonly}
          <!-- Légende des gestes et des drapeaux de la liste (les icônes étoile / drapeau n'ont pas de libellé). -->
          <p class="pt-legend">
            {#if reorderable}Glissez une piste pour changer l'ordre.{" "}{/if}L'étoile <Star class="pt-legend-ico" aria-hidden="true" /> la met par défaut, le drapeau <Flag class="pt-legend-ico" aria-hidden="true" /> la marque forcée.
          </p>
        {/if}
        {#if result}
          <ConfigSection title="Résultat" flush>
            {#snippet actions()}{result.aside}{/snippet}
            <ConfigRow label="Retirée" value={result.removed || "Aucune"} muted={!result.removed} />
            {#if ctx?.audioUnmatched}
              <ConfigRow label="Audio" value={unmatchedText(ctx.audioUnmatched)} muted />
            {/if}
            {#if ctx?.subUnmatched}
              <ConfigRow label="Sous-titres" value={unmatchedText(ctx.subUnmatched)} muted />
            {/if}
            <ConfigRow label="Par défaut" value={result.defaults || "Aucune"} muted={!result.defaults} />
          </ConfigSection>
        {/if}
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
        <MenuItem reserve="icon" checked={!isExcluded(t)} disabled={!edit} onclick={() => act(() => changeIncluded(t, isExcluded(t)))}>Copier dans la sortie</MenuItem>
        {#each applicableFlags(t.kind) as flag (flag)}
          {@const on = flagValue(t, flag)}
          <MenuItem reserve="icon" checked={on} disabled={!edit} title={flagDef(flag).hint} onclick={() => act(() => changeFlag(t, flag, !on))}>{flagDef(flag).label}</MenuItem>
        {/each}
        <MenuSeparator />
      {/if}
      <MenuItem reserve="check" hint="F2" disabled={!edit} onclick={() => act(() => table?.renameTrack(t.index))}>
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
        <MenuItem reserve="check" hint="Alt+↑" disabled={!menuCanStep || menuPos <= 0} title={menuCanStep ? undefined : "Ordre modifiable sur la liste complète, en mode Sortie"} onclick={() => act(() => changeStep(t, -1))}>
          <ArrowUp class="ico-sm shrink-0" /> Monter
        </MenuItem>
        <MenuItem reserve="check" hint="Alt+↓" disabled={!menuCanStep || menuPos < 0 || menuPos >= menuSiblings.length - 1} title={menuCanStep ? undefined : "Ordre modifiable sur la liste complète, en mode Sortie"} onclick={() => act(() => changeStep(t, 1))}>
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
  .pt-legend {
    margin: 0; padding: var(--sp-5) var(--sp-6); border-bottom: 1px solid var(--color-border);
    font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext);
  }
  .pt-warn { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--color-warning); }
  .pt-table :global(.btn-bare.pt-add) { font-size: var(--fs-xs); color: var(--color-subtext); }
  .pt-table :global(.btn-bare.pt-add:hover) { color: var(--color-text); text-decoration: underline; }
  .pt-legend :global(.pt-legend-ico) { display: inline; width: 12px; height: 12px; vertical-align: -2px; }
  /* Tableau et propriétés : empilés dans l'inspecteur ; côte à côte quand il est large (fiche détaillée). */
  .pt-split { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; }
  @container inspector (min-width: 960px) {
    .pt-split { grid-template-columns: minmax(0, 1.7fr) minmax(320px, 1fr); }
    .pt-props { position: sticky; top: 0; border-left: 1px solid var(--color-border); }
    .pt-props :global(.props) { border-top: 0; }
  }
  /* En-tête du menu d'une piste : même grammaire que celui d'un fichier (nom, puis sous-ligne estompée). */
  .tm-head { display: flex; flex-direction: column; gap: 1px; padding: var(--sp-3) var(--sp-4); min-width: 0; }
  .tm-head > span:first-child { font-size: var(--fs-sm); font-weight: 500; color: var(--color-text); }
  .tm-sub { font-size: var(--fs-xs); color: var(--color-subtext2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
