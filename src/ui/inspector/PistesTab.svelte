<!--
  PistesTab — onglet Pistes de l'inspecteur.
  · Un fichier : ce que la sortie contiendra (une phrase, puis les alertes), le menu « ••• » (TracksMenu : caler, fichiers
    semblables, source / différences, filtre), et la liste TrackLines. Les réglages d'une piste (PisteProps) s'ouvrent au clic
    sous sa ligne ; dans la fiche détaillée (`inFiche`), à la place de la liste de son type.
  · Sous-titres : « Rechercher… » (OpenSubtitles) et « Ajouter… » sur leur titre ; ceux qui viennent d'un fichier (ajoutés,
    ou trouvés à côté de la vidéo et proposés décochés) sont listés avec eux (SubtitleFileLines).
  · Plusieurs fichiers : TrackGroups (fichiers aux mêmes pistes réglés ensemble).
  · Fichier terminé / en erreur : un renvoi vers le résultat, jamais l'édition.
  · Contexte et vues : `pistesContext.ts` ; écritures : `fileTracks.ts` (partagées avec TrackGroups). L'historique est tenu par les
    wrappers `recorded()` du store.
  · `inspector.trackFilter` (posé par l'avertissement de « Fichier source ») : une seule piste est affichée, avec un bouton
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
  import { inFiche } from "#components/fiche/ficheContext";
  import PisteProps from "./PisteProps.svelte";
  import TrackLines from "./TrackLines.svelte";
  import TracksMenu from "./TracksMenu.svelte";
  import SubtitleFileLines from "./SubtitleFileLines.svelte";
  import TrackGroups from "./TrackGroups.svelte";
  import TracksHead from "./TracksHead.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { addedSubRows, sideLeftText, sideSubRows } from "#lib/inspector/subtitleFilesModel";
  import { sideSubs } from "#lib/subtitles/sideSubs.svelte";
  import { fileAlerts } from "#lib/inspector/trackGroupsModel";
  import { roleLabel, tracksHead } from "#lib/inspector/trackLinesModel";
  import { subtitleFinder } from "#lib/subtitles/subtitleFinder.svelte";
  import { openSubtitlesSettings } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { LANG_ORDER, langName, sortedLangs } from "#lib/stores/naming";
  import { resultSummaryKind } from "#lib/stores/encoding/resultSummary";
  import { hasCorrections } from "#lib/stores/files/sameStructure";
  import { normalizeTrackEdits } from "#lib/stores/encoding/trackEdits";
  import type { AppFile } from "#lib/stores/types";
  import { tracksEditable } from "#lib/stores/encoding/fileEvents";
  import { lockedNote } from "#lib/inspector/liveModel";
  import { applicableFlags, flagDef, flagValue, isExcluded, langCode, langOptions, KIND_LABEL, type PisteCardMode, type TrackFlag } from "#lib/inspector/pisteCardModel";
  import { buildTrackContext, derivePistesViews, trackWarningMessages } from "#lib/inspector/pistesContext";
  import { setTrackFlag, setTrackIncluded, setTrackLang, setTrackRegion, setTrackTitle, trackEnvOf } from "#lib/inspector/fileTracks";
  import { pisteExtrasOf } from "#lib/inspector/pisteColumns";
  import { aggregateTracks, externalDefaults, type TrackView } from "#lib/inspector/tracksModel";
  import { moveTrackEdits } from "#lib/inspector/tracksEdits";
  import { applyFilterAndSort, emptyFilter, outputSort, type TrackFilter } from "#lib/inspector/tracksFilters";

  /** Fiche détaillée : Audio et Sous-titres côte à côte, sans défilement. */
  const fiche = inFiche();

  // ── Cible ──
  const multi = $derived(inspector.targets.length > 1);
  const path = $derived(inspector.targets[0] ?? null);
  const file = $derived(path ? (encoder.files.find((f) => f.path === path) ?? null) : null);
  const readonly = $derived(file !== null && !tracksEditable(file));

  // ── État local ──
  let mode = $state<PisteCardMode>("after");
  let filter = $state<TrackFilter>(emptyFilter());
  let similar = $state<{ x: number; y: number } | null>(null);
  // Calage d'une piste : affiché en place dans la zone centrale (store `syncView`, voir SyncHost).
  const syncAudio = (f: AppFile, streamIndex: number) => syncView.open({ kind: "audio", path: f.path, streamIndex });
  const syncSub = (f: AppFile, streamIndex: number) => syncView.open({ kind: "subtitle", path: f.path, streamIndex });
  // Bouton « Synchroniser » de l'en-tête : toutes les pistes calables du fichier (audio, sous-titres internes et externes).
  const syncList = $derived(file ? syncEntries(file, encoder.trackEdits[file.path], langName) : []);
  const syncItems = $derived(syncList.map((e) => ({ key: e.key, label: e.label, value: e.delayMs !== 0 ? shortDelay(e.delayMs) : undefined })));
  const syncReason = $derived(file ? syncUnavailableReason(file, syncList) : null);
  function syncByKey(key: string) {
    const e = syncList.find((x) => x.key === key);
    if (e) syncView.open(e.request);
  }

  // Filtre, dépliage et aperçu repartent de zéro quand le fichier cible change. Le filtre de piste
  // posé par « Fichier source » n'est effacé qu'au CHANGEMENT de cible (pas au 1er affichage de l'onglet).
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

  // ── Sous-titres venus d'un fichier : ajoutés à la main, puis trouvés à côté de la vidéo (relus à chaque fichier ouvert) ──
  $effect(() => { if (!multi && path) void sideSubs.refresh([path]); });
  const subSource = $derived(file && ctx && views ? { file, side: readonly ? [] : sideSubs.of(file.path), after: views.after, defaults: externalDefaults(ctx, views.model.subtitle) } : null);
  const addedRows = $derived(subSource ? addedSubRows(subSource) : []);
  const sideRows = $derived(subSource ? sideSubRows([subSource], () => null) : []);
  let openedSub = $state<string | null>(null);

  // ── Tête : ce que le fichier final contiendra, puis ce qui mérite l'attention ──
  const head = $derived(views ? tracksHead(views.after, file?.external_subs.length ?? 0, mode) : null);
  const aside = $derived(mode === "before" ? "" : sideLeftText(sideRows, 1));
  const alerts = $derived(views && ctx && !readonly && mode !== "before" ? fileAlerts(ctx, views.model, views.after) : []);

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
  const selectedTrack = $derived(visible.find((t) => t.index === selectedIndex) ?? null);
  const selectedBefore = $derived(selectedTrack ? views?.before.get(selectedTrack.index) : undefined);
  $effect(() => {
    void path; // dépendance : nouveau fichier ⇒ nouvelle sélection
    selectedIndex = null;
    openedSub = null;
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

  // ── Effets : écriture dans le store (mêmes appels que TrackPanel) ──
  const entry = $derived(file && ctx && views ? { file, ctx, views } : null);

  function changeLang(t: TrackView, lang: string) {
    if (entry) setTrackLang(entry, t, lang);
  }
  /** `null` = revenir à la région détectée ; "" = imposer « aucune région ». Audio et sous-titres. */
  function changeRegion(t: TrackView, region: string | null) {
    if (entry) setTrackRegion(entry, t, region);
  }
  function changeName(t: TrackView, name: string) {
    if (entry) setTrackTitle(entry, t, name);
  }

  function changeIncluded(t: TrackView, on: boolean) {
    if (entry) setTrackIncluded(entry, t, on);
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
    if (next) encoder.setFileTrackEdits(file.path, normalizeTrackEdits(next, file.streams));
  }

  function changeFlag(t: TrackView, flag: TrackFlag, value: boolean) {
    if (entry) setTrackFlag(entry, t, flag, value);
  }

  // ── Menu contextuel d'une piste (mono) : les mêmes actions que la ligne et PisteProps, au même endroit ──
  let lines = $state<ReturnType<typeof TrackLines> | null>(null);
  let splitEl = $state<HTMLElement | null>(null);
  function toggleTrack(i: number) {
    selectedIndex = selectedIndex === i ? null : i;
    openedSub = null;
  }
  function openSub(key: string | null) {
    openedSub = key;
    selectedIndex = null;
  }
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
  <TrackGroups />
{:else if file && ctx && views && agg}
  <div class={{ "pt-fill": fiche }}>
    {#if readonly && resultSummaryKind(file) && !fiche}
      <!-- Le rapport de fin vit dans Avancé › Fichier source (ResultReport) : ici, un simple renvoi. -->
      <div class="flex flex-col items-start gap-3 border-b border-border p-4">
        <Note>Ce fichier est encodé : ses pistes ne sont plus modifiables. Le résultat est dans Avancé › Rapport et fichier source.</Note>
        <Button size="sm" variant="secondary" onclick={() => inspector.setActiveTab("infos")}>Voir le résultat</Button>
      </div>
    {:else}
      {#snippet tracksMenu()}
        <TracksMenu
          {mode} onModeChange={(m) => (mode = m)}
          {filter} onFilterChange={(f) => (filter = f)} languages={filterLangs}
          {syncItems} syncDisabledTitle={syncReason} onSync={syncByKey}
          {sameAvailable} {sameTitle} onSame={(at) => (similar = at)}
        />
      {/snippet}
      <div class={["flex flex-col", fiche && "pt-fill"]}>
        {#if fiche}
          <!-- Fiche détaillée : les comptes sont sur chaque colonne ; ne restent que ce qui demande l'attention et la vue partielle. -->
          {#if aside || alerts.length > 0}<p class={["pt-note", alerts.length > 0 && "pt-note--warn"]} title={[aside, ...alerts].filter(Boolean).join("\n")}>{[...alerts, aside].filter(Boolean).join(" ")}</p>{/if}
          {#if partial}<div class="pt-partial"><span>{partial.text}</span><Button size="sm" variant="ghost" onclick={partial.reset}>{partial.back}</Button></div>{/if}
        {:else if head}
          <TracksHead title={head.title} note={aside && !head.removed ? "" : head.note} {aside} {alerts} {partial}>
            {@render tracksMenu()}
          </TracksHead>
        {/if}

        {#if lockedNote(file.status)}
          <div class="border-b border-border px-4 py-2"><Note>{lockedNote(file.status)}</Note></div>
        {/if}

        {#key file.path}
          <div class={["pt-split", fiche && "pt-fill"]} bind:this={splitEl}>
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
              inline
              columns={fiche}
              corner={tracksMenu}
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
              externalCount={addedRows.length + sideRows.length}
            />
          </div>
          {#snippet subtitleActions()}
            {#if openSubtitlesSettings.enabled}
              <Button size="sm" variant="ghost" title={canSearch ? "Chercher sur OpenSubtitles ; rien n'est téléchargé avant votre validation" : "Recherche à configurer dans Paramètres › OpenSubtitles"} onclick={searchSubtitles}>Rechercher…</Button>
            {/if}
            {#if !readonly}
              <Button size="sm" variant="ghost" title="Ajouter un fichier .srt ou .ass, avec aperçu sur la vidéo" onclick={() => void addSubtitleFile(file.path)}>Ajouter…</Button>
            {/if}
          {/snippet}
          {#snippet externals()}
            <SubtitleFileLines added={addedRows} side={sideRows} files={1} editable={!readonly} opened={openedSub} onOpen={openSub} />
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
        <!-- Extraire cette piste : fenêtre d'extraction ouverte sur ce fichier, seule cette piste cochée (rien ne part sans confirmation). -->
        <MenuItem reserve="check" disabled={!f || subtitleRankOf(f.streams, t.index) === null} title="Ouvrir la fenêtre d'extraction avec cette seule piste cochée"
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
  .pt-split { display: flex; flex-direction: column; min-width: 0; }
  /* Fiche détaillée : l'onglet remplit la hauteur donnée. */
  .pt-fill { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
  .pt-note { flex: none; margin: 0; padding: var(--sp-3) var(--sp-6); border-bottom: 1px solid var(--color-border); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .pt-note--warn { color: var(--color-warning); }
  .pt-partial { flex: none; display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); padding: var(--sp-2) var(--sp-4) var(--sp-2) var(--sp-6); border-bottom: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-text); }
  /* En-tête du menu d'une piste : même grammaire que celui d'un fichier (nom, puis sous-ligne estompée). */
  .tm-head { display: flex; flex-direction: column; gap: 1px; padding: var(--sp-3) var(--sp-4); min-width: 0; }
  .tm-head > span:first-child { font-size: var(--fs-sm); font-weight: 500; color: var(--color-text); }
  .tm-sub { font-size: var(--fs-xs); color: var(--color-subtext2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
