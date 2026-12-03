<script lang="ts">
  import { renameOnly } from "#lib/stores/app/renameOnly.svelte";
  import { Button, Segmented, Menu, MenuItem, MenuSeparator, SearchField } from "#components/base";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import type { ListLines } from "#lib/stores/appearance/appearanceModel";
  import { isRetryable } from "#lib/stores/encoding/encoding.store.svelte";
  import { retryCounts, retryNoun } from "#lib/encoding/retryLabel";
  import { donePaths } from "#lib/fileTable/doneFiles";
  import { listAnimate } from "#lib/actions/listAnimate";
  import { dropTarget } from "#lib/actions/dropTarget";
  import { tableView } from "#lib/fileTable/tableView.store.svelte";
  import { saveTablePrefs } from "#lib/fileTable/tablePrefs";
  import { shortcutLabel, withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { fileEstimates } from "#lib/stores/encoding/fileEstimates.svelte";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import { ficheView } from "#lib/stores/app/ficheView.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { resultSummaryKind } from "#lib/stores/encoding/resultSummary";
  import { type AppFile } from "#lib/stores/types";
  import FileRenameModal from "#components/modals/FileRenameModal.svelte";
  import FileInfoModal from "#components/modals/FileInfoModal.svelte";
  import FileFfmpegModal from "#components/modals/FileFfmpegModal.svelte";
  import FileErrorModal from "#components/modals/FileErrorModal.svelte";
    import { chapterActions, type ChapterAction } from "#lib/fileTable/chapterActions.svelte";
  import FileContextMenu from "#components/menus/FileContextMenu.svelte";
  import GroupContextMenu from "#components/menus/GroupContextMenu.svelte";
  import WorkContextMenu from "#components/menus/WorkContextMenu.svelte";
  import { workKeyOf, type WorkView } from "#lib/fileTable/queueViewsModel";
  import QueueContextMenu from "#components/menus/QueueContextMenu.svelte";
  import { menuPoint } from "#components/menus/menuPoint";
  import SimilarApplyModal from "#components/modals/SimilarApplyModal.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { clearConfirm } from "#lib/stores/app/clearConfirm.svelte";
  import FileListRow from "#components/fileTable/FileListRow.svelte";
  import FileTile from "#components/fileTable/FileTile.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import WorkPoster from "#components/WorkPoster.svelte";
  import { gridBlocks, gridStep, isGridKey, packGridBlocks } from "#lib/fileTable/gridModel";
  import { rowFlash } from "#lib/stores/app/rowFlash.svelte";
  import { queueLayout, ROW_TITLE_OPTIONS, type GridStyle } from "#lib/stores/app/queueLayout.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { displayOrder } from "#lib/stores/app/displayOrder.svelte";
  import { GRID_GAP_OPTIONS, LIST_THUMB_OPTIONS, TILE_IMAGE_OPTIONS, type GridGap, type ListThumb, type TileImage } from "#lib/stores/app/queueDisplayModel";
  import GridSizeControls from "#components/fileTable/GridSizeControls.svelte";
  import EmptyState from "#components/fileTable/EmptyState.svelte";
  import { fileDragOver } from "#lib/stores/app/fileDragOver.svelte";
  import AnalysisState from "#components/fileTable/AnalysisState.svelte";
  import ColumnHeader from "#components/fileTable/ColumnHeader.svelte";
  import { onMount, onDestroy, tick, untrack } from "svelte";
  import { X, Upload, ListFilter, Check, ArrowUpDown, ArrowUp, ArrowDown, Layers, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, SlidersHorizontal, PanelLeftOpen, PanelRightOpen, Ellipsis, List, LayoutGrid } from "@lucide/svelte";
  import { queueViews } from "#lib/stores/app/queueViews.svelte";
  import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
  import { Popover, Portal } from "@skeletonlabs/skeleton-svelte";
  import {
    computePendingPaths, sameSet, nextSort, computeStatusCounts, filterAndSortFiles,
    computeFacets, FACET_ALL, PRESET_GLOBAL, groupFiles, resolveGroupBy, seriesInfo, isWorkGroupKey,
    type StatusFilter, type GroupBy, type SortKey,
  } from "#lib/fileTable/sortFilter";
  import {
    flattenGroups, visualFiles as toVisualFiles, collapsedFilePaths, countHiddenSelected, precedingGroupIndexes,
    itemIndexOfFile, groupCountLabel, type ListItem, type GroupItem,
  } from "#lib/fileTable/listItems";
  import { formatSize } from "#lib/utils";
  import { CODEC_LABELS, RESOLUTION_LABELS } from "#lib/stores/encoding/autoPreset";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import { SORT_KEY_LABELS } from "#lib/fileTable/columns";
  import { describeActiveFilters } from "#lib/fileTable/activeFilters";
  import { presetLabel as globalPresetLabel } from "#lib/stores/encoding/progressView";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import { quickLook } from "#lib/stores/app/quickLook.svelte";
  import { planRowClick, planRangeSelect, nextFocusIndex, jumpFocusIndex, tableKeyBlocked, isStateSelectable, FILE_LIST_ATTR } from "#lib/fileTable/selection";
  import { batchOf, fileStateActions, stateActionOfShortcut } from "#lib/fileTable/contextActions";
  import { runStateAction, isRunnable } from "#lib/fileTable/stateRunner";
  import type { ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { moveTarget, type MoveWhere } from "#lib/fileTable/queueOrder";
  import { RowDragController } from "#lib/fileTable/rowDrag.svelte";
  import { startFileDropListener, VIDEO_EXTENSIONS } from "#lib/fileTable/fileDrop";
  import { startLaunchPathsListener } from "#lib/fileTable/launchPaths";
  import { scrollBehavior, motionMs } from "#lib/motion";
  import { slide } from "svelte/transition";
  import { encodingPath, neighborPath, nextReviewPath } from "#lib/fileTable/queueNav";
  import { computeItemWindow, buildOffsets, scrollTargetForSpan } from "#lib/fileTable/virtualWindow";

  // ── Filtre / tri ──────────────────────────────────────────────────────────
  // Les filtres sont relus depuis `tableView.filters` à chaque montage : le tableau est démonté
  // au changement d'onglet, ils ne doivent pas revenir à « Tous ». Recopiés dans le store dès
  // qu'ils changent (cf. $effect plus bas) ; en mémoire seulement, ils repartent à zéro au
  // lancement suivant.
  let filterText = $state(tableView.filters.text);
  let searchInput = $state<HTMLInputElement | null>(null);
  let filterStatus = $state<StatusFilter>(tableView.filters.status);
  // Tri et groupement : restaurés depuis la session précédente (tableView.store, aussi utilisé par l'import de
  // configuration), modifiables par les menus « Trier » et « Grouper » de la barre. Tri `null` (défaut) = ordre de la
  // file, qui autorise le réordonnancement.
  let sort = $derived(tableView.sort);
  // Sauvegarde (différée) du tri et du groupement (`snapshot()` porte les deux).
  $effect(() => {
    const snapshot = tableView.snapshot();
    const t = setTimeout(() => saveTablePrefs(snapshot), 250);
    return () => clearTimeout(t);
  });
  // ── Zone de défilement ─────────────────────────────────────────────────────
  // Plus de colonnes, donc plus de largeur à calculer : on n'observe que la HAUTEUR utile du conteneur (fenêtre de
  // virtualisation) et on relit la hauteur d'une ligne réelle, (constante : la ligne ne change plus de hauteur avec la
  // largeur, elle masque son secondaire — voir FileListRow). La mesure reste utile au zoom / à la densité. ResizeObserver sur le CONTENEUR, pas sur `window` : sa taille change aussi
  // quand le Splitter déplace l'inspecteur, sans que la fenêtre bouge.
  const RESIZE_THROTTLE_MS = 16;
  let scrollEl = $state<HTMLDivElement | null>(null);
  // Fenêtre visible (virtualisation des lignes, cf. plus bas) : position de défilement, hauteur utile du
  // conteneur et hauteur d'une ligne.
  let scrollTop = $state(0);
  let viewH = $state(600);
  // Formats affichés dans l'overlay de dépôt : même source que le filtre réel (VIDEO_EXTENSIONS).
  const DROP_FORMATS = VIDEO_EXTENSIONS.join(" · ");
  let rowH = $state(56);
  // Largeur de la barre de défilement de la liste : l'en-tête de colonnes (hors zone défilante) la compense pour rester aligné.
  let scrollGutter = $state(0);
  $effect(() => {
    const el = scrollEl;
    if (!el) return;
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const measure = () => {
      last = performance.now();
      viewH = el.clientHeight;
      scrollGutter = el.offsetWidth - el.clientWidth;
      measureLayout();
    };
    const ro = new ResizeObserver(() => {
      const wait = RESIZE_THROTTLE_MS - (performance.now() - last);
      if (wait <= 0) measure();
      else if (!timer) timer = setTimeout(() => { timer = null; measure(); }, wait); // dernier état toujours appliqué
    });
    ro.observe(el);
    // untrack : `measure` lit `listEl` / `rowH` (états) ; sans ça, chaque mesure recréerait l'observateur.
    untrack(measure);
    return () => { ro.disconnect(); if (timer) clearTimeout(timer); };
  });

  // Fichiers « prêts » déjà dans la file. Le Set est réutilisé tant que son contenu
  // ne change pas : sans ça, chaque tick de progression relancerait filtre + tri.
  let lastPending = new Set<string>();
  let pendingPaths = $derived.by(() => {
    const next = encoder.encoding
      ? computePendingPaths(encoder.files, encoder.progress?.file_index ?? -1)
      : new Set<string>();
    if (sameSet(next, lastPending)) return lastPending;
    lastPending = next;
    return next;
  });

  // Chemin du fichier en cours d'encodage — calculé une fois ici (et non par ligne) ;
  // c'est une chaîne : seules les lignes concernées se réévaluent à chaque tick.
  let currentEncodingPath = $derived.by(() => {
    const idx = encoder.progress?.file_index;
    if (idx == null) return null;
    const f = encoder.files[idx];
    return f && f.status === "encoding" ? f.path : null;
  });

  // Lot en cours (frise, heures prévues, vue Rendu puis bilan) : relevé quand ses fichiers sont mis en file, gardé à la fin.
  // Pas avant : pendant la revue avant encodage, `encoder.encoding` est déjà vrai mais rien n'est lancé (une revue
  // annulée ne doit laisser ni lot ni bilan).
  $effect(() => {
    const on = encoder.encoding && encoder.files.some((f) => f.status === "queued" || f.status === "encoding");
    untrack(() => { batchRun.sync(on); renderView.sync(on); });
  });
  // Taille de sortie estimée par fichier (liste et grille) : ratios recalculés quand les réglages des fichiers prêts changent.
  onMount(() => fileEstimates.start());
  // Clic droit sur un bloc de la frise du lot (barre du bas) : le menu du fichier, comme dans la file.
  onMount(() => {
    const onFileMenu = (e: Event) => {
      const d = (e as CustomEvent<{ x: number; y: number; path: string }>).detail;
      const f = encoder.files.find((x) => x.path === d.path);
      if (f) ctxMenu = { x: d.x, y: d.y, file: f };
    };
    window.addEventListener("queue:file-menu", onFileMenu);
    return () => window.removeEventListener("queue:file-menu", onFileMenu);
  });

  // ── Filtres codec / résolution / préréglage ───────────────────────────────
  let filterCodec = $state<string>(tableView.filters.codec);
  let filterResolution = $state<string>(tableView.filters.resolution);
  let filterPreset = $state<string>(tableView.filters.preset);

  // Le filtre de statut se choisit dans la colonne de vues (QueueViews), qui écrit le store : on le reprend ici.
  $effect(() => {
    const st = tableView.filters.status;
    untrack(() => { if (st !== filterStatus) filterStatus = st; });
  });

  // Mémorise les filtres pour le prochain montage du tableau (changement d'onglet).
  $effect(() => {
    tableView.filters = {
      text: filterText,
      status: filterStatus,
      codec: filterCodec,
      resolution: filterResolution,
      preset: filterPreset,
    };
  });

  let allPresets = $derived(encoder.allEncodePresets());
  let knownPresetIds = $derived(new Set(allPresets.map((p) => p.id)));
  let facets = $derived(computeFacets(encoder.files, knownPresetIds));

  // Libellé du préréglage effectif d'un fichier (même texte que la colonne Préréglage).
  let globalLabel = $derived(globalPresetLabel(encoder.activePresetId, encoder.customPresets) ?? "Personnalisé");
  function presetLabelOf(f: AppFile): string {
    return filePresetCell(encoder.filePresetState(f), globalLabel).text;
  }
  // ── Menu « ⋯ » de la barre : actions du lot (extraire, réessayer, retirer les terminés, vider la session) ──
  // (Ouvrir des fichiers / un dossier : menu Fichier, en haut à gauche.)
  // Mêmes chemins que le clavier (évènement app:run-shortcut → ShortcutManager) : mêmes gardes, un seul code.
  let barMenu = $state<{ id: "more"; x: number; y: number } | null>(null);
  let barSub = $state<string | null>(null);
  function openBarMenu(id: "more", e: MouseEvent) {
    if (barMenu?.id === id) { barMenu = null; return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    barMenu = { id, x: id === "more" ? r.right : r.left, y: r.bottom + 4 };
  }
  function runShortcut(id: string) {
    barMenu = null;
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: id }));
  }
  let failedCount = $derived(encoder.files.filter(isRetryable).length);
  let doneCount = $derived(donePaths(encoder.files).length);

  let totalSizeMb = $derived(encoder.files.reduce((n, f) => n + (f.size_mb || 0), 0));

  /** Préréglage commun d'un groupe (en-tête d'œuvre, lecture seule) : son libellé, ou « Mixte » s'il varie. */
  function groupPresetLabel(files: readonly AppFile[]): string {
    const labels = new Set(files.map(presetLabelOf));
    return labels.size === 1 ? [...labels][0] : "Mixte";
  }
  // ── Puce de préréglage de l'en-tête d'œuvre (direction Studio) : change le préréglage de toute l'œuvre ──
  // Même action et mêmes garde-fous que l'inspecteur (`encoder.setFilePreset`, `canSetFilePreset`) : les fichiers en file,
  // en cours ou terminés sont laissés de côté.
  let presetMenu = $state<{ x: number; y: number; files: AppFile[] } | null>(null);
  const editableOf = (files: readonly AppFile[]) => files.filter((f) => encoder.canSetFilePreset(f));
  /** Préréglage commun des fichiers : son id, `""` = par défaut (global), `null` = mixte. */
  function commonPresetId(files: readonly AppFile[]): string | null {
    const ids = new Set(files.map((f) => { const st = encoder.filePresetState(f); return st.kind === "preset" ? st.preset.id : ""; }));
    return ids.size === 1 ? [...ids][0] : null;
  }
  function openPresetMenu(e: MouseEvent, files: AppFile[]) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    presetMenu = presetMenu ? null : { x: r.right, y: r.bottom + 4, files };
  }
  function applyGroupPreset(files: readonly AppFile[], id: string | null) {
    presetMenu = null;
    const ok = editableOf(files);
    if (ok.length === 0 || encoder.encoding) return;
    const n = encoder.setFilePreset(ok.map((f) => f.path), id);
    rowFlash.mark(ok.map((f) => f.path)); // lignes touchées : voile d'accent passager (affichage seulement)
    const label = id ? presetOptionLabel(id) : `Par défaut (${globalLabel})`;
    const skipped = files.length - ok.length;
    encoder.log(
      `Préréglage « ${label} » appliqué à ${n} fichier${n > 1 ? "s" : ""}`
        + (skipped > 0 ? ` (${skipped} ignoré${skipped > 1 ? "s" : ""} : en file, en cours ou terminé${skipped > 1 ? "s" : ""})` : ""),
      "success",
    );
  }

  function presetOptionLabel(id: string): string {
    return allPresets.find((p) => p.id === id)?.label ?? id;
  }

  // Une valeur de filtre qui n'existe plus dans la liste (fichiers retirés) repasse sur « Tous ».
  $effect(() => {
    if (filterCodec !== FACET_ALL && !facets.codecs.includes(filterCodec)) filterCodec = FACET_ALL;
    if (filterResolution !== FACET_ALL && !facets.resolutions.includes(filterResolution)) filterResolution = FACET_ALL;
    if (
      filterPreset !== FACET_ALL &&
      !(filterPreset === PRESET_GLOBAL ? facets.hasGlobal : facets.presetIds.includes(filterPreset))
    ) filterPreset = FACET_ALL;
  });

  const codecLabel = (c: string) => CODEC_LABELS[c as keyof typeof CODEC_LABELS] ?? c.toUpperCase();
  const resolutionLabel = (r: string) => RESOLUTION_LABELS[r as keyof typeof RESOLUTION_LABELS] ?? r;
  const presetFilterLabel = (id: string) => (id === PRESET_GLOBAL ? "Réglages globaux" : presetOptionLabel(id));

  const STATUS_FILTER_LABELS: Record<string, string> = {
    ready: "Prêt", queued: "En file", encoding: "En cours", done: "Terminé",
    skipped: "Ignoré", cancelled: "Annulé", error: "Erreur",
  };
  /** Filtres actifs en clair, pour l'état « aucun résultat ». */
  let activeFilterLabels = $derived(
    describeActiveFilters(
      { text: filterText, status: filterStatus, codec: filterCodec, resolution: filterResolution, preset: filterPreset },
      { status: (st) => STATUS_FILTER_LABELS[st] ?? st, codec: codecLabel, resolution: resolutionLabel, preset: presetFilterLabel },
    ),
  );

  /** Groupes proposés dans le menu « Filtres » (uniquement ceux qui ont un vrai choix, ou déjà actifs). */
  let facetGroups = $derived.by(() => {
    const groups: { key: "codec" | "resolution" | "preset"; title: string; value: string; options: { value: string; label: string }[] }[] = [];
    if (facets.codecs.length > 1 || filterCodec !== FACET_ALL)
      groups.push({ key: "codec", title: "Codec vidéo", value: filterCodec, options: facets.codecs.map((c) => ({ value: c, label: codecLabel(c) })) });
    if (facets.resolutions.length > 1 || filterResolution !== FACET_ALL)
      groups.push({ key: "resolution", title: "Résolution", value: filterResolution, options: facets.resolutions.map((r) => ({ value: r, label: resolutionLabel(r) })) });
    if (facets.presetIds.length + (facets.hasGlobal ? 1 : 0) > 1 || filterPreset !== FACET_ALL)
      groups.push({
        key: "preset", title: "Préréglage", value: filterPreset,
        options: [...(facets.hasGlobal ? [{ value: PRESET_GLOBAL, label: "Réglages globaux" }] : []), ...facets.presetIds.map((id) => ({ value: id, label: presetOptionLabel(id) }))],
      });
    return groups;
  });
  let facetCount = $derived(
    (filterCodec !== FACET_ALL ? 1 : 0) + (filterResolution !== FACET_ALL ? 1 : 0) + (filterPreset !== FACET_ALL ? 1 : 0),
  );
  function setFacet(key: "codec" | "resolution" | "preset", value: string) {
    // Recliquer la valeur active la retire.
    if (key === "codec") filterCodec = filterCodec === value ? FACET_ALL : value;
    else if (key === "resolution") filterResolution = filterResolution === value ? FACET_ALL : value;
    else filterPreset = filterPreset === value ? FACET_ALL : value;
  }
  let facetFilterActive = $derived(
    filterCodec !== FACET_ALL || filterResolution !== FACET_ALL || filterPreset !== FACET_ALL,
  );
  function resetFacetFilters() {
    filterCodec = FACET_ALL;
    filterResolution = FACET_ALL;
    filterPreset = FACET_ALL;
  }

  // ── Menus « Trier » et « Grouper » ─────────────────────────────────────────
  // « File » = pas de tri : ordre de la file d'encodage (seul ordre qui autorise le glisser-déposer).
  type SortChoice = "queue" | "name" | "size" | "duration" | "status" | "column";  // "column" : tri posé depuis l'en-tête, absent du Segmented
  const SORT_OPTIONS: { id: SortChoice; label: string }[] = [
    { id: "queue", label: "Ordre d'ajout" }, { id: "name", label: "Nom" }, { id: "size", label: "Taille" },
    { id: "duration", label: "Durée" }, { id: "status", label: "Statut" },
  ];
  const GRID_STYLE_OPTIONS: { id: GridStyle; label: string }[] = [{ id: "cards", label: "Cartes" }, { id: "tiles", label: "Vignettes" }];
  const LIST_LINES_OPTIONS: { id: ListLines; label: string }[] = [{ id: "two", label: "Deux lignes" }, { id: "one", label: "Une ligne" }];
  const GROUP_OPTIONS: { id: GroupBy; label: string }[] = [
    { id: "none", label: "Aucun" }, { id: "season", label: "Saison" }, { id: "series", label: "Série" }, { id: "status", label: "Statut" },
  ];
  // Le Segmented ne propose que les 4 clés du menu ; un tri posé depuis l'en-tête (Audio, Sous-titres…) n'en sélectionne aucune.
  let sortChoice = $derived<SortChoice>(
    sort.key === null ? "queue" : SORT_OPTIONS.some((o) => o.id === sort.key) ? (sort.key as SortChoice) : "column",
  );
  // Placeholder avec le raccourci réel (personnalisable) : Everything / VS Code montrent le raccourci de recherche.
  let sortTriggerLabel = $derived(sort.key ? (SORT_KEY_LABELS[sort.key] ?? "Ordre d'ajout") : "Ordre d'ajout");
  let groupTriggerLabel = $derived(GROUP_OPTIONS.find((o) => o.id === groupByPref)?.label ?? "Aucun");
  function setSortChoice(id: SortChoice) {
    if (id === "column") return;
    // Garde le sens choisi quand on change de critère ; « File » le remet à croissant.
    tableView.sort = id === "queue" ? { key: null, dir: "asc" } : { key: id, dir: sort.dir };
  }
  // Clic sur un titre de colonne : asc → desc → aucun tri (voir `nextSort`).
  function sortByColumn(key: SortKey) { tableView.sort = nextSort(sort, key); }
  function toggleSortDir() {
    if (sort.key) tableView.sort = { key: sort.key, dir: sort.dir === "asc" ? "desc" : "asc" };
  }
  function setGroupBy(g: GroupBy) { tableView.groupBy = g; }

  /** Vide recherche + filtres de statut et de facettes (sans toucher au tri). */
  function clearFilters() {
    filterText = "";
    filterStatus = "all";
    tableView.work = null;
    resetFacetFilters();
  }

  let statusCounts = $derived(computeStatusCounts(encoder.files, pendingPaths));

  // Plus aucun fichier terminé (retirés ici ou depuis le bandeau du bas) : le filtre « Terminé » repasse sur « Tous ».
  let prevDoneCount = 0; // non réactif : sert seulement à détecter le passage à zéro
  $effect(() => {
    const d = statusCounts.done;
    if (d === 0 && prevDoneCount > 0 && filterStatus === "done") filterStatus = "all";
    prevDoneCount = d;
  });

  // Œuvre isolée depuis la colonne Vues (null = toutes) ; retombe sur « toutes » si l'œuvre a quitté la file.
  let workFilter = $derived(tableView.work);
  $effect(() => {
    const w = tableView.work;
    if (w && !encoder.files.some((f) => workKeyOf(f) === w)) untrack(() => (tableView.work = null));
  });
  let filteredFiles = $derived.by(() => {
    const out = filterAndSortFiles(encoder.files, {
      status: filterStatus, text: filterText, sort, pending: pendingPaths,
      codec: filterCodec, resolution: filterResolution, preset: filterPreset,
      presetLabel: presetLabelOf, knownPresetIds,
    });
    return workFilter ? out.filter((f) => workKeyOf(f) === workFilter) : out;
  });

  // ── Groupement ────────────────────────────────────────────────────────────
  // Ordre : filtre → tri → groupement (le tri s'applique donc DANS chaque groupe). « Saison » / « Série » retombent sur
  // « Aucun » tant qu'aucun fichier n'a de métadonnées de série (le choix de l'utilisateur reste mémorisé).
  let groupByPref = $derived(tableView.groupBy);
  let groupBy = $derived(resolveGroupBy(groupByPref, encoder.files));
  let grouped = $derived(groupBy !== "none");
  /** Groupée par œuvre (saison ou série) : les lignes et cartes affichent le nom à partir de l'épisode. */
  let workGrouped = $derived(groupBy === "season" || groupBy === "series");
  // Titre dans les lignes (menu « ⋯ ») : `dropWorkTitle` retire le titre de l'œuvre du nom affiché (le nom commence à
  // l'épisode) ; `showEpisodeTitle` ajoute le titre d'épisode lu dans le nom source. Le nom de sortie ne change pas.
  let dropWorkTitle = $derived(queueLayout.rowTitle === "auto" ? workGrouped : queueLayout.rowTitle !== "work");
  let showEpisodeTitle = $derived(queueLayout.rowTitle === "episode");
  let groups = $derived(groupFiles(filteredFiles, groupBy, pendingPaths));
  let collapsedKeys = $derived(new Set(tableView.collapsed));
  // Liste aplatie {group | file} : c'est ELLE qui est fenêtrée (les en-têtes comptent comme des lignes à part entière).
  let items = $derived<ListItem[]>(flattenGroups(groups, collapsedKeys, grouped));
  // Fichiers visibles dans l'ordre affiché : base de la plage Shift et de la navigation clavier (groupes repliés ignorés).
  let visualFiles = $derived(toVisualFiles(items));
  let hiddenPaths = $derived(collapsedFilePaths(groups, collapsedKeys, grouped));
  // Ordre affiché, groupes repliés compris : « Fichier précédent / suivant » du Studio (#lib/sync/seriesNav).
  $effect(() => { displayOrder.paths = toVisualFiles(flattenGroups(groups, new Set(), grouped)).map((f) => f.path); });

  // ── Sélection : la barre de la file bascule en barre de sélection tant que le mode est actif ──
  // (entrée par la case d'une ligne / tuile, Ctrl+clic, Maj+clic ou Ctrl+A ; sortie par ✕ ou Échap).
  const selMode = $derived(encoder.encodeSelectionMode || encoder.extractSelectionMode);
  const selPaths = $derived(new Set([...encoder.selectedForEncoding, ...encoder.selectedForState, ...encoder.selectedForExtraction]));
  const selSizeMb = $derived(encoder.files.reduce((n, f) => n + (selPaths.has(f.path) ? f.size_mb || 0 : 0), 0));
  const selHidden = $derived(countHiddenSelected(hiddenPaths, encoder.selectedForEncoding, encoder.selectedForState));
  const hasExtract = $derived(encoder.showExtractButton && encoder.files.some((f) => f.sub_langs.length > 0));

  function selectAllReady() {
    encoder.setEncodeSelection(encoder.files.filter((f) => f.status === "ready").map((f) => f.path));
    if (hasExtract) encoder.setExtractSelection(encoder.files.filter((f) => f.status === "ready" && f.sub_langs.length > 0).map((f) => f.path));
  }
  function clearSelection() {
    encoder.clearEncodeSelection();
    if (hasExtract) encoder.clearExtractSelection();
  }
  function exitSelection() {
    encoder.setEncodeSelectionMode(false);
    encoder.setExtractSelectionMode(false);
  }

  // ── Virtualisation ────────────────────────────────────────────────────────
  // Au-delà de VIRTUAL_MIN items, seuls ceux proches de la zone visible sont montés (+ OVERSCAN de marge de chaque
  // côté) ; le `padding` haut / bas de la liste garde la hauteur totale, donc la barre de défilement reste juste.
  // Lignes de fichiers : hauteur fixe (`rowH`, mesurée) ; en-têtes de groupe : hauteur fixe aussi (`groupH`, mesurée).
  // Tri, filtres et sélections travaillent sur `filteredFiles` / `visualFiles` ; seul le DOM est fenêtré.
  // En-têtes collants : tous `position: sticky; top: 0` dans la même liste ; le dernier qui a dépassé le haut recouvre les
  // précédents (même hauteur, fond opaque). Si l'en-tête du groupe courant est sorti de la fenêtre montée, on le remonte
  // devant la fenêtre (`pinnedGroup`) pour qu'il reste collé.
  let groupH = $state(32);
  let offsets = $derived(buildOffsets(items.map((it) => it.type === "group"), rowH, groupH));
  let win = $derived(computeItemWindow(offsets, scrollTop, viewH));
  let virtual = $derived(win.virtual);
  let groupOf = $derived(precedingGroupIndexes(items));
  let pinnedGroup = $derived.by((): ListItem | null => {
    if (!win.virtual || win.start === 0 || items[win.start]?.type !== "file") return null;
    const gi = groupOf[win.start];
    return gi >= 0 && gi < win.start ? items[gi] : null;
  });
  let renderedItems = $derived.by((): ListItem[] => {
    const slice = win.virtual ? items.slice(win.start, win.end) : items;
    return pinnedGroup ? [pinnedGroup, ...slice] : slice;
  });
  // L'en-tête remonté occupe sa hauteur au-dessus de la fenêtre : on la retire du padding pour que rien ne bouge.
  let padTop = $derived(pinnedGroup ? Math.max(0, win.padTop - groupH) : win.padTop);
  let padBottom = $derived(win.padBottom);
  /** « Plus d'options d'affichage… » (menus de disposition) : Paramètres › Apparence, sur la carte « Affichage de la file ». */
  function openDisplaySettings() {
    void windows.open({ id: "settings-appearance", anchor: "Affichage de la file" });
  }
  // Lignes alternées (Affichage de la file) : rang dans la liste ENTIÈRE, recommencé à chaque en-tête de groupe, pour
  // que la teinte ne saute pas d'une ligne à l'autre pendant le défilement virtualisé. Calculé seulement si activé.
  let oddPaths = $derived.by((): Set<string> => {
    const out = new Set<string>();
    if (!queueLayout.display.zebra) return out;
    let n = 0;
    for (const it of items) {
      if (it.type === "group") { n = 0; continue; }
      if (n++ % 2 === 1) out.add(it.file.path);
    }
    return out;
  });

  // Hauteur réelle d'une ligne et d'un en-tête : relues quand la fenêtre change (densité, police…) et à chaque
  // redimensionnement (voir le ResizeObserver plus haut). Toutes les lignes ont la même hauteur (hauteur fixe, bordure
  // comprise), tous les en-têtes aussi.
  function measureLayout() {
    const row = listEl?.querySelector<HTMLElement>("[data-file-path]");
    const h = row?.getBoundingClientRect().height ?? 0;
    if (h > 0 && Math.abs(h - rowH) > 0.5) rowH = h;
    const head = listEl?.querySelector<HTMLElement>("[data-group-header]");
    const gh = head?.getBoundingClientRect().height ?? 0;
    if (gh > 0 && Math.abs(gh - groupH) > 0.5) groupH = gh;
  }
  $effect(() => { renderedItems; queueMicrotask(measureLayout); });

  // Défilement : une mise à jour par image, pas par évènement.
  let scrollRaf = 0;
  function onScroll() {
    if (scrollRaf || !scrollEl) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      if (scrollEl) scrollTop = scrollEl.scrollTop;
    });
  }
  onDestroy(() => { if (scrollRaf) cancelAnimationFrame(scrollRaf); });

  // Liste vide : la liste est démontée, son défilement repart de 0 au prochain montage.
  $effect(() => { if (filteredFiles.length === 0) scrollTop = 0; });

  /** Replie / déplie un groupe. Replier l'en-tête collant d'un long groupe ramène son en-tête en haut de la zone visible. */
  // Tout replier / tout déplier (liste groupée) : boutons à côté de « Grouper ».
  const allCollapsed = $derived(grouped && groups.length > 0 && groups.every((g) => collapsedKeys.has(g.key)));
  const noneCollapsed = $derived(groups.every((g) => !collapsedKeys.has(g.key)));
  // Repli / dépli en cours : la liste anime alors les lignes qui entrent / sortent (listAnimate, mode file). Hors de
  // cette fenêtre (ajout d'un lot, analyse), les nouvelles lignes apparaissent sans animation.
  let groupToggling = false;
  let groupToggleTimer: ReturnType<typeof setTimeout> | undefined;
  function markGroupToggle() {
    groupToggling = true;
    clearTimeout(groupToggleTimer);
    groupToggleTimer = setTimeout(() => (groupToggling = false), 400);
  }
  function collapseAll() {
    markGroupToggle();
    tableView.setCollapsed(groups.map((g) => g.key));
    if (scrollEl) { scrollEl.scrollTop = 0; scrollTop = 0; }
  }
  function expandAll() {
    markGroupToggle();
    tableView.setCollapsed([]);
  }

  /** « Vider la liste » (menu « … ») : retire tous les fichiers de la liste, après confirmation (Ctrl+Z pour annuler). */
  async function clearTable() {
    barMenu = null;
    const paths = encoder.files.map((f) => f.path);
    if (paths.length === 0) return;
    const n = paths.length;
    if (!(await clearConfirm.ask("list", n))) return;
    encoder.removeFiles(encoder.files.map((f) => f.path));
    encoder.clearEncodeSelection();
    encoder.log(`Liste vidée — ${n} fichier${n > 1 ? "s" : ""} supprimé${n > 1 ? "s" : ""}`, "info");
    showRemovedHint(n);
  }

  function toggleGroup(key: string) {
    const idx = items.findIndex((it) => it.type === "group" && it.group.key === key);
    const wasOpen = idx >= 0 && !(items[idx] as Extract<ListItem, { type: "group" }>).collapsed;
    const top = idx >= 0 ? offsets[idx] : 0;
    markGroupToggle();
    tableView.toggleCollapsed(key);
    if (wasOpen && scrollEl && top < scrollEl.scrollTop) {
      scrollEl.scrollTop = top;
      scrollTop = top;
    }
  }

  /**
   * Colonne de vues › Œuvres : déplie le premier groupe de la série et fait défiler la file jusqu'à lui. Sans
   * groupement par série / saison, défile jusqu'au premier épisode de la série. Aucun filtre n'est posé.
   */
  async function revealSeries(norm: string) {
    if (!scrollEl) return;
    const prefix = `${groupBy}:${norm}:`;
    let idx = items.findIndex((it) => it.type === "group" && it.group.key.startsWith(prefix));
    if (idx >= 0) {
      const g = items[idx] as Extract<ListItem, { type: "group" }>;
      if (g.collapsed) tableView.toggleCollapsed(g.group.key);
      if (grid) {
        // Grille : pas de positions calculées, on vise l'en-tête du groupe dans le DOM.
        await tick();
        const el = scrollEl.querySelector<HTMLElement>(`[data-group-key="${CSS.escape(g.group.key)}"]`);
        if (el) scrollEl.scrollTop += el.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top;
        return;
      }
    } else {
      const f = filteredFiles.find((x) => seriesInfo(x)?.norm === norm);
      if (f && grid) { scrollTileIntoView(f.path); return; }
      idx = f ? itemIndexOfFile(items, f.path) : -1;
    }
    if (idx < 0) return;
    scrollEl.scrollTo({ top: offsets[idx], behavior: scrollBehavior() });
  }

  /** Colonne de vues › Œuvres › un film : déplie son groupe s'il est replié, le sélectionne et le fait apparaître. */
  async function revealMovie(path: string) {
    if (!filteredFiles.some((f) => f.path === path)) return; // masqué par un filtre : rien à montrer
    const g = groups.find((gr) => gr.files.some((f) => f.path === path));
    if (grouped && g && tableView.collapsed.includes(g.key)) {
      tableView.toggleCollapsed(g.key);
      await tick();
    }
    inspector.setFocusedPath(path);
    scrollToFocused(path);
  }

  /** Ligne (liste) ou tuile (grille) `path` si elle est montée (hors fenêtre : null). `scrollEl` contient les deux vues. */
  function rowElement(path: string): HTMLElement | null {
    return scrollEl?.querySelector<HTMLElement>(`[data-file-path="${CSS.escape(path)}"]`) ?? null;
  }

  // ── Curseur clavier & ancre Shift+Clic ────────────────────────────────────
  // focusedPath : « curseur » clavier, indépendant de la sélection d'encodage
  // (encoder.selectedForEncoding). L'état vit dans le store de l'inspecteur (qui suit le fichier
  // focalisé) ; ici lecture seule, toute écriture passe par `inspector.setFocusedPath`.
  let focusedPath = $derived(inspector.focusedPath);
  let lastSelectedPath = $state<string | null>(null);
  // Index du curseur dans l'ordre VISUEL (−1 si le fichier est dans un groupe replié : le clavier repart du bord).
  let focusedIndex = $derived(
    focusedPath ? visualFiles.findIndex((f) => f.path === focusedPath) : -1,
  );
  // Le fichier focalisé, même caché par un groupe replié (les raccourcis d'action continuent de le viser).
  let focusedFile = $derived(focusedPath ? (filteredFiles.find((f) => f.path === focusedPath) ?? null) : null);

  let listEl = $state<HTMLDivElement | null>(null);

  // ── Renommage inline (F2 / double-clic sur le nom) ────────────────────────
  let editingPath = $state<string | null>(null);

  function startInlineRename(file: AppFile) { editingPath = file.path; }
  function commitInlineRename(value: string) {
    if (editingPath && value.trim()) encoder.renameFile(editingPath, value.trim());
    editingPath = null;
  }
  function cancelInlineRename() { editingPath = null; }

  // ── Réordonnancement de la file ───────────────────────────────────────────
  // Pendant l'encodage, l'ordre réel est décidé côté Rust : on répercute aussi le
  // déplacement dans la file d'attente backend.
  // Un tri de colonne actif (mémorisé entre deux lancements) ne doit pas bloquer le réordonnancement :
  // hors encodage, on fige l'ordre affiché comme ordre de la file puis on retire le tri.
  // (Pendant l'encodage l'ordre réel est celui du backend : le tri reste bloquant.)
  // Groupement actif : le glisser-déposer est DÉSACTIVÉ (une ligne ne peut pas changer de groupe : l'ordre de la file ne
  // décide plus de la place affichée). « Mettre en premier / en dernier » (menu contextuel) reste disponible : il agit sur
  // la file globale, donc dans le groupe du fichier. Pour réordonner à la main : Grouper › Aucun.
  const canReorder = () => sort.key === null || !encoder.encoding;
  const canDragReorder = () => canReorder() && !grouped;
  function sortedAll(): AppFile[] {
    return filterAndSortFiles(encoder.files, {
      status: "all", text: "", sort, pending: pendingPaths, presetLabel: presetLabelOf, knownPresetIds,
    });
  }
  function bakeSort() {
    if (sort.key === null) return;
    encoder.setFileOrder(sortedAll().map((f) => f.path));
    tableView.sort = { key: null, dir: "asc" };
  }
  function moveRow(fromPath: string, toPath: string) {
    if (encoder.encoding) { encoder.reorderQueue(fromPath, toPath); return; }
    bakeSort();
    encoder.reorderFiles(fromPath, toPath);
  }

  const drag = new RowDragController({
    isBlocked: () => !!editingPath || grouped,
    onDrop: moveRow,
    itemSelector: "[data-file-path]",
  });
  onDestroy(() => drag.dispose());
  // Trait d'insertion : `reorder` retire la ligne puis l'insère à l'index de la cible, donc elle se pose APRÈS la cible
  // en descendant et AVANT en montant. Calculé sur l'ordre affiché (le glisser est coupé quand on groupe).
  let dropEdge = $derived.by((): "before" | "after" | null => {
    const from = drag.draggedPath, over = drag.dragOverPath;
    if (!drag.active || !from || !over || from === over) return null;
    const fi = visualFiles.findIndex((f) => f.path === from);
    const oi = visualFiles.findIndex((f) => f.path === over);
    if (fi < 0 || oi < 0) return null;
    return fi < oi ? "after" : "before";
  });

  // « Mettre en premier / en dernier » (menu contextuel) — désactivé si un tri de
  // colonne est actif (l'ordre affiché n'est alors plus celui de la file).
  function canMoveFile(file: AppFile, where: MoveWhere): boolean {
    if (!canReorder()) return false;
    const order = sort.key === null ? encoder.files : sortedAll();
    return moveTarget(order, file.path, where, encoder.encoding) !== null;
  }
  function moveFile(file: AppFile, where: MoveWhere) {
    if (!canReorder()) return;
    const order = sort.key === null ? encoder.files : sortedAll();
    const target = moveTarget(order, file.path, where, encoder.encoding);
    if (target) moveRow(file.path, target);
  }

  // ── Suppression batch (annulable avec Ctrl+Z) ─────────────────────────────
  function deleteFiles(paths: string[]) {
    encoder.removeFiles(paths);
    encoder.clearEncodeSelection();
    const n = paths.length;
    encoder.log(`${n} fichier${n > 1 ? "s" : ""} supprimé${n > 1 ? "s" : ""} de la liste`, "info");
    showRemovedHint(n);
  }

  // Retour d'action non bloquant : « N fichiers retirés · Annuler » (8 s). S'appuie sur l'historique existant (Ctrl+Z).
  function showRemovedHint(n: number) {
    notice.show(`${n} fichier${n > 1 ? "s" : ""} retiré${n > 1 ? "s" : ""} de la liste`, {
      action: { label: "Annuler", run: () => encoder.undoLastDelete() },
    });
  }

  // ── Clic sur une ligne ────────────────────────────────────────────────────
  // La décision (plage Shift, Ctrl, bascule, détail) est prise par planRowClick.
  /**
   * Clic sur un bouton DANS la ligne (badge, renommage…) : la ligne ne réagit pas. La tuile de la grille est elle-même un
   * bouton portant `data-file-path` : elle n'est pas un « bouton interne » et doit sélectionner son fichier.
   */
  function innerButton(e: MouseEvent): boolean {
    const btn = (e.target as HTMLElement).closest("button");
    return !!btn && !btn.hasAttribute("data-file-path");
  }

  function handleRowClick(e: MouseEvent, file: AppFile) {
    if (drag.consumeSuppressedClick()) { e.stopPropagation(); return; }
    if (innerButton(e)) return;

    const plan = planRowClick({
      file,
      files: visualFiles,
      shiftKey: e.shiftKey,
      // Clic sur la case de sélection (ligne ou tuile) : même effet que Ctrl+clic (entre en sélection, bascule le fichier).
      ctrlKey: e.ctrlKey || e.metaKey || !!(e.target as Element | null)?.closest?.("[data-sel-box]"),
      anchorPath: lastSelectedPath,
      encodeSelectionMode: encoder.encodeSelectionMode,
      extractSelectionMode: encoder.extractSelectionMode,
      selectedForEncoding: encoder.selectedForEncoding,
      selectedForState: encoder.selectedForState,
    });

    inspector.setFocusedPath(plan.focusPath);
    if (plan.enableEncodeMode) encoder.setEncodeSelectionMode(true);
    if (plan.setEncodeSelection) encoder.setEncodeSelection(plan.setEncodeSelection);
    if (plan.toggleEncode) encoder.toggleEncodeSelection(file.path);
    if (plan.toggleExtract) encoder.toggleExtractSelection(file.path);
    if (plan.setStateSelection) encoder.setStateSelection(plan.setStateSelection);
    if (plan.toggleState) encoder.toggleStateSelection(file.path);
    if (plan.newAnchor) lastSelectedPath = plan.newAnchor;
    if (plan.openDetail) encoder.setDetailFile(file.path);
  }

  // Double-clic : aperçu rapide du fichier (QuickLook), inspecteur ouvert ou replié. La fiche détaillée s'ouvre depuis
  // l'aperçu (Entrée), l'en-tête de l'inspecteur ou le menu clic droit.
  function handleRowDblClick(e: MouseEvent, file: AppFile) {
    if (innerButton(e)) return;
    quickLook.show(file.path);
  }
  // Ordre affiché (tri et groupes compris) : « ‹ précédent · suivant › » de la fiche le suit.
  // Groupes repliés compris : la fiche passe aussi par les fichiers qu'on ne voit pas dans la liste.
  $effect(() => { ficheView.order = groups.flatMap((g) => g.files.map((f) => f.path)); });

  function openCtx(e: MouseEvent, file: AppFile) {
    e.preventDefault();
    ctxMenu = { x: e.clientX, y: e.clientY, file };
  }

  // ── Raccourcis clavier (select-all / deselect-all / flèches / suppr) ───────
  // Ctrl+A : tous les fichiers prêts de la liste filtrée, y compris ceux des groupes repliés (le compteur de la barre
  // précise combien sont cachés). Le curseur va sur le premier fichier VISIBLE.
  function handleSelectAll() {
    // Activer le mode sélection si nécessaire
    if (!encoder.encodeSelectionMode) encoder.setEncodeSelectionMode(true);
    encoder.setEncodeSelection(
      filteredFiles.filter((f) => f.status === "ready").map((f) => f.path)
    );
    // Focaliser le premier fichier
    if (visualFiles.length > 0) inspector.setFocusedPath(visualFiles[0].path);
  }

  // Suppr (configurable) et Retour arrière (alias fixe) → ShortcutManager
  function handleDeleteSelected() {
    if (encoder.encoding) return;
    const toDelete =
      encoder.selectedForEncoding.size > 0
        ? [...encoder.selectedForEncoding]
        : focusedPath
        ? [focusedPath]
        : [];
    if (toDelete.length === 0) return;
    // L'inspecteur montre toujours un fichier : le focus passe au voisin restant (suivant, sinon précédent).
    const gone = new Set(toDelete);
    const order = visualFiles.map((f) => f.path);
    const first = order.findIndex((p) => gone.has(p));
    const next = order.slice(first + 1).find((p) => !gone.has(p)) ?? order.slice(0, Math.max(first, 0)).reverse().find((p) => !gone.has(p)) ?? null;
    deleteFiles(toDelete);
    inspector.setFocusedPath(next);
  }

  // F2 (configurable) → renommage inline du fichier focalisé
  function handleRenameFocused() {
    if (!focusedPath) return;
    if (focusedFile) startInlineRename(focusedFile);
  }

  // Le fichier focalisé reste affiché dans l'inspecteur : seules les cases sont décochées.
  function handleDeselectAll() {
    encoder.clearEncodeSelection();
  }

  function handleKeyboardNav(e: KeyboardEvent) {
    // Calage ou lecteur agrandi affiché à la place de la liste (masquée) : le clavier est pour la vue, pas pour la liste.
    if (syncView.current || ficheView.current) return;
    // Le clavier appartient à une fenêtre, un menu, un champ ou un bouton quand c'est eux qui ont le focus
    // (ex. Espace sur un bouton de la barre d'outils clique ce bouton, il ne coche pas la ligne).
    const overlayOpen = document.querySelector('[aria-modal="true"], [role="menu"]') !== null;
    if (tableKeyBlocked(e.target as HTMLElement | null, e.key, overlayOpen)) return;
    // Échap : quitte le mode sélection (ce qui vide aussi la sélection). Sans effet hors mode sélection,
    // ou si un panneau (ex. extraction) est ouvert : c'est lui qui prend l'Échap.
    if (e.key === "Escape" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      if (extraction.open) return;
      if (encoder.encodeSelectionMode || encoder.extractSelectionMode) {
        e.preventDefault();
        encoder.setEncodeSelectionMode(false);
        encoder.setExtractSelectionMode(false);
      }
      return;
    }

    // Ordre VISUEL : les fichiers des groupes repliés sont ignorés.
    const files = visualFiles;
    if (files.length === 0) return;

    // Début / Fin / Page préc. / Page suiv. : déplacent le curseur sans modifier la sélection ;
    // avec Maj, la sélection s'étend de l'ancre jusqu'à la ligne visée (comme Maj+Clic).
    if ((e.key === "Home" || e.key === "End" || e.key === "PageUp" || e.key === "PageDown") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      // Hauteur d'une ligne et zone visible : mesurées (état de la virtualisation), pas relues dans le DOM.
      const target = jumpFocusIndex(focusedIndex, files.length, e.key, Math.floor(viewH / rowH) - 1);
      const targetPath = files[target].path;
      if (e.shiftKey) {
        const plan = planRangeSelect(
          files, lastSelectedPath, focusedPath, targetPath,
          encoder.selectedForEncoding, encoder.selectedForState,
        );
        if (!encoder.encodeSelectionMode) encoder.setEncodeSelectionMode(true);
        encoder.setEncodeSelection(plan.encodeSelection);
        if (plan.stateSelection) encoder.setStateSelection(plan.stateSelection);
        lastSelectedPath = plan.anchorPath;
      }
      inspector.setFocusedPath(targetPath);
      scrollToFocused(targetPath);
      return;
    }

    // Grille : ← / → fichier précédent / suivant, ↑ / ↓ une rangée ; Maj étend la sélection comme en liste.
    if (grid && isGridKey(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const nextFile = files[gridStep(focusedIndex, files.length, e.key, gridCols())];
      inspector.setFocusedPath(nextFile.path);
      if (e.shiftKey && nextFile.status === "ready") {
        if (!encoder.encodeSelectionMode) encoder.setEncodeSelectionMode(true);
        encoder.toggleEncodeSelection(nextFile.path);
      }
      scrollTileIntoView(nextFile.path);
      return;
    }

    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !e.altKey) {
      e.preventDefault();
      const nextIndex = nextFocusIndex(focusedIndex, files.length, e.key === "ArrowDown" ? 1 : -1);
      const nextFile = files[nextIndex];
      inspector.setFocusedPath(nextFile.path);

      // Shift+Flèche → étendre la sélection
      if (e.shiftKey && nextFile.status === "ready") {
        if (!encoder.encodeSelectionMode) encoder.setEncodeSelectionMode(true);
        encoder.toggleEncodeSelection(nextFile.path);
      }

      scrollToFocused(nextFile.path);
    }

    // Espace → sélectionner/désélectionner le fichier focalisé
    if (e.key === " " && focusedPath) {
      // Uniquement hors encodage (ShortcutManager gère pause/resume sinon)
      if (!encoder.encoding) {
        e.preventDefault();
        const file = files[focusedIndex];
        if (file && file.status === "ready") {
          if (!encoder.encodeSelectionMode) encoder.setEncodeSelectionMode(true);
          encoder.toggleEncodeSelection(file.path);
        }
      }
    }
    // Suppr / Retour / F2 et Infos / Aperçu / FFmpeg / Renommer / Menu contextuel :
    // raccourcis configurables, gérés via ShortcutManager (voir les handlers ci-dessous).
  }

  // ── Actions sur le fichier focalisé (raccourcis configurables) ─────────────
  // Déclenchées par ShortcutManager via les events « shortcut:file-* ». Touches par
  // défaut : I, A, F, R, M — modifiables dans Paramètres › Raccourcis.
  function focusedRow() {
    const file = focusedFile;
    if (!file) return null;
    const row = rowElement(file.path);
    return { file, rect: row?.getBoundingClientRect() };
  }

  function popupPos(rect: DOMRect | undefined, dx: number, dy: number) {
    return {
      x: rect ? rect.right + dx : window.innerWidth / 2,
      y: rect ? rect.bottom + dy : window.innerHeight / 2,
    };
  }

  // i / a / f (E2) : plus de fenêtre — activent l'onglet Infos / Aperçu / Commande de l'inspecteur et y mettent
  // le focus. Les onglets affichent eux-mêmes leurs états vides (fichier en analyse, en erreur…).
  function openInfoFocused() {
    if (!focusedRow()) return;
    void inspector.focusTab("infos");
  }

  function openThumbnailFocused() {
    if (!focusedRow()) return;
    void inspector.focusTab("apercu");
  }

  function openFfmpegFocused() {
    if (!focusedRow()) return;
    void inspector.focusTab("commande");
  }

  function openRenameFocused() {
    const t = focusedRow();
    if (t) openRename(t.file);
  }

  /** « Renommer » s'ouvre SUR le fichier (coin haut-gauche de sa ligne ou de sa carte), pas en dessous. Ligne hors
   *  fenêtre (défilée, groupe replié) : au point du clic s'il y en a un, sinon au centre. */
  function openRename(file: AppFile, fallback?: Pos) {
    const r = rowElement(file.path)?.getBoundingClientRect();
    renamePath = file.path;
    renamePosition = r
      ? { x: r.left, y: r.top }
      : (fallback ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 });
  }

  // « Pistes du fichier » (ex-déplier la ligne) : ouvre l'onglet Pistes de l'inspecteur sur la ligne focalisée.
  function openTracksFocused() {
    const t = focusedRow();
    if (!t || t.file.streams.length === 0) return;
    inspector.setFocusedPath(t.file.path);
    inspector.setActiveTab("pistes");
  }

  // Raccourcis chapitres : ouvre l'onglet Pistes sur la ligne focalisée, puis demande l'action à son panneau
  // (monté dans l'inspecteur ; la demande expire après CHAPTER_REQUEST_TTL_MS).
  // Sans panneau éditable (fichier terminé / en erreur → résumé du résultat, ou sans piste), rien ne se passe.
  function chapterActionFocused(action: ChapterAction) {
    const t = focusedRow();
    if (!t || t.file.streams.length === 0 || resultSummaryKind(t.file)) return;
    inspector.setFocusedPath(t.file.path);
    inspector.setActiveTab("pistes");
    chapterActions.request(t.file.path, action);
  }

  function openMenuFocused() {
    const t = focusedRow();
    if (!t) return;
    ctxMenu = {
      x: t.rect ? t.rect.left + 32 : window.innerWidth / 2,
      y: t.rect ? t.rect.bottom + 2 : window.innerHeight / 2,
      file: t.file,
    };
  }

  // Actions d'ÉTAT au clavier (Entrée / Maj+R / O par défaut) : les mêmes que l'en-tête du menu clic droit,
  // sur le fichier focalisé ou sur toute la sélection s'il en fait partie. Le gestionnaire global
  // (ShortcutManager) fournit `detail.handled` : on y répond `true` seulement si une action a vraiment
  // été lancée, sinon la touche (Entrée, surtout) garde son comportement normal.
  function onStateShortcut(e: Event) {
    const detail = (e as CustomEvent<{ id: ShortcutId; handled: boolean }>).detail;
    const actionId = detail && stateActionOfShortcut(detail.id);
    if (!actionId || !isRunnable(actionId)) return;
    const t = focusedRow();
    if (!t) return;
    const batch = batchOf(t.file, encoder.files, encoder.selectedForEncoding, encoder.selectedForState);
    const action = fileStateActions(t.file, {
      encoding: encoder.encoding, paused: encoder.paused, canMoveFirst: false, batch,
    }).find((a) => a.id === actionId);
    if (!action || action.disabled) return;
    detail.handled = true;
    runStateAction(actionId, action.paths ?? [t.file.path]);
  }

  // Position calculée depuis les hauteurs (lignes et en-têtes) : valable avec ou sans fenêtrage, y compris pour une ligne
  // hors fenêtre (donc absente du DOM). L'en-tête collant masque le haut de la zone visible : on le déduit.
  // ── Vue grille (direction Studio) : mêmes items (groupes, repli, filtres, tri) rangés en tuiles ──
  let grid = $derived(queueLayout.value === "grid");
  let blocks = $derived(grid ? gridBlocks(items) : []);
  /** Rangées de la grille : les grandes œuvres ont leur rangée ; les petites (1 ou 2 fichiers) se suivent côte à côte
   *  sur la même rangée, pour une vraie grille. Leur titre passe sur deux lignes au lieu d'être coupé. */
  let gridRows = $derived(packGridBlocks(blocks));
  /** Éléments par ligne fixés (0 = automatique) et facteur de taille (curseur, 100 % = 1). */
  let fixedCols = $derived(queueLayout.gridCols);
  let gridK = $derived(queueLayout.gridScale / 100);
  /** Colonnes occupées par un bloc d'œuvre rangé côte à côte : ses fichiers, sans dépasser le nombre fixé. */
  const blockSpan = (n: number) => Math.max(1, fixedCols > 0 ? Math.min(n, fixedCols) : n);
  /** Repli / dépli d'un groupe en grille : le bloc de tuiles se replie en hauteur avec un fondu (160 ms × vitesse ;
   *  aucun si « Lignes du tableau » vaut « Aucun » ou si les animations sont coupées). Transition locale : l'affichage
   *  initial de la grille ne joue rien. */
  function gridFold(node: Element) {
    const base = slide(node, { duration: appearance.resolvedMotion.table === "none" ? 0 : motionMs(160) });
    return { ...base, css: (t: number, u: number) => `opacity: ${t};${(base.css?.(t, u) ?? "").replace(/opacity:[^;]*;/, "")}` };
  }
  /** Tuiles par rangée, lues sur la première grille affichée (repli : 1). Sert à ↑ / ↓. */
  function gridCols(): number {
    const g = scrollEl?.querySelector<HTMLElement>(".tile-grid");
    if (!g) return 1;
    return Math.max(1, getComputedStyle(g).gridTemplateColumns.split(" ").filter(Boolean).length);
  }
  /** Fait apparaître la tuile `path` dans la zone visible (seul le conteneur de la file défile). */
  function scrollTileIntoView(path: string) {
    if (!scrollEl) return;
    const el = scrollEl.querySelector<HTMLElement>(`[data-file-path="${CSS.escape(path)}"]`);
    if (!el) return;
    const box = scrollEl.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const sticky = grouped ? groupH : 0;
    if (r.top < box.top + sticky) scrollEl.scrollTop -= box.top + sticky - r.top + 8;
    else if (r.bottom > box.bottom) scrollEl.scrollTop += r.bottom - box.bottom + 8;
  }

  function scrollToFocused(path: string) {
    if (!scrollEl) return;
    if (grid) { scrollTileIntoView(path); return; }
    const idx = itemIndexOfFile(items, path);
    if (idx < 0) return;
    const target = scrollTargetForSpan(offsets[idx], rowH, {
      scrollTop: scrollEl.scrollTop, clientHeight: scrollEl.clientHeight, stickyH: grouped ? groupH : 0,
    });
    if (target !== null) scrollEl.scrollTo({ top: target, behavior: scrollBehavior() });
  }

  // L'inspecteur montre toujours un fichier tant que la file en contient : sans fichier focalisé (ou s'il a disparu
  // de la file), le premier fichier visible le devient. Pas d'état « aucun fichier sélectionné » avec une file pleine.
  $effect(() => {
    const files = encoder.files;
    if (files.length === 0) return;
    const path = focusedPath;
    if (path && files.some((f) => f.path === path)) return;
    inspector.setFocusedPath(visualFiles[0]?.path ?? files[0].path);
  });

  // Premier ajout (file vide → N fichiers) : le bouton cliqué (état vide) a disparu et le focus est parti ailleurs
  // (barre de titre…). On le pose sur le fichier affiché dans l'inspecteur pour que ↑ / ↓ répondent tout de suite.
  // Sans défilement ni animation ; jamais si un champ, un menu ou une fenêtre a le focus.
  let hadFiles = false;
  $effect(() => {
    const has = encoder.files.length > 0;
    const path = focusedPath;
    if (!has) { hadFiles = false; return; }
    if (hadFiles || !path) return;
    hadFiles = true;
    void tick().then(() => {
      const a = document.activeElement as HTMLElement | null;
      if (a && a !== document.body && a.closest("input, textarea, [contenteditable], [role='dialog'], [role='menu']")) return;
      const el = scrollEl?.querySelector<HTMLElement>(`[data-file-path="${CSS.escape(path)}"]`);
      const target = el?.matches("button, [tabindex]") ? el : el?.querySelector<HTMLElement>("button, [tabindex]");
      target?.focus({ preventScroll: true });
    });
  });

  // ── Raccourcis de la file (Alt+↑/↓, F8, Ctrl+J, Ctrl+←/→) : décisions dans queueNav.ts ──
  /** Met le fichier en focus et le fait défiler en vue (sans toucher à la sélection). */
  function focusFile(path: string) {
    inspector.setFocusedPath(path);
    scrollToFocused(path);
  }
  /** Alt+↑ / Alt+↓ : déplace le fichier focalisé d'un cran, avec les mêmes règles que le glisser-déposer. */
  function moveFocused(dir: -1 | 1) {
    if (!focusedPath || editingPath) return;
    if (grouped) { notice.show("Déplacement impossible pendant un groupement : Grouper › Aucun"); return; }
    if (!canReorder()) { notice.show("Déplacement impossible : retirez le tri pendant l'encodage"); return; }
    const target = neighborPath(visualFiles, focusedPath, dir);
    if (!target) return;
    moveRow(focusedPath, target);
    scrollToFocused(focusedPath);
  }
  /** F8 / Maj+F8 : fichier suivant / précédent à revoir (erreur, ignoré, vérification en avertissement). */
  function gotoReview(dir: -1 | 1) {
    const path = nextReviewPath(visualFiles, focusedPath, dir);
    if (path) focusFile(path);
    else notice.show("Aucun fichier à revoir dans la liste affichée");
  }
  /** Ctrl+J : fichier en cours d'encodage. */
  function gotoEncoding() {
    const path = encodingPath(visualFiles) ?? encodingPath(encoder.files);
    if (!path) { notice.show("Aucun fichier en cours d'encodage"); return; }
    if (!visualFiles.some((f) => f.path === path)) { notice.show("Le fichier en cours est masqué (filtre ou groupe replié)"); return; }
    focusFile(path);
  }

  // ── Events custom dispatchés par ShortcutManager + navigation clavier ──────
  onMount(() => {
    const handlers: Record<string, EventListener> = {
      "queue:reveal-series": (e) => void revealSeries(String((e as CustomEvent).detail ?? "")),
      "queue:reveal-movie": (e) => void revealMovie(String((e as CustomEvent).detail ?? "")),
      "queue:work-menu": (e) => openWorkCtx((e as CustomEvent<{ x: number; y: number; work: WorkView }>).detail),
      "shortcut:select-all": handleSelectAll,
      "shortcut:deselect-all": handleDeselectAll,
      "shortcut:delete-selected": handleDeleteSelected,
      "shortcut:rename-file": handleRenameFocused,
      "shortcut:file-info": openInfoFocused,
      "shortcut:file-thumbnail": openThumbnailFocused,
      "shortcut:file-ffmpeg": openFfmpegFocused,
      "shortcut:file-rename": openRenameFocused,
      "shortcut:file-menu": openMenuFocused,
      "shortcut:file-expand": openTracksFocused,
      "shortcut:file-chapter-add": () => chapterActionFocused("add"),
      "shortcut:file-chapter-import": () => chapterActionFocused("import"),
      "shortcut:file-chapter-export": () => chapterActionFocused("export"),
      "shortcut:file-state": onStateShortcut,
      "shortcut:queue-move-up": () => moveFocused(-1),
      "shortcut:queue-move-down": () => moveFocused(1),
      "shortcut:queue-next-issue": () => gotoReview(1),
      "shortcut:queue-prev-issue": () => gotoReview(-1),
      "shortcut:queue-goto-encoding": gotoEncoding,
      "shortcut:queue-collapse-all": () => { if (grouped) collapseAll(); },
      "shortcut:queue-expand-all": () => { if (grouped) expandAll(); },
    };
    const onKeyNav = (e: KeyboardEvent) => handleKeyboardNav(e);
    for (const [name, h] of Object.entries(handlers)) window.addEventListener(name, h);
    window.addEventListener("keydown", onKeyNav);
    return () => {
      for (const [name, h] of Object.entries(handlers)) window.removeEventListener(name, h);
      window.removeEventListener("keydown", onKeyNav);
    };
  });

  // ── Dépôt de fichiers depuis l'OS ─────────────────────────────────────────
  // Listener Tauri unique : voir #lib/fileTable/fileDrop.ts. Ici on ne gère que
  // l'état visuel (overlay) piloté par les events DOM du conteneur.
  let isDragOver = $state(false);
  /** Chemins survolant la fenêtre (connus à l'entrée du glisser natif) : « Relâchez pour ajouter N fichiers ». */
  let dragPaths = $state<string[]>([]);
  // Partagé avec la bande du bas (« N fichiers à ajouter », maquette L1-02) : affichage seul.
  $effect(() => fileDragOver.set(isDragOver, dragPaths));
  let dragEnterCount = 0; // compteur pour ignorer les events des enfants

  onMount(() =>
    startFileDropListener(
      () => {
        isDragOver = false;
        dragEnterCount = 0;
      },
      // Survol piloté par Tauri : les events DOM dragenter/dragleave ne partent pas quand la
      // webview intercepte le glisser natif (dragDropEnabled).
      (over, paths) => {
        isDragOver = over && !encoder.encoding;
        if (paths) dragPaths = paths;
        if (!over) { dragEnterCount = 0; dragPaths = []; }
      },
    ),
  );
  // Fichiers et dossiers reçus par le clic droit de l'Explorateur : même chemin qu'un dépôt.
  onMount(startLaunchPathsListener);

  // ── Modals (état dérivé de encoder.files pour rester à jour) ───────────────
  type Pos = { x: number; y: number };
  const byPath = (p: string | null) => (p ? (encoder.files.find((f) => f.path === p) ?? null) : null);

  let infoPath = $state<string | null>(null);
  let infoPosition = $state<Pos | null>(null);
  let infoFile = $derived(byPath(infoPath));


  let renamePath = $state<string | null>(null);
  let renamePosition = $state<Pos | null>(null);
  let renameFile = $derived(byPath(renamePath));
  function handleRename(n: string) {
    if (renamePath) encoder.renameFile(renamePath, n);
    renamePath = null;
  }

  let ffmpegPath = $state<string | null>(null);
  let ffmpegPosition = $state<Pos | null>(null);
  let ffmpegFile = $derived(byPath(ffmpegPath));

  let errorPath = $state<string | null>(null);
  let errorPosition = $state<Pos | null>(null);
  let errorFile = $derived(byPath(errorPath));

  // Aperçu « appliquer aux fichiers de même structure » (ouvert depuis le menu clic droit)
  let similarPath = $state<string | null>(null);
  let similarPosition = $state<Pos | null>(null);
  let similarFile = $derived(byPath(similarPath));

  // Menu clic droit — l'état interne est délégué à FileContextMenu
  let ctxMenu = $state<{ x: number; y: number; file: AppFile } | null>(null);

  // Clic droit sur un en-tête de groupe (GroupContextMenu) et dans le vide de la file (QueueContextMenu).
  let groupCtx = $state<{ x: number; y: number; group: GroupItem["group"]; collapsed: boolean } | null>(null);
  let queueCtx = $state<{ x: number; y: number } | null>(null);
  // Clic droit sur une œuvre de la colonne de vues (évènement `queue:work-menu` de QueueViews) : mêmes actions qu'un groupe.
  let workCtx = $state<{ x: number; y: number; work: WorkView } | null>(null);
  function openWorkCtx(d: { x: number; y: number; work: WorkView } | undefined) {
    if (!d) return;
    ctxMenu = null; groupCtx = null; queueCtx = null;
    workCtx = d;
  }
  function revealWork(w: WorkView) {
    if (w.kind === "series") void revealSeries(w.norm);
    else void revealMovie(w.path);
  }
  function openGroupCtx(e: MouseEvent, item: GroupItem) {
    e.preventDefault();
    ctxMenu = null; queueCtx = null;
    groupCtx = { ...menuPoint(e), group: item.group, collapsed: item.collapsed };
  }
  /** Vide de la liste : les lignes, tuiles et en-têtes ont déjà pris l'évènement (preventDefault). */
  function openQueueCtx(e: MouseEvent) {
    if (e.defaultPrevented) return;
    e.preventDefault();
    ctxMenu = null; groupCtx = null;
    queueCtx = menuPoint(e);
  }
  function collapseOthers(key: string) {
    markGroupToggle();
    tableView.setCollapsed(groups.filter((g) => g.key !== key).map((g) => g.key));
  }
  /** « Sélectionner les fichiers prêts » d'un groupe : remplace la sélection, comme Ctrl+A limité au groupe. */
  function selectPaths(paths: string[]) {
    if (!encoder.encodeSelectionMode) encoder.setEncodeSelectionMode(true);
    encoder.setEncodeSelection(paths);
    encoder.setStateSelection([]);
    if (paths[0]) inspector.setFocusedPath(paths[0]);
  }

  // Renommage seul : fichiers prêts de la sélection, sinon tous les fichiers prêts.
  const renameReady = $derived.by(() => {
    const ready = encoder.files.filter((f) => f.status === "ready");
    const sel = new Set([...encoder.selectedForEncoding, ...encoder.selectedForState]);
    const picked = sel.size > 0 ? ready.filter((f) => sel.has(f.path)) : ready;
    return picked.map((f) => f.path);
  });
</script>

{#if infoFile && infoPosition}
  <FileInfoModal
    file={infoFile}
    position={infoPosition}
    onclose={() => { infoPath = null; infoPosition = null; }}
  />
{/if}

{#if ffmpegFile && ffmpegPosition}
  <FileFfmpegModal
    file={ffmpegFile}
    position={ffmpegPosition}
    onclose={() => { ffmpegPath = null; ffmpegPosition = null; }}
  />
{/if}

{#if errorFile && errorPosition}
  <FileErrorModal
    file={errorFile}
    position={errorPosition}
    onclose={() => { errorPath = null; errorPosition = null; }}
  />
{/if}

{#if similarFile && similarPosition}
  <SimilarApplyModal
    file={similarFile}
    position={similarPosition}
    onclose={() => { similarPath = null; similarPosition = null; }}
  />
{/if}

{#if renameFile && renamePosition}
  <FileRenameModal
    file={renameFile}
    position={renamePosition}
    onclose={() => { renamePath = null; renamePosition = null; }}
    onrename={handleRename}
  />
{/if}

<FileContextMenu
  menu={ctxMenu}
  onclose={() => (ctxMenu = null)}
  oninfo={(file, x, y) => { infoPath = file.path; infoPosition = { x, y }; }}
  onrename={(file, x, y) => openRename(file, { x, y })}
  onffmpeg={(file, x, y) => { ffmpegPath = file.path; ffmpegPosition = { x, y }; }}
  onerror={(file, x, y) => { errorPath = file.path; errorPosition = { x, y }; }}
  onverify={(file) => inspector.showVerification(file.path)}
  onsimilar={(file, x, y) => { similarPath = file.path; similarPosition = { x, y }; }}
  onmovefirst={(file) => moveFile(file, "first")}
  onmovelast={(file) => moveFile(file, "last")}
  canMoveFirst={(file) => canMoveFile(file, "first")}
  canMoveLast={(file) => canMoveFile(file, "last")}
  presets={allPresets}
  currentPreset={commonPresetId}
  {globalLabel}
  onpreset={applyGroupPreset}
  ondelete={deleteFiles}
/>

<GroupContextMenu
  menu={groupCtx}
  onclose={() => (groupCtx = null)}
  groupCount={groups.length}
  canExpandAll={!noneCollapsed}
  ontoggle={toggleGroup}
  oncollapseOthers={collapseOthers}
  onexpandAll={expandAll}
  onselect={selectPaths}
  presets={allPresets}
  currentPreset={commonPresetId}
  {globalLabel}
  editableCount={(files) => editableOf(files).length}
  onpreset={applyGroupPreset}
  ondelete={deleteFiles}
/>

<WorkContextMenu
  menu={workCtx}
  onclose={() => (workCtx = null)}
  onreveal={revealWork}
  onselect={selectPaths}
  presets={allPresets}
  currentPreset={commonPresetId}
  {globalLabel}
  editableCount={(files) => editableOf(files).length}
  onpreset={applyGroupPreset}
  ondelete={deleteFiles}
/>

<QueueContextMenu
  menu={queueCtx}
  onclose={() => (queueCtx = null)}
  sortOptions={SORT_OPTIONS}
  {sortChoice}
  onsort={setSortChoice}
  groupOptions={GROUP_OPTIONS}
  groupBy={groupByPref}
  ongroup={setGroupBy}
  gridStyleOptions={GRID_STYLE_OPTIONS}
  {grouped}
  {allCollapsed}
  {noneCollapsed}
  oncollapseAll={collapseAll}
  onexpandAll={expandAll}
  {doneCount}
  onclearTable={() => void clearTable()}
/>

{#snippet tile(file: AppFile)}
  <FileTile
    {file}
    isCurrentEncoding={file.path === currentEncodingPath}
    isPending={pendingPaths.has(file.path)}
    isFocused={focusedPath === file.path}
    variant={queueLayout.gridStyle}
    workGrouped={dropWorkTitle}
    {showEpisodeTitle}
    onclick={handleRowClick}
    ondblclick={handleRowDblClick}
    oncontextmenu={openCtx}
  />
{/snippet}

{#snippet groupHeader(item: GroupItem, compact = false)}
    {@const preset = groupPresetLabel(item.group.files)}
    {@const editable = editableOf(item.group.files).length}
    <!-- En-tête de groupe : collant, jamais sélectionnable, compte dans la virtualisation. -->
    <!-- Variante compacte (bloc d'œuvre de la grille) : non collante, affiche réduite, préréglage en bouton icône. -->
    <div class="grp-wrap" class:grp-wrap--compact={compact} role="none" data-group-header={compact ? undefined : true} data-group-key={item.group.key}
      oncontextmenu={(e) => openGroupCtx(e, item)}
      ondblclick={(e) => { if (e.target === e.currentTarget) toggleGroup(item.group.key); /* reste de la ligne seulement (souris ; le clavier passe par le titre) */ }}>
      <Button
        variant="ghost"
        class="grp-head"
        aria-expanded={!item.collapsed}
        title={item.collapsed ? "Déplier le groupe" : "Replier le groupe"}
        onclick={() => toggleGroup(item.group.key)}
      >
        {@const work = groupBy === "season" || groupBy === "series"}
        {@const title = work ? (item.group.parts[0] ?? item.group.label) : item.group.label}
        {@const rest = work ? item.group.parts.slice(1).filter(Boolean) : []}
        {@const detecting = item.group.files.every((f) => f.status === "analysing" || f.status === "pending")}
        {@const fullMeta = detecting ? "Détection en cours…" : [...rest, groupCountLabel(item.group.files.length), formatSize(item.group.totalSizeMb, 0)].join(" · ")}
        <span class="grp-chevron"><ChevronRight class="ico chev-toggle {item.collapsed ? '' : 'chev-toggle--open'}" /></span>
        {#if work && isWorkGroupKey(item.group.key)}<WorkPoster {title} files={item.group.files} size={compact ? "sm" : "md"} />{/if}
        <span class="grp-text">
          <span class="grp-label" title={item.group.label}>{title}</span>
          <!-- Compact (bloc étroit de la grille) : nombre et taille seulement, le reste en infobulle (sinon « Animé · Saison 1 · 1… »). -->
          <span class="grp-meta" title={compact && rest.length ? fullMeta : undefined}>{compact ? [groupCountLabel(item.group.files.length), formatSize(item.group.totalSizeMb, 0)].join(" · ") : fullMeta}</span>
        </span>
      </Button>
      {#if compact}
        {#if editable > 0 && !encoder.encoding}
          <Button variant="ghost" size="sm" class="grp-preset-ico" aria-haspopup="menu"
            aria-label="Préréglage de l'œuvre : {preset}. Changer"
            title="Préréglage : {preset} (changer pour les {editable} fichier{editable > 1 ? 's' : ''} modifiable{editable > 1 ? 's' : ''})"
            onclick={(e) => openPresetMenu(e, item.group.files)}>
            <SlidersHorizontal class="ico-sm" aria-hidden="true" />
          </Button>
        {/if}
      {:else if editable > 0 && !encoder.encoding}
        <Button variant="ghost" size="sm" class="grp-preset grp-preset--btn" aria-haspopup="menu"
          aria-label="Préréglage de l'œuvre : {preset}. Changer"
          title="Changer le préréglage des {editable} fichier{editable > 1 ? 's' : ''} modifiable{editable > 1 ? 's' : ''} de l'œuvre"
          onclick={(e) => openPresetMenu(e, item.group.files)}>
          <SlidersHorizontal class="ico-sm" aria-hidden="true" /><span class="grp-preset-label">{preset}</span>
        </Button>
      {:else}
        <span class="grp-preset" title={encoder.encoding ? "Indisponible pendant un encodage" : "Aucun fichier modifiable : en file, en cours ou terminé"}>
          <SlidersHorizontal class="ico-sm" aria-hidden="true" /><span class="grp-preset-label">{preset}</span>
        </span>
      {/if}
    </div>
{/snippet}

<!-- Zone de dépôt : survol souris via l'action dropTarget (voir lib/actions/dropTarget.ts) ; le dépôt lui-même passe par Tauri. -->
<div
  role="region"
  aria-label="Liste des fichiers — zone de dépôt"
  data-tour="queue"
  class="flex flex-col h-full overflow-hidden relative {isDragOver && encoder.files.length > 0 ? 'outline-2 -outline-offset-2 outline-accent' : ''}"
  use:dropTarget={{
    onenter: () => {
      dragEnterCount++;
      if (!encoder.encoding) { isDragOver = true; }
    },
    onleave: () => {
      dragEnterCount = Math.max(0, dragEnterCount - 1);
      if (dragEnterCount === 0) { isDragOver = false; }
    },
  }}
>
  <!-- Overlay drop ─────────────────────────────────────────── -->
  <!-- File vide : c'est la zone de dépôt de l'écran vide qui s'allume (EmptyState), pas de voile par-dessus. -->
  {#if isDragOver && encoder.files.length > 0}
    <div class="drop-overlay" aria-hidden="true">
      <div class="drop-overlay-inner">
        <Upload class="drop-icon" />
        <span class="drop-label">Déposer des fichiers ou dossiers vidéo</span>
        <span class="drop-hint">{DROP_FORMATS}</span>
      </div>
    </div>
  {/if}

  <!-- Barre de filtres : fait partie du squelette du tableau, donc toujours affichée. Liste vide : grisée et inerte
       (rien à chercher, trier ni filtrer), l'état vide / l'analyse s'affichent plus bas, dans le tableau. -->
  <!-- Liste vide : seuls les contrôles sans objet (filtres, tri, recherche, sélection, Vider) sont inertes et estompés ;
       Ajouter, la colonne de vues, Liste / Grille et « ⋯ » restent utilisables. -->
  <div class="table-bar" class:table-bar--empty={encoder.files.length === 0} class:table-bar--sel={selMode}>
    {#if selMode}
      <!-- Barre de sélection : remplace la barre de la file tant que le mode sélection est actif. -->
      <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon" title="Quitter la sélection (Échap)" aria-label="Quitter la sélection" onclick={exitSelection}>
        <X class="ico" aria-hidden="true" />
      </Button>
      <h2 class="bar-title" aria-live="polite">{selPaths.size === 0 ? "Aucun fichier sélectionné" : `${selPaths.size} fichier${selPaths.size > 1 ? "s" : ""} sélectionné${selPaths.size > 1 ? "s" : ""}`}</h2>
      {#if selPaths.size > 0}<span class="bar-meta">{formatSize(selSizeMb)}</span>{/if}
      {#if selHidden > 0}
        <span class="sel-hidden" title="La sélection inclut les fichiers des groupes repliés (Ctrl+A, Tout…)">dont {selHidden} dans des groupes repliés</span>
      {/if}
      <div class="flex-1"></div>
      <Button variant="ghost" size="sm" class="bar-btn" onclick={selectAllReady} title={withShortcut("Tout sélectionner", "select-all")}>Tout</Button>
      <Button variant="ghost" size="sm" class="bar-btn" onclick={clearSelection} disabled={selPaths.size === 0} title={withShortcut("Tout désélectionner", "deselect-all")}>Aucun</Button>
    {:else}
      <!-- Colonne de vues repliée (choix de l'utilisateur) : ce bouton la rouvre. Fenêtre trop étroite : rien. -->
      {#if !queueViews.shown && queueViews.roomy}
        <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon bar-keep" title={withShortcut("Afficher la colonne de vues", "toggle-views")} aria-label="Afficher la colonne de vues" onclick={() => queueViews.set(false)}>
          <PanelLeftOpen class="ico" aria-hidden="true" />
        </Button>
      {/if}
      <!-- Titre de la file (direction Studio) : la barre se lit comme un en-tête, nombre et poids du lot à côté. -->
      <h2 class="bar-title">File d'attente</h2>
      <span class="bar-meta">{encoder.files.length === 0 ? "Aucun fichier" : `${groupCountLabel(encoder.files.length)} · ${formatSize(totalSizeMb)}`}</span>
      <div class="bar-sep" aria-hidden="true"></div>

      <div class="bar-dim" inert={encoder.files.length === 0}>
      <!-- Filtres par statut : dans la colonne de vues (QueueViews). Ici, seulement le filtre actif, retirable, quand
           la colonne est masquée. -->
      {#if filterStatus !== "all" && !queueViews.shown}
        <Button variant="ghost" size="sm" class="bar-btn btn--on facet-chip" onclick={() => (filterStatus = "all")} aria-label="Retirer le filtre {STATUS_FILTER_LABELS[filterStatus] ?? filterStatus}" title="Retirer le filtre">
          <span class="facet-chip-label">{STATUS_FILTER_LABELS[filterStatus] ?? filterStatus}</span> <X class="ico-sm" aria-hidden="true" />
        </Button>
      {/if}

      <!-- Filtres codec / résolution / préréglage : un seul menu, valeurs présentes dans la liste -->
      {#if facetGroups.length > 0}
        <Popover positioning={{ placement: "bottom-start" }}>
          <Popover.Trigger class="btn btn-ghost btn-sm bar-btn {facetCount > 0 ? 'btn--on' : ''}" title="Filtrer par codec, résolution ou préréglage">
            <ListFilter class="ico" aria-hidden="true" />
            <span>Filtres</span>
            {#if facetCount > 0}<span class="bar-count">{facetCount}</span>{/if}
          </Popover.Trigger>
          <Portal>
            <Popover.Positioner>
              <Popover.Content class="facet-popover">
                {#each facetGroups as g (g.key)}
                  <div class="facet-group" role="radiogroup" aria-label={g.title}>
                    <p class="facet-title">{g.title}</p>
                    <div class="facet-options">
                      {#each g.options as o (o.value)}
                        <Button
                          variant="ghost"
                          size="sm"
                          role="radio"
                          aria-checked={g.value === o.value}
                          class="facet-opt {g.value === o.value ? 'btn--on' : ''}"
                          onclick={() => setFacet(g.key, o.value)}
                          title={o.label}
                        >
                          {#if g.value === o.value}<Check class="ico-sm" aria-hidden="true" />{/if}
                          <span class="facet-opt-label">{o.label}</span>
                        </Button>
                      {/each}
                    </div>
                  </div>
                {/each}
                {#if facetFilterActive}
                  <div class="facet-foot">
                    <Button variant="ghost" size="sm" class="facet-clear" onclick={resetFacetFilters}>Effacer les filtres</Button>
                  </div>
                {/if}
              </Popover.Content>
            </Popover.Positioner>
          </Portal>
        </Popover>

        <!-- Filtres actifs : pastilles retirables -->
        {#if filterCodec !== FACET_ALL}
          <Button variant="ghost" size="sm" class="bar-btn btn--on facet-chip" onclick={() => (filterCodec = FACET_ALL)} aria-label="Retirer le filtre codec {codecLabel(filterCodec)}" title="Retirer le filtre">
            <span class="facet-chip-label">{codecLabel(filterCodec)}</span> <X class="ico-sm" aria-hidden="true" />
          </Button>
        {/if}
        {#if filterResolution !== FACET_ALL}
          <Button variant="ghost" size="sm" class="bar-btn btn--on facet-chip" onclick={() => (filterResolution = FACET_ALL)} aria-label="Retirer le filtre résolution {resolutionLabel(filterResolution)}" title="Retirer le filtre">
            <span class="facet-chip-label">{resolutionLabel(filterResolution)}</span> <X class="ico-sm" aria-hidden="true" />
          </Button>
        {/if}
        {#if filterPreset !== FACET_ALL}
          <Button variant="ghost" size="sm" class="bar-btn btn--on facet-chip" onclick={() => (filterPreset = FACET_ALL)} aria-label="Retirer le filtre préréglage {presetFilterLabel(filterPreset)}" title="Retirer le filtre">
            <span class="facet-chip-label">{presetFilterLabel(filterPreset)}</span> <X class="ico-sm" aria-hidden="true" />
          </Button>
        {/if}
      {/if}

      </div>

      <!-- Disposition : liste (défaut) ou grille de vignettes -->
      <div class="layout-switch" role="group" aria-label="Disposition de la file">
        <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon" aria-pressed={!grid} title={withShortcut("Liste", "queue-toggle-layout")} aria-label="Afficher en liste" onclick={() => queueLayout.set("list")}><List class="ico" aria-hidden="true" /></Button>
        <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon" aria-pressed={grid} title={withShortcut("Grille", "queue-toggle-layout")} aria-label="Afficher en grille" onclick={() => queueLayout.set("grid")}><LayoutGrid class="ico" aria-hidden="true" /></Button>
        {#if !grid}
          <!-- Disposition de la liste : une ligne (32 px, nom seul) ou deux lignes (nom et détails). Même réglage que
               Paramètres › Apparence, mis à portée de main : il dépend du lot en cours (5 fichiers ou 80). -->
          <Popover positioning={{ placement: "bottom-end" }}>
            <Popover.Trigger class="btn btn-ghost btn-sm bar-btn bar-btn--caret" title="Disposition de la liste" aria-label="Disposition de la liste">
              <ChevronDown class="ico-sm" aria-hidden="true" />
            </Popover.Trigger>
            <Portal>
              <Popover.Positioner>
                <Popover.Content class="facet-popover">
                  <div class="facet-group">
                    <p class="facet-title">Lignes</p>
                    <Segmented label="Lignes de la liste" options={LIST_LINES_OPTIONS} value={appearance.listLines} onchange={(v: ListLines) => appearance.setListLines(v)} />
                  </div>
                  <div class="facet-group">
                    <p class="facet-title">Miniature</p>
                    <Segmented label="Miniature dans la liste" options={LIST_THUMB_OPTIONS} value={queueLayout.display.listThumb} onchange={(v: ListThumb) => queueLayout.setDisplay({ listThumb: v })} />
                  </div>
                  <div class="facet-foot">
                    <Button variant="ghost" size="sm" class="facet-clear" onclick={openDisplaySettings}>Plus d'options d'affichage…</Button>
                  </div>
                </Popover.Content>
              </Popover.Positioner>
            </Portal>
          </Popover>
        {:else}
          <!-- Disposition de la grille : cartes (image à gauche) ou vignettes (image au-dessus), et taille des cellules. -->
          <Popover positioning={{ placement: "bottom-end" }}>
            <Popover.Trigger class="btn btn-ghost btn-sm bar-btn bar-btn--caret" title="Disposition de la grille" aria-label="Disposition de la grille">
              <ChevronDown class="ico-sm" aria-hidden="true" />
            </Popover.Trigger>
            <Portal>
              <Popover.Positioner>
                <Popover.Content class="facet-popover">
                  <div class="facet-group">
                    <p class="facet-title">Disposition</p>
                    <Segmented label="Disposition de la grille" options={GRID_STYLE_OPTIONS} value={queueLayout.gridStyle} onchange={(v: GridStyle) => queueLayout.setGridStyle(v)} />
                  </div>
                  <div class="facet-group">
                    <p class="facet-title">Éléments par ligne</p>
                    <GridSizeControls part="cols" />
                  </div>
                  <div class="facet-group">
                    <p class="facet-title">Taille des éléments</p>
                    <GridSizeControls part="scale" />
                  </div>
                  <div class="facet-group">
                    <p class="facet-title">Image</p>
                    <Segmented label="Image de la grille" options={TILE_IMAGE_OPTIONS} value={queueLayout.display.tileImage} onchange={(v: TileImage) => queueLayout.setDisplay({ tileImage: v })} />
                  </div>
                  <div class="facet-group">
                    <p class="facet-title">Espacement</p>
                    <Segmented label="Espacement de la grille" options={GRID_GAP_OPTIONS} value={queueLayout.display.gridGap} onchange={(v: GridGap) => queueLayout.setDisplay({ gridGap: v })} />
                  </div>
                  <div class="facet-foot">
                    <Button variant="ghost" size="sm" class="facet-clear" onclick={openDisplaySettings}>Plus d'options d'affichage…</Button>
                  </div>
                </Popover.Content>
              </Popover.Positioner>
            </Portal>
          </Popover>
        {/if}
      </div>

      <div class="bar-dim" inert={encoder.files.length === 0}>
      <!-- Menus Trier / Grouper : même Popover que « Filtres » -->
      <Popover positioning={{ placement: "bottom-start" }}>
        <Popover.Trigger class="btn btn-ghost btn-sm bar-btn {sort.key ? 'btn--on' : ''}" title="Trier la liste">
          <ArrowUpDown class="ico" aria-hidden="true" />
          <span>Trier : {sortTriggerLabel}</span>
          {#if sort.key}
            {#if sort.dir === "asc"}<ArrowUp class="ico-sm" aria-hidden="true" />{:else}<ArrowDown class="ico-sm" aria-hidden="true" />{/if}
          {/if}
        </Popover.Trigger>
        <Portal>
          <Popover.Positioner>
            <Popover.Content class="facet-popover">
              <div class="facet-group">
                <p class="facet-title">Trier par</p>
                <Segmented label="Trier par" options={SORT_OPTIONS} value={sortChoice} onchange={setSortChoice} />
              </div>
              <div class="facet-group">
                <p class="facet-title">Sens</p>
                <Button size="sm" disabled={!sort.key} onclick={toggleSortDir}
                  aria-label={sort.dir === "asc" ? "Croissant : passer en décroissant" : "Décroissant : passer en croissant"}>
                  {#if sort.dir === "asc"}<ArrowUp class="ico-sm" aria-hidden="true" /> Croissant{:else}<ArrowDown class="ico-sm" aria-hidden="true" /> Décroissant{/if}
                </Button>
              </div>
            </Popover.Content>
          </Popover.Positioner>
        </Portal>
      </Popover>

      <Popover positioning={{ placement: "bottom-start" }}>
        <Popover.Trigger class="btn btn-ghost btn-sm bar-btn {groupByPref !== 'none' ? 'btn--on' : ''}" title="Grouper la liste">
          <Layers class="ico" aria-hidden="true" />
          <span>Grouper : {groupTriggerLabel}</span>
        </Popover.Trigger>
        <Portal>
          <Popover.Positioner>
            <Popover.Content class="facet-popover">
              <div class="facet-group">
                <p class="facet-title">Grouper par</p>
                <Segmented label="Grouper par" options={GROUP_OPTIONS} value={groupByPref} onchange={setGroupBy} />
              </div>
              {#if groupByPref !== "none" && !grouped}
                <p class="facet-note">Aucune série ni saison détectée : la liste reste à plat.</p>
              {:else if grouped}
                <p class="facet-note">Le glisser-déposer est désactivé quand la liste est groupée.</p>
              {/if}
            </Popover.Content>
          </Popover.Positioner>
        </Portal>
      </Popover>

      {#if grouped}
        <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon" disabled={allCollapsed} title={withShortcut("Tout replier", "queue-collapse-all")} aria-label="Replier tous les groupes" onclick={collapseAll}><ChevronsDownUp class="ico" aria-hidden="true" /></Button>
        <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon" disabled={noneCollapsed} title={withShortcut("Tout déplier", "queue-expand-all")} aria-label="Déplier tous les groupes" onclick={expandAll}><ChevronsUpDown class="ico" aria-hidden="true" /></Button>
      {/if}

      {#if filterText || filterStatus !== "all" || facetFilterActive}
        <span class="tabular-nums text-meta text-subtext">
          {filteredFiles.length}/{encoder.files.length}
        </span>
      {/if}

      </div>

      <!-- Spacer -->
      <div class="flex-1"></div>

      <div class="bar-dim" inert={encoder.files.length === 0}>
      <!-- Recherche -->
      <SearchField
        class="ft-search"
        size="sm"
        hotkey
        bind:el={searchInput}
        bind:value={filterText}
        onkeydown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          searchInput?.blur();
        }}
        placeholder="Rechercher…"
        label="Rechercher dans la liste"
      />


      </div>
    {/if}

      <!-- Autres actions du lot (ex-menu Fichier) -->
      <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon" aria-label="Autres actions" title="Autres actions" aria-haspopup="menu" aria-expanded={barMenu?.id === "more"}
        onclick={(e) => openBarMenu("more", e)}>
        <Ellipsis class="ico" aria-hidden="true" />
      </Button>
      <!-- Inspecteur replié (choix de l'utilisateur) : ce bouton le rouvre. Fenêtre trop étroite : rien. -->
      {#if !inspectorPanel.shown && inspectorPanel.roomy}
        <div class="bar-sep" aria-hidden="true"></div>
        <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon bar-keep" title={withShortcut("Afficher l'inspecteur", "toggle-inspector")}
          aria-label="Afficher l'inspecteur" onclick={() => inspectorPanel.set(false)}>
          <PanelRightOpen class="ico" aria-hidden="true" />
        </Button>
      {/if}
  </div>

  {#if presetMenu}
    {@const current = commonPresetId(presetMenu.files)}
    {@const files = presetMenu.files}
    <Menu x={presetMenu.x} y={presetMenu.y} anchor="element" alignEnd label="Préréglage de l'œuvre" onclose={() => (presetMenu = null)}>
      <MenuItem checked={current === ""} onclick={() => applyGroupPreset(files, null)}>Par défaut ({globalLabel})</MenuItem>
      <MenuSeparator />
      {#each allPresets as p (p.id)}
        <MenuItem checked={current === p.id} onclick={() => applyGroupPreset(files, p.id)}>{p.label}</MenuItem>
      {/each}
    </Menu>
  {/if}

  {#if barMenu?.id === "more"}
    <Menu x={barMenu.x} y={barMenu.y} anchor="element" alignEnd label="Autres actions" bind:sub={barSub} flyLabel="Titre dans les lignes"
      onclose={() => { barMenu = null; barSub = null; }}>
      <MenuItem disabled={encoder.encoding} hint={shortcutLabel("extract-subs") ?? undefined} onclick={() => runShortcut("extract-subs")}>Extraire les sous-titres…</MenuItem>
      <MenuItem disabled={encoder.encoding || renameReady.length === 0}
        title="Donne aux sources (sélection, sinon tous les fichiers prêts) leur nom de sortie, sur place : aucune copie, aucun encodage"
        onclick={() => { barMenu = null; renameOnly.open(renameReady); }}>Renommer sans encoder{renameReady.length > 0 ? ` (${renameReady.length})` : ""}…</MenuItem>
      <MenuItem disabled={encoder.encoding || failedCount === 0} onclick={() => { barMenu = null; void encoder.retryFailed(); }}>Réessayer{failedCount > 0 ? ` (${retryNoun(retryCounts(encoder.files))})` : " les échecs"}</MenuItem>
      <MenuSeparator />
      <MenuItem disabled={doneCount === 0} onclick={() => { barMenu = null; encoder.clearDone(); }}>Retirer les terminés{doneCount > 0 ? ` (${doneCount})` : ""}</MenuItem>
      <MenuItem disabled={encoder.files.length === 0 || encoder.encoding} title="Retirer tous les fichiers de la liste (Ctrl+Z pour annuler)" onclick={() => void clearTable()}>Vider la liste</MenuItem>
      <MenuSeparator />
      <!-- Affichage : titre dans les lignes (liste et grille). Le nom écrit sur le disque n'en dépend pas. -->
      <MenuItem sub="row-title" expanded={barSub === "row-title"} value={ROW_TITLE_OPTIONS.find((o) => o.id === queueLayout.rowTitle)?.label}
        title="Ce que montre chaque ligne : le nom sur le disque ne change pas" onclick={() => (barSub = "row-title")}>Titre dans les lignes</MenuItem>
      {#snippet fly()}
        {#each ROW_TITLE_OPTIONS as o (o.id)}
          <MenuItem checked={queueLayout.rowTitle === o.id} hint={o.hint} onclick={() => { queueLayout.setRowTitle(o.id); barMenu = null; barSub = null; }}>{o.label}</MenuItem>
        {/each}
      {/snippet}
    </Menu>
  {/if}

  <!-- Analyse d'un nouveau lot alors que la liste contient déjà des fichiers : bandeau + progression. -->
  {#if encoder.analysis.active && encoder.files.length > 0}
    <AnalysisState variant="banner" done={encoder.analysis.done} total={encoder.analysis.total} oncancel={() => encoder.cancelAnalysis()} />
  {/if}

  <!-- En-tête de colonnes : tri au clic (hors zone défilante, donc hors virtualisation). Toujours affiché : c'est le squelette du
       tableau, l'état vide, l'analyse en cours et « aucun résultat » s'affichent DANS le tableau, sous l'en-tête (grisé si aucun fichier). -->
  <!-- File vide (maquette L1-01) : pas d'en-têtes de colonnes, seulement la zone de dépôt. -->
  {#if !grid && encoder.files.length > 0}<ColumnHeader {sort} onsort={sortByColumn} gutter={scrollGutter} />{/if}

  <!-- Liste -->
  <!-- Un clic dans la liste ne doit pas retirer le détail (c'est la ligne qui s'en charge) : seul le vide autour le fait.
       Le fichier focalisé, lui, reste : l'inspecteur montre toujours un fichier tant que la file en contient. -->
  <!-- Conteneur de défilement sans sémantique propre (role="presentation") : le clic sur le vide, qui retire le détail,
       est un simple raccourci souris. -->
  <div bind:this={scrollEl} data-file-scroll role="presentation" class="flex-1 overflow-y-auto overflow-x-hidden flex flex-col" onscroll={onScroll} oncontextmenu={openQueueCtx} onclick={(e) => {
      if ((e.target as Element).closest(`[${FILE_LIST_ATTR}]`)) return;
      encoder.setDetailFile(null);
    }}>
    {#if encoder.files.length === 0}
      {#if encoder.analysis.active}
        <AnalysisState variant="full" done={encoder.analysis.done} total={encoder.analysis.total} oncancel={() => encoder.cancelAnalysis()} />
      {:else}
        <EmptyState variant="empty" dragOver={isDragOver} {dragPaths} />
      {/if}
    {:else if filteredFiles.length === 0}
      <EmptyState variant="no-results" activeFilters={activeFilterLabels} onClearFilters={clearFilters} />
    {:else if grid}
      <!-- Grille de vignettes : mêmes en-têtes de groupe (collants), tuiles en rangées ; pas de virtualisation (seules les
           tuiles visibles chargent leur vignette), pas de réordonnancement par glisser-déposer (disponible en liste). -->
      <div class="file-grid file-grid--{queueLayout.gridStyle}" class:file-grid--fixed={fixedCols > 0}
        style:--grid-k={gridK} style:--grid-cols={fixedCols > 0 ? fixedCols : null} role="group" aria-label="Fichiers (grille)" data-file-list>
        {#each gridRows as row (row.kind === "single" ? (row.block.group?.key ?? "all") : `pack:${row.blocks[0].group?.key}`)}
          {#if row.kind === "single"}
            {@const b = row.block}
            {#if b.group}{@render groupHeader(b.group)}{/if}
            {#if b.files.length > 0}
              <!-- Retrait, tri, filtre : les tuiles s'effacent et les voisines se replacent (réglage « Lignes du tableau »). -->
              <div class="tile-grid" use:listAnimate={{ queue: true }} transition:gridFold>
                {#each b.files as file (file.path)}{@render tile(file)}{/each}
              </div>
            {/if}
          {:else}
            <!-- Petites œuvres côte à côte : chaque bloc (en-tête compact + ses cellules) occupe une colonne par fichier. -->
            <div class="tile-grid tile-grid--packed">
              {#each row.blocks as b (b.group?.key)}
                <div class="grp-blk" style:grid-column="span {blockSpan(b.files.length)}">
                  {#if b.group}{@render groupHeader(b.group, true)}{/if}
                  {#if b.files.length > 0}
                    <div class="grp-blk-cells" transition:gridFold style:grid-template-columns="repeat({blockSpan(b.files.length)}, minmax(0, 1fr))">
                      {#each b.files as file (file.path)}{@render tile(file)}{/each}
                    </div>
                  {/if}
                </div>
              {/each}
            </div>
          {/if}
        {/each}
      </div>
    {:else}
      <!-- Lignes de hauteur fixe. Virtualisée au-delà de VIRTUAL_MIN : le padding haut / bas remplace les lignes non
           montées (la hauteur totale, donc la barre de défilement, reste juste). -->
      <div
        bind:this={listEl}
        class="file-list"
        role="listbox"
        aria-label="Liste des fichiers"
        aria-multiselectable="true"
        data-file-list
        style:padding-top="{padTop}px"
        style:padding-bottom="{padBottom}px"
        use:listAnimate={{ queue: true, enter: () => groupToggling, disabled: virtual }}
      >
        {#each renderedItems as item (item.key)}
          {#if item.type === "group"}
            {@render groupHeader(item)}
          {:else}
            {@const file = item.file}
            <FileListRow
              {file}
              isCurrentEncoding={file.path === currentEncodingPath}
              isPending={pendingPaths.has(file.path)}
              isFocused={focusedPath === file.path}
              dropEdge={file.path === drag.dragOverPath ? dropEdge : null}
              isBeingDragged={drag.active && drag.draggedPath === file.path}
              reorderable={canDragReorder()}
              editing={editingPath === file.path}
              workGrouped={dropWorkTitle}
              kindInGroup={groupBy === "season" || groupBy === "series"}
              odd={oddPaths.has(file.path)}
              {showEpisodeTitle}
              onrowclick={handleRowClick}
              onrowdblclick={handleRowDblClick}
              onrowcontextmenu={openCtx}
              onarmdrag={drag.arm}
              onshowerror={(e, f) => { errorPath = f.path; errorPosition = { x: e.clientX, y: e.clientY + 8 }; }}
              onstartrename={startInlineRename}
              oncommitrename={commitInlineRename}
              oncancelrename={cancelInlineRename}
            />
          {/if}
        {/each}
      </div>
    {/if}
  </div>
</div>

<style>
  /* ── Barre au-dessus de la liste ── */
  /* Liste vide : barre visible (squelette) mais grisée ; `inert` côté balise la rend non interactive. */
  /* Groupes de contrôles sans objet quand la liste est vide : transparents pour la mise en page (display: contents),
     estompés et inertes (attribut `inert`) tant qu'il n'y a aucun fichier. */
  .bar-dim { display: contents; }
  /* File vide (maquette L1-01) : seuls le titre et « Aucun fichier » restent, plus les boutons qui rouvrent la colonne de
     vues et l'inspecteur ; filtres, tri, recherche, Liste / Grille et « ⋯ » n'ont pas d'objet. */
  .table-bar--empty > :global(:not(.bar-title, .bar-meta, .bar-keep, .flex-1)) { display: none; }
  .table-bar {
    display: flex; align-items: center; flex-wrap: wrap; flex-shrink: 0; gap: var(--sp-4);
    /* Marge verticale réduite (2 px) : contrôle 32 + 2 × 2 + filet 1 = 37 ≤ 40, la barre garde exactement --bar-h
       (avec 4 px, elle montait à 41 px et son filet passait 1 px sous ceux des Vues et de l'inspecteur). */
    box-sizing: border-box;
    padding: var(--sp-1) var(--sp-5);
    min-height: var(--bar-h);  /* même hauteur que l'en-tête du fichier actif (inspecteur) : les filets se prolongent de part et d'autre de la poignée */
    background: var(--bar-bg);
    border-bottom: 1px solid var(--color-border);
  }
  .bar-sep { width: 1px; height: var(--sp-6); flex-shrink: 0; background: var(--color-border); }
  .bar-title { margin: 0; flex-shrink: 0; font-family: var(--font-display); font-size: var(--fs-md); font-weight: 600; color: var(--color-text); white-space: nowrap; }
  .bar-meta { flex-shrink: 0; margin-right: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; font-variant-numeric: tabular-nums; }

  /* ── Contrôles de la barre : UNE recette ──
     <Button variant="ghost" size="sm"> (ou un déclencheur de Popover habillé des mêmes classes .btn) : texte atténué au repos,
     clair au survol, voile neutre à l'état actif (.btn[aria-pressed] / .btn--on, app.css). Ni bordure ni accent : l'accent reste
     au focus clavier, à la sélection de lignes et à l'action principale (Encoder). */
  .table-bar :global(.bar-btn) { flex-shrink: 0; gap: var(--sp-2); padding: 0 var(--sp-3); font-weight: 400; color: var(--color-subtext); }
  .table-bar :global(.bar-btn:hover:not(:disabled)),
  .table-bar :global(.bar-btn:is([aria-pressed="true"], .btn--on)) { color: var(--color-text); }
  .table-bar :global(.bar-btn[data-state="open"]) { background-color: var(--pressed-veil); color: var(--color-text); }
  /* « Vider » : seule l'intention destructive se signale au survol, par la couleur du texte (la bordure ne bouge pas). */
  .bar-count { font-variant-numeric: tabular-nums; }
  .table-bar :global(.bar-btn--icon) { padding: 0 var(--sp-2); }
  /* Flèche du choix de disposition, collée au bouton Grille. */
  .table-bar :global(.bar-btn--caret) { padding: 0 var(--sp-1); }
  /* Filtre actif retirable : même bouton à l'état actif, libellé tronqué. */
  .table-bar :global(.facet-chip) { max-width: 160px; }
  .facet-chip-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  /* Recherche. */
  .bar-dim :global(.ft-search) { flex: 0 1 200px; min-width: 120px; }

  :global(.facet-popover) {
    /* Gabarit des volets (<Flyout>) : marges --sp-5, coins --r-card. */
    display: flex; flex-direction: column; gap: var(--sp-4); min-width: 240px; max-width: 340px; max-height: 70vh; overflow-y: auto;
    padding: var(--sp-5); border-radius: var(--r-card); border: 1px solid var(--color-border);
    background: var(--color-layer-3); box-shadow: var(--sh-popover); z-index: 60;
  }
  /* Titre de groupe du popover : casse normale, comme un en-tête de colonne. */
  .facet-title { margin: 0 0 var(--sp-3); font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  .facet-options { display: flex; flex-wrap: wrap; gap: var(--sp-1); }
  /* Options : mêmes boutons que la barre (rendu en portail, donc hors de .table-bar). */
  :global(.facet-popover .btn.facet-opt) { max-width: 100%; gap: var(--sp-2); padding: 0 var(--sp-3); font-weight: 400; color: var(--color-subtext); }
  :global(.facet-popover .btn.facet-opt:hover),
  :global(.facet-popover .btn.facet-opt.btn--on) { color: var(--color-text); }
  .facet-opt-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .facet-note { margin: 0; max-width: 260px; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .facet-foot { display: flex; justify-content: flex-end; padding-top: var(--sp-4); border-top: 1px solid var(--color-border); }
  :global(.facet-popover .btn.facet-clear) { font-weight: 400; color: var(--color-subtext); }
  :global(.facet-popover .btn.facet-clear:hover) { color: var(--color-text); }
  /* Liste de fichiers : pleine largeur, ne rétrécit pas dans la colonne flex du conteneur de défilement. */
  .file-list { flex: none; width: 100%; box-sizing: border-box; }
  /* Grille : trame de cellules jointives, sans filets (seule la cellule active a une bordure) ; autant de colonnes de
     --cell-min que la largeur en permet. */
  .file-grid { flex: none; width: 100%; box-sizing: border-box; padding-bottom: var(--sp-6); }
  .tile-grid {
    /* Densité (Apparence) : --cell-min et --cell-thumb suivent le même facteur que la hauteur des lignes. */
    display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(var(--cell-min, 300px) * var(--grid-k)), 1fr));
    padding: var(--sp-2) var(--sp-3);
  }
  /* Taille des éléments (curseur, --grid-k = % / 100) : facteur appliqué à la largeur mini et à l'image. Vignettes
     (image au-dessus) : cellules plus étroites que les cartes, l'image prenant toute la largeur. */
  .file-grid { --grid-k: 1; --grid-shape: 1; }
  .file-grid--tiles { --grid-shape: 0.6; }
  .file-grid--tiles .tile-grid { grid-template-columns: repeat(auto-fill, minmax(calc(var(--cell-min, 300px) * var(--grid-k) * var(--grid-shape)), 1fr)); }
  /* Éléments par ligne fixés : exactement N colonnes ; la taille règle alors l'image (largeur en cartes, plafonnée à la
     moitié de la cellule ; hauteur en vignettes). */
  .file-grid--fixed .tile-grid { grid-template-columns: repeat(var(--grid-cols), minmax(0, 1fr)); }
  .file-grid--fixed :global(.btn.tile:not(.tile--v)) { grid-template-columns: min(calc(var(--cell-thumb, 96px) * var(--grid-k)), 50%) minmax(0, 1fr); }
  .file-grid--fixed.file-grid--tiles :global(.tile-img) { aspect-ratio: 16 / calc(9 * (0.5 + var(--grid-k) / 2)); }
  /* Affichage de la file : affiche 2:3 (cellules de vignettes plus étroites, image plus haute) et espacement. */
  :global(html[data-qd~="tile-poster"]) .file-grid--tiles { --grid-shape: 0.42; }
  :global(html[data-qd~="tile-poster"]) .file-grid--fixed :global(.btn.tile:not(.tile--v)) { grid-template-columns: min(calc(var(--cell-thumb, 96px) * var(--grid-k) * 0.6), 40%) minmax(0, 1fr); }
  :global(html[data-qd~="tile-poster"]) .file-grid--fixed.file-grid--tiles :global(.tile-img) { aspect-ratio: 2 / calc(3 * (0.5 + var(--grid-k) / 2)); }
  :global(html[data-qd~="gap-tight"]) .tile-grid { padding: var(--sp-1) var(--sp-2); }
  :global(html[data-qd~="gap-loose"]) .tile-grid { gap: var(--sp-5); padding: var(--sp-4) var(--sp-5); }
  :global(html[data-qd~="gap-loose"]) .grp-blk-cells { gap: var(--sp-5); }
  .layout-switch { display: inline-flex; align-items: center; gap: var(--sp-1); flex-shrink: 0; }

  /* ── En-têtes de groupe ──
     Collants (`top: 0`) dans la liste fenêtrée : le dernier qui atteint le haut recouvre les précédents (même hauteur,
     fond opaque). Hauteur fixe : elle est mesurée par FileTable (`[data-group-header]`) pour le fenêtrage. */
  /* En-tête d'œuvre (direction Studio) : affiche TMDB (monogramme en repli, WorkPoster), titre en semibold et méta atténuée sur deux lignes, préréglage commun
     à droite. Fond de contenu (pas de bandeau) : le filet suffit à séparer, la hiérarchie vient de la typographie. */
  .grp-wrap {
    position: sticky; top: 0; z-index: 2; box-sizing: border-box;
    display: flex; align-items: center; gap: var(--sp-3); padding-right: var(--sp-5);
    height: var(--grp-h, 44px);
    background: var(--color-layer-0); border-bottom: 1px solid var(--color-border);
  }
  /* Le titre prend la place disponible ; le préréglage de l'œuvre se cale sur la colonne État (même largeur
     --col-state, même marge droite que les lignes), pour que les en-têtes forment une colonne régulière. */
  .grp-wrap :global(.btn.grp-head) {
    display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-4);
    flex: 1 1 auto; min-width: 0; height: 100%; min-height: 0; padding: 0 var(--sp-3);
    border: 0; border-radius: 0; background-color: transparent;
    font-size: var(--fs-md); font-weight: 400; color: var(--color-text); text-align: left;
  }
  .grp-chevron { display: inline-flex; flex: none; color: var(--color-subtext2); }
  .grp-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .grp-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .grp-meta { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; font-variant-numeric: tabular-nums; }
  /* Sans bordure, contenu aligné sur le début de la colonne État : la boîte déborde de --sp-2 de chaque côté (zone de
     survol), compensée par la marge droite négative. */
  .grp-preset, .grp-wrap :global(.btn.grp-preset) {
    flex: none; display: inline-flex; align-items: center; justify-content: flex-start; gap: var(--sp-2);
    box-sizing: border-box; width: calc(var(--col-state) + 2 * var(--sp-2)); margin-right: calc(-1 * var(--sp-2));
    height: var(--ctl-h-sm); padding: 0 var(--sp-2); border-radius: var(--r-ctl);
    font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .grp-preset-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Puce cliquable : même gabarit, voile au survol (la bordure ne bouge pas). */
  .grp-wrap :global(.btn.grp-preset--btn) { min-height: 0; font-weight: 400; color: var(--color-subtext); }
  .grp-wrap :global(.btn.grp-preset--btn:hover) { color: var(--color-text); }
  /* Bloc d'œuvre de la grille (petites œuvres côte à côte) : en-tête compact au-dessus de ses cellules. Non collant
     (plusieurs en-têtes côte à côte se chevaucheraient), affiche réduite, préréglage en bouton icône (nom au survol). */
  .grp-blk { display: flex; flex-direction: column; min-width: 0; }
  .grp-blk-cells { display: grid; }
  .grp-wrap.grp-wrap--compact { position: static; height: calc(var(--ctl-h-lg) + var(--sp-5)); padding-block: var(--sp-2); margin: 0 var(--sp-2); padding-right: var(--sp-1); border-bottom-color: var(--color-border); }
  .grp-wrap--compact :global(.btn.grp-head) { flex: 1 1 0; gap: var(--sp-3); padding: 0 var(--sp-2); font-size: var(--fs-xs); }
  .grp-wrap--compact .grp-meta { font-size: var(--fs-2xs); }
  /* Bloc étroit : le titre de l'œuvre passe sur deux lignes au lieu d'être coupé. */
  .grp-wrap--compact .grp-label { white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; line-height: 1.3; }
  .grp-wrap--compact :global(.btn.grp-head) { height: auto; min-height: var(--ctl-h-lg); text-align: left; }
  .grp-wrap--compact :global(.btn.grp-preset-ico) { flex: none; min-height: 0; color: var(--color-subtext); }
  .grp-wrap--compact :global(.btn.grp-preset-ico:hover) { color: var(--color-text); }

  /* Pendant le réordonnancement d'une ligne (classe posée par RowDragController) : flèche normale, comme l'Explorateur
     (le trait d'insertion montre la destination ; pas de main « grabbing » de page web). */
  :global(body.row-dragging), :global(body.row-dragging) * {
    cursor: default !important;
    user-select: none !important;
  }

  /* Barre de sélection (mode sélection actif) : teinte de sélection des lignes, mêmes boutons que la barre (.bar-btn). */
  .table-bar.table-bar--sel { background: var(--row-selected); }
  .sel-hidden { padding: 0 var(--sp-2); font-size: var(--fs-xs); white-space: nowrap; color: var(--color-subtext); }
  /* ── Drop overlay ─────────────────────────────────────────────────────── */
  /* Glisser-déposer : la liste s'estompe sous un voile du fond de contenu, cerné d'un contour d'accent net (2 px, au bord
     de la zone). Ni flou ni pointillés ; un seul fondu court, qui répond au geste. */
  .drop-overlay {
    position: absolute;
    inset: 0;
    z-index: 50;
    display: flex;
    align-items: center;
    justify-content: center;
    background: color-mix(in srgb, var(--color-layer-0) 88%, transparent);
    pointer-events: none;
    outline: 2px solid var(--color-accent);
    outline-offset: -2px;
    animation: drop-in calc(0.12s * var(--motion-scale, 1)) ease-out backwards;
  }
  @keyframes drop-in { from { opacity: 0; } to { opacity: 1; } }
  .drop-overlay-inner {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-3);
    max-width: 420px;
    padding: 0 var(--sp-6);
    text-align: center;
  }
  .drop-overlay-inner :global(.drop-icon) { width: 24px; height: 24px; color: var(--color-accent); }
  .drop-label { font-size: var(--fs-subtitle); font-weight: 600; color: var(--color-text); }
  .drop-hint { font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
</style>