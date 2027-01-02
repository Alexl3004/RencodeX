<script lang="ts">
  import { Menu, MenuItem, MenuSeparator } from "#components/base";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { donePaths } from "#lib/fileTable/doneFiles";
  import { listAnimate } from "#lib/actions/listAnimate";
  import { dropTarget } from "#lib/actions/dropTarget";
  import { tableView } from "#lib/fileTable/tableView.store.svelte";
  import { saveTablePrefs } from "#lib/fileTable/tablePrefs";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { fileEstimates } from "#lib/stores/encoding/fileEstimates.svelte";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import { ficheView } from "#lib/stores/app/ficheView.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { type AppFile } from "#lib/stores/types";

  import FileContextMenu from "#components/menus/FileContextMenu.svelte";
  import GroupContextMenu from "#components/menus/GroupContextMenu.svelte";
  import WorkContextMenu from "#components/menus/WorkContextMenu.svelte";
  import { filesOfWork, workKeys, workViews, type WorkView } from "#lib/fileTable/queueViewsModel";
  import QueueContextMenu from "#components/menus/QueueContextMenu.svelte";
  import { menuPoint } from "#components/menus/menuPoint";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { clearConfirm } from "#lib/stores/app/clearConfirm.svelte";
  import FileListRow from "#components/fileTable/FileListRow.svelte";
  import FileTile from "#components/fileTable/FileTile.svelte";
  import FileModals from "#components/fileTable/FileModals.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { gridBlocks, packGridBlocks, CARD_WIDTH, TILE_SHAPE, tileColumns, tileStretch, type GridBlock } from "#lib/fileTable/gridModel";
  import { cssVars, DEFAULT_APPEARANCE } from "#lib/stores/appearance/appearanceModel";
  import { rowFlash } from "#lib/stores/app/rowFlash.svelte";
  import { queueLayout } from "#lib/stores/app/queueLayout.svelte";
  import { displayOrder } from "#lib/stores/app/displayOrder.svelte";
  import EmptyState from "#components/fileTable/EmptyState.svelte";
  import { fileDragOver } from "#lib/stores/app/fileDragOver.svelte";
  import AnalysisState from "#components/fileTable/AnalysisState.svelte";
  import ColumnHeader from "#components/fileTable/ColumnHeader.svelte";
  import GroupHeader from "#components/fileTable/GroupHeader.svelte";
  import QueueBar from "#components/fileTable/QueueBar.svelte";
  import QueueChips from "#components/fileTable/QueueChips.svelte";
  import WorkSheet from "#components/fileTable/WorkSheet.svelte";
  import { QueueFilters, STATUS_FILTER_LABELS, codecLabel, resolutionLabel } from "#lib/fileTable/queueFilters.svelte";
  import { GRID_STYLE_OPTIONS, GROUP_OPTIONS, SORT_OPTIONS, applySortChoice, sortChoiceOf } from "#lib/fileTable/queueBarOptions";
  import { flushSync, onMount, onDestroy, tick, untrack } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { Upload } from "@lucide/svelte";
  import { computePendingPaths, sameSet, nextSort, computeStatusCounts, filterAndSortFiles, computeFacets, FACET_ALL, PRESET_GLOBAL, groupFiles, resolveGroupBy, seriesInfo, isWorkGroupKey, isMovieGroupKey, type FileGroup, type GroupBy, type SortKey } from "#lib/fileTable/sortFilter";
  import { flattenGroups, panelItems, visualFiles as toVisualFiles, collapsedFilePaths, countHiddenSelected, precedingGroupIndexes, itemIndexOfFile, foldAllRows, foldedHeight, type FoldRows, type GroupLook, type ListItem, type GroupItem } from "#lib/fileTable/listItems";
  import { CUSTOM_LABEL, CUSTOM_PRESET, filePresetCell } from "#lib/stores/encoding/filePreset";
  import { fileSettingsUi } from "#lib/stores/encoding/fileSettingsUi.svelte";
  import { describeActiveFilters } from "#lib/fileTable/activeFilters";
  import { presetLabel as globalPresetLabel } from "#lib/stores/encoding/progressView";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import { quickLook } from "#lib/stores/app/quickLook.svelte";
  import { planRowClick, selectAllOf, FILE_LIST_ATTR } from "#lib/fileTable/selection";
  import { moveTarget, type MoveWhere } from "#lib/fileTable/queueOrder";
  import { RowDragController } from "#lib/fileTable/rowDrag.svelte";
  import { startFileDropListener } from "#lib/fileTable/fileDrop";
  import { VIDEO_EXTENSIONS } from "#lib/fileTable/videoFormats";
  import { startLaunchPathsListener } from "#lib/fileTable/launchPaths";
  import { scrollBehavior, motionMs } from "#lib/motion";
  import { slide } from "svelte/transition";
  import { computeItemWindow, buildOffsets, offsetsOf, itemIndexAt, scrollTargetForSpan } from "#lib/fileTable/virtualWindow";
  import { createTableShortcuts } from "#lib/fileTable/tableShortcuts";

  // ── Filtre / tri ──────────────────────────────────────────────────────────
  // Les filtres sont relus depuis `tableView.filters` à chaque montage : le tableau est démonté
  // au changement d'onglet, ils ne doivent pas revenir à « Tous ». Recopiés dans le store dès
  // qu'ils changent (cf. $effect plus bas) ; en mémoire seulement, ils repartent à zéro au
  // lancement suivant.
  const filters = new QueueFilters();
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
  let rowH = $state(52);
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
    const path = encoder.progress ? encoder.currentPath : null;
    return path && encoder.files.some((f) => f.path === path && f.status === "encoding") ? path : null;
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

  // Le filtre de statut peut aussi être écrit dans le store (ailleurs que dans la barre) : on le reprend ici.
  $effect(() => {
    const st = tableView.filters.status;
    untrack(() => { if (st !== filters.status) filters.status = st; });
  });

  // Mémorise les filtres pour le prochain montage du tableau (changement d'onglet).
  $effect(() => {
    tableView.filters = filters.snapshot();
  });

  let allPresets = $derived(encoder.allEncodePresets());
  let knownPresetIds = $derived(new Set(allPresets.map((p) => p.id)));
  let facets = $derived(computeFacets(encoder.files, knownPresetIds));

  // Libellé du préréglage effectif d'un fichier (même texte que la colonne Préréglage).
  let globalLabel = $derived(globalPresetLabel(encoder.activePresetId, encoder.customPresets) ?? "Personnalisé");
  function presetLabelOf(f: AppFile): string {
    return filePresetCell(encoder.filePresetState(f), globalLabel).text;
  }
  let doneCount = $derived(donePaths(encoder.files).length);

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
  /** Préréglage commun des fichiers : son id, `""` = par défaut (global), `CUSTOM_PRESET` = paramètres propres, `null` = mixte. */
  function commonPresetId(files: readonly AppFile[]): string | null {
    const ids = new Set(files.map((f) => { const st = encoder.filePresetState(f); return st.kind === "preset" ? st.preset.id : st.kind === "custom" ? CUSTOM_PRESET : ""; }));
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
    return id === CUSTOM_PRESET ? CUSTOM_LABEL : (allPresets.find((p) => p.id === id)?.label ?? id);
  }

  // Une valeur de filtre qui n'existe plus dans la liste (fichiers retirés) repasse sur « Tous ».
  $effect(() => {
    if (filters.codec !== FACET_ALL && !facets.codecs.includes(filters.codec)) filters.codec = FACET_ALL;
    if (filters.resolution !== FACET_ALL && !facets.resolutions.includes(filters.resolution)) filters.resolution = FACET_ALL;
    if (
      filters.preset !== FACET_ALL &&
      !(filters.preset === PRESET_GLOBAL ? facets.hasGlobal : facets.presetIds.includes(filters.preset))
    ) filters.preset = FACET_ALL;
  });

  const presetFilterLabel = (id: string) => (id === PRESET_GLOBAL ? "Réglages globaux" : presetOptionLabel(id));
  /** Filtres actifs en clair, pour l'état « aucun résultat ». */
  let activeFilterLabels = $derived(
    describeActiveFilters(
      filters.snapshot(),
      { status: (st) => STATUS_FILTER_LABELS[st] ?? st, codec: codecLabel, resolution: resolutionLabel, preset: presetFilterLabel },
    ),
  );

  // Menus « Trier » et « Grouper » : dans QueueBar ; mêmes choix dans le menu du vide de la file (QueueContextMenu).
  const sortChoice = $derived(sortChoiceOf(sort.key));
  // Clic sur un titre de colonne : asc → desc → aucun tri (voir `nextSort`).
  function sortByColumn(key: SortKey) { tableView.sort = nextSort(sort, key); }
  function setGroupBy(g: GroupBy) { tableView.groupBy = g; }

  /** Vide recherche + filtres de statut et de facettes (sans toucher au tri). */
  function clearFilters() { filters.clear(); }

  let statusCounts = $derived(computeStatusCounts(encoder.files, pendingPaths));

  // Plus aucun fichier terminé (retirés ici ou depuis le bandeau du bas) : le filtre « Terminé » repasse sur « Tous ».
  let prevDoneCount = 0; // non réactif : sert seulement à détecter le passage à zéro
  $effect(() => {
    const d = statusCounts.done;
    if (d === 0 && prevDoneCount > 0 && filters.status === "done") filters.status = "all";
    prevDoneCount = d;
  });
  let prevCheckCount = 0; // même règle pour « À vérifier »
  $effect(() => {
    const d = statusCounts.check;
    if (d === 0 && prevCheckCount > 0 && filters.status === "check") filters.status = "all";
    prevCheckCount = d;
  });

  // Œuvre isolée depuis la colonne Vues (null = toutes) ; retombe sur « toutes » si l'œuvre a quitté la file.
  const workKeyOf = $derived(workKeys(encoder.files));
  let workFilter = $derived(tableView.work);
  $effect(() => {
    const w = tableView.work;
    if (w && !encoder.files.some((f) => workKeyOf(f) === w)) untrack(() => (tableView.work = null));
  });
  let filteredFiles = $derived.by(() => {
    const out = filterAndSortFiles(encoder.files, {
      status: filters.status, text: filters.text, sort, pending: pendingPaths,
      codec: filters.codec, resolution: filters.resolution, preset: filters.preset,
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
  // Présentation des groupes : œuvre affichée seule = sa fiche remplace l'en-tête ; liste : un film seul, ou un fichier « Sans série »,
  // est un panneau à lui seul. Ces groupes n'ont pas d'en-tête, donc pas de repli.
  const grid = $derived(queueLayout.value === "grid");
  let soloWork = $derived(workFilter ? workViews(encoder.files).find((w) => w.key === workFilter) ?? null : null);
  const lookOf = (g: FileGroup): GroupLook =>
    !grouped || (soloWork && groups.length === 1) ? "headless" : !grid && workGrouped && (!isWorkGroupKey(g.key) || (isMovieGroupKey(g.key) && g.files.length === 1)) ? "solo" : "panel";
  let foldable = $derived(groups.filter((g) => lookOf(g) === "panel"));
  let collapsedKeys = $derived(new Set(tableView.collapsed.filter((k) => foldable.some((g) => g.key === k))));
  // Liste aplatie {group | file} : c'est ELLE qui est fenêtrée (les en-têtes comptent comme des lignes à part entière).
  let items = $derived<ListItem[]>(panelItems(groups, collapsedKeys, lookOf));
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
    const all = selectAllOf(filteredFiles);
    encoder.setEncodeSelection(all.encode);
    encoder.setStateSelection(all.state);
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
  // En-têtes (et films seuls) collants : tous `position: sticky; top: −écart` dans la même liste ; le dernier qui a dépassé le haut recouvre les
  // précédents (même hauteur, fond opaque). Si l'en-tête du groupe courant est sorti de la fenêtre montée, on le remonte
  // devant la fenêtre (`pinnedGroup`) pour qu'il reste collé.
  let groupH = $state(63);
  /** En-têtes d'œuvre et films seuls : même hauteur, écart au-dessus du panneau compris. */
  const isTall = (it: ListItem) => it.type === "group" || !!it.solo;
  /** Écart au-dessus d'un panneau (--sp-4) : il défile, l'en-tête collant ne garde que le reste. */
  const PANEL_GAP = 8;
  const stickyH = $derived(foldable.length > 0 ? groupH - PANEL_GAP : 0);
  /** Haut de la liste dans la zone défilante (fiche de l'œuvre au-dessus). */
  let listTop = $state(0);
  let offsets = $derived(buildOffsets(items.map(isTall), rowH, groupH));
  /** Lignes animées par un repli / dépli en cours, et leur ouverture (0 à 1) : voir `playFold`. */
  let foldRows = $state.raw<FoldRows | null>(null);
  let foldOpen = $state(1);
  /** Liste affichée : celle de `items`, sauf pendant un repli / dépli (lignes visibles du groupe, hauteurs en mouvement). */
  let shown = $derived(foldRows ? panelItems(groups, collapsedKeys, lookOf, foldRows) : items);
  let shownOffsets = $derived(foldRows
    ? offsetsOf(shown.map((it) => (isTall(it) ? groupH : it.type === "file" && it.fold ? foldedHeight(it.fold, foldOpen, rowH) : rowH)))
    : offsets);
  let win = $derived(computeItemWindow(shownOffsets, Math.max(0, scrollTop - listTop), viewH));
  let virtual = $derived(win.virtual);
  let groupOf = $derived(precedingGroupIndexes(shown));
  let pinnedGroup = $derived.by((): ListItem | null => {
    const first = shown[win.start];
    if (!win.virtual || win.start === 0 || first?.type !== "file" || first.solo) return null;
    const gi = groupOf[win.start];
    return gi >= 0 && gi < win.start ? shown[gi] : null;
  });
  let renderedItems = $derived.by((): ListItem[] => {
    const slice = win.virtual ? shown.slice(win.start, win.end) : shown;
    return pinnedGroup ? [pinnedGroup, ...slice] : slice;
  });
  // L'en-tête remonté occupe sa hauteur au-dessus de la fenêtre : on la retire du padding pour que rien ne bouge.
  let padTop = $derived(pinnedGroup ? Math.max(0, win.padTop - groupH) : win.padTop);
  let padBottom = $derived(win.padBottom);
  /** « Plus d'options d'affichage… » (menus de disposition) : Paramètres › Apparence, sur la carte « Affichage de la file ». */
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
    if (listEl && scrollEl) {
      const top = listEl.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollEl.scrollTop;
      if (Math.abs(top - listTop) > 0.5) listTop = top;
    }
    const row = listEl?.querySelector<HTMLElement>(".frow-wrap:not(.frow-wrap--solo) [data-file-path]");
    const h = row?.getBoundingClientRect().height ?? 0;
    if (h > 0 && Math.abs(h - rowH) > 0.5) rowH = h;
    const head = listEl?.querySelector<HTMLElement>("[data-group-header], .frow-wrap--solo");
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
  const allCollapsed = $derived(foldable.length > 0 && foldable.every((g) => collapsedKeys.has(g.key)));
  const noneCollapsed = $derived(collapsedKeys.size === 0);
  // Repli / dépli (liste) : le corps du panneau glisse sous son en-tête et la suite de la liste l'accompagne. Seules les
  // lignes visibles jouent l'animation (`foldRows`) ; leurs hauteurs suivent `foldOpen` (1 = ouvert), donc le défilement et
  // la fenêtre montée restent justes à chaque image.
  /** Pendant le repli et juste après : listAnimate ne rejoue pas ces mouvements. */
  let listQuiet = $state(false);
  let foldRaf = 0;
  let quietTimer: ReturnType<typeof setTimeout> | undefined;
  const foldMs = () => (grid || appearance.resolvedMotion.level !== "full" || appearance.resolvedMotion.table === "none" ? 0 : motionMs(200));
  function endFold() {
    if (!foldRows) return;
    cancelAnimationFrame(foldRaf);
    foldRows = null;
    clearTimeout(quietTimer);
    quietTimer = setTimeout(() => (listQuiet = false), 80);
  }
  onDestroy(() => { cancelAnimationFrame(foldRaf); clearTimeout(quietTimer); });
  /** Applique `change` (repli ou dépli) en l'animant. `scroll` : position de défilement à tenir, selon l'ouverture. */
  function playFold(rows: FoldRows, opening: boolean, change: () => void, scroll?: (open: number) => number) {
    const ms = foldMs();
    clearTimeout(quietTimer);
    listQuiet = true;
    foldRows = rows;
    const step = (t: number) => {
      foldOpen = opening ? cubicOut(t) : 1 - cubicOut(t);
      if (scroll) scrollTop = scroll(foldOpen);
      flushSync();
      if (scroll && scrollEl) scrollEl.scrollTop = scroll(foldOpen);
    };
    change();
    step(0);
    let start = 0;
    const frame = (now: number) => {
      start ||= now;
      const t = Math.min(1, (now - start) / ms);
      step(t);
      if (t < 1) foldRaf = requestAnimationFrame(frame);
      else endFold();
    };
    foldRaf = requestAnimationFrame(frame);
  }
  function collapseAll() {
    endFold();
    const change = () => tableView.setCollapsed(groups.map((g) => g.key));
    if (scrollEl) { scrollEl.scrollTop = 0; scrollTop = 0; }
    if (foldMs() === 0) { change(); return; }
    playFold(foldAllRows(groups, lookOf, collapsedKeys, viewH - listTop, rowH, groupH), false, change);
  }
  function expandAll() {
    endFold();
    const change = () => tableView.setCollapsed([]);
    if (foldMs() === 0 || scrollTop > 0) { change(); return; }
    // Les groupes que le dépli pousse hors de l'écran restent fermés jusqu'à la fin.
    const rows = new Map([...collapsedKeys].map((k) => [k, { from: 0, count: 0 }]));
    for (const [k, v] of foldAllRows(groups, lookOf, new Set(), viewH - listTop, rowH, groupH)) if (collapsedKeys.has(k)) rows.set(k, v);
    playFold(rows, true, change);
  }

  /** « Vider la liste » (menu « … ») : retire tous les fichiers de la liste, après confirmation (Ctrl+Z pour annuler). */
  async function clearTable() {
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
    endFold();
    const idx = items.findIndex((it) => it.type === "group" && it.group.key === key);
    const wasOpen = idx >= 0 && !(items[idx] as Extract<ListItem, { type: "group" }>).collapsed;
    const top = idx >= 0 ? listTop + offsets[idx] + (grid ? 0 : PANEL_GAP) : 0;
    const change = () => tableView.toggleCollapsed(key);
    /** Lignes déjà passées sous l'en-tête collant (px) : le repli ramène l'en-tête en haut de la zone visible. */
    const passed = wasOpen && scrollEl ? Math.max(0, scrollEl.scrollTop - top) : 0;
    if (idx >= 0 && scrollEl && foldMs() > 0) {
      const from = Math.floor(passed / rowH);
      const rest = passed - from * rowH;
      playFold(new Map([[key, { from, count: Math.ceil(viewH / rowH) + 1 }]]), !wasOpen, change, passed > 0 ? (open) => top + rest * open : undefined);
      return;
    }
    change();
    if (passed > 0 && scrollEl) {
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
    scrollEl.scrollTo({ top: listTop + offsets[idx], behavior: scrollBehavior() });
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

  // Retour d'action non bloquant : « N fichiers retirés · Annuler » (15 s). S'appuie sur l'historique existant (Ctrl+Z).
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
      onBox: !!(e.target as Element | null)?.closest?.("[data-sel-box]"),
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

  /** « Renommer » s'ouvre SUR le fichier (coin haut-gauche de sa ligne ou de sa carte), pas en dessous. Ligne hors
   *  fenêtre (défilée, groupe replié) : au point du clic s'il y en a un, sinon au centre. */
  function openRename(file: AppFile, fallback?: Pos) {
    const r = rowElement(file.path)?.getBoundingClientRect();
    modals?.show("rename", file.path, r
      ? { x: r.left, y: r.top }
      : (fallback ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 }));
  }

  // Position calculée depuis les hauteurs (lignes et en-têtes) : valable avec ou sans fenêtrage, y compris pour une ligne
  // hors fenêtre (donc absente du DOM). L'en-tête collant masque le haut de la zone visible : on le déduit.
  // ── Vue grille (direction Studio) : mêmes items (groupes, repli, filtres, tri) rangés en tuiles ──
  let blocks = $derived(grid ? gridBlocks(items) : []);
  /** Rangées de la grille : les grandes œuvres ont leur rangée ; les petites (1 ou 2 fichiers) se suivent côte à côte
   *  sur la même rangée, pour une vraie grille. Leur titre passe sur deux lignes au lieu d'être coupé. */
  let gridRows = $derived(packGridBlocks(blocks));
  /** Éléments par ligne fixés (0 = automatique) et facteur de taille (curseur, 100 % = 1). */
  let fixedCols = $derived(queueLayout.gridCols);
  let gridK = $derived(queueLayout.gridScale / 100);
  /** Colonnes occupées par un bloc d'œuvre rangé côte à côte : ses fichiers, sans dépasser le nombre fixé. */
  const blockSpan = (n: number) => Math.max(1, fixedCols > 0 ? Math.min(n, fixedCols) : n);
  // Taille fixe (défaut) : tous les éléments ont la largeur du curseur, quelle que soit l'œuvre ; la place restante est à droite.
  const exact = $derived(fixedCols === 0 && queueLayout.gridFit === "fixed");
  // Vignettes en « Auto » : colonnes calculées par rangée (gridModel.tileColumns) pour ne pas laisser de trou évitable ;
  // l'image d'une rangée élargie grandit d'autant. La hauteur suit toujours chaque cran du curseur.
  let gridW = $state(0);
  const tilesAuto = $derived(queueLayout.gridStyle === "tiles" && fixedCols === 0 && queueLayout.gridFit === "auto");
  const tileGap = $derived(({ tight: 4, normal: 8, loose: 12 })[queueLayout.display.gridGap]);
  const tileLook = $derived.by(() => {
    const shape = TILE_SHAPE[queueLayout.display.tileImage === "poster" ? "poster" : "capture"];
    const min = parseFloat(cssVars({ ...DEFAULT_APPEARANCE, density: appearance.density })["--cell-min"] ?? "300") * gridK
      * (queueLayout.gridStyle === "cards" ? CARD_WIDTH : shape.width);
    return { min, height: min * shape.ratio };
  });
  /** Style d'une rangée de `count` vignettes ; `inset` : marges et filets du panneau. Rien hors du mode automatique. */
  function tileRow(count: number, inset: number): string | undefined {
    if (!tilesAuto || gridW <= 0) return undefined;
    const fit = tileColumns(count, gridW - inset, tileLook.min, tileGap);
    // Affiches : pas d'élargissement (elles deviendraient démesurées ou rognées), sauf le fichier seul, présenté à l'horizontale.
    const c = queueLayout.display.tileImage === "poster" && count > 1 ? { base: fit.base, cols: fit.base } : fit;
    return `grid-template-columns: repeat(${c.cols}, minmax(0, 1fr)); --tile-img-h: ${Math.round(tileLook.height * tileStretch(c))}px`;
  }
  const packedCount = (blocks: readonly GridBlock[]) => blocks.reduce((n, b) => n + blockSpan(Math.max(1, b.files.length)), 0);

  /** Repli / dépli d'un groupe en grille : le bloc de tuiles se replie en hauteur avec un fondu (160 ms × vitesse ;
   *  aucun si « Lignes du tableau » vaut « Aucun » ou si les animations sont coupées). Transition locale : l'affichage
   *  initial de la grille ne joue rien. */
  function gridFold(node: Element) {
    const base = slide(node, { duration: appearance.resolvedMotion.table === "none" ? 0 : motionMs(160) });
    return { ...base, css: (t: number, u: number) => `opacity: ${t};${(base.css?.(t, u) ?? "").replace(/opacity:[^;]*;/, "")}` };
  }
  /** Tuiles par rangée, lues sur la grille du fichier courant (repli : 1). Sert à ↑ / ↓. */
  function gridCols(): number {
    // Comptées à l'écran, dans le bloc du fichier courant : leur nombre dépend de l'œuvre et du réglage.
    const at = focusedPath ? scrollEl?.querySelector<HTMLElement>(`[data-file-path="${CSS.escape(focusedPath)}"]`) : null;
    const g = at?.closest<HTMLElement>(".tile-grid") ?? scrollEl?.querySelector<HTMLElement>(".tile-grid");
    if (!g) return 1;
    const perRow = new Map<number, number>();
    for (const t of g.querySelectorAll<HTMLElement>("[data-file-path]")) {
      const top = Math.round(t.getBoundingClientRect().top);
      perRow.set(top, (perRow.get(top) ?? 0) + 1);
    }
    return Math.max(1, ...perRow.values());
  }
  /** Fait apparaître la tuile `path` dans la zone visible (seul le conteneur de la file défile). */
  function scrollTileIntoView(path: string) {
    if (!scrollEl) return;
    const el = scrollEl.querySelector<HTMLElement>(`[data-file-path="${CSS.escape(path)}"]`);
    if (!el) return;
    const box = scrollEl.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const sticky = grouped ? groupH - PANEL_GAP : 0;
    if (r.top < box.top + sticky) scrollEl.scrollTop -= box.top + sticky - r.top + 8;
    else if (r.bottom > box.bottom) scrollEl.scrollTop += r.bottom - box.bottom + 8;
  }

  function scrollToFocused(path: string) {
    if (!scrollEl) return;
    if (grid) { scrollTileIntoView(path); return; }
    const idx = itemIndexOfFile(items, path);
    if (idx < 0) return;
    const target = scrollTargetForSpan(listTop + offsets[idx], isTall(items[idx]) ? groupH : rowH, {
      scrollTop: scrollEl.scrollTop, clientHeight: scrollEl.clientHeight, stickyH: isTall(items[idx]) ? 0 : stickyH,
    });
    if (target !== null) scrollEl.scrollTo({ top: target, behavior: scrollBehavior() });
  }

  // Fichier à montrer (ajout d'un fichier déjà présent) : focalisé et amené en vue.
  $effect(() => {
    const path = rowFlash.revealPath;
    if (!path) return;
    rowFlash.revealPath = null;
    untrack(() => { inspector.setFocusedPath(path); scrollToFocused(path); });
  });

  // L'inspecteur montre toujours un fichier tant que la file en contient : sans fichier focalisé (ou s'il a disparu
  // de la file), le premier fichier visible le devient. Pas d'état « aucun fichier sélectionné » avec une file pleine.
  $effect(() => {
    const files = encoder.files;
    if (files.length === 0) return;
    const path = focusedPath;
    if (path && files.some((f) => f.path === path)) return;
    inspector.setFocusedPath(visualFiles[0]?.path ?? files[0].path);
  });

  // ── Focus clavier : la liste est un seul arrêt de tabulation ──
  // L'élément tabulable est le fichier actif ; s'il est masqué (groupe replié, filtre) ou hors des lignes montées, le
  // premier fichier visible prend le relais.
  const visualIndex = $derived(new Map(visualFiles.map((f, i) => [f.path, i] as const)));
  const tabStopPath = $derived.by(() => {
    if (focusedPath && visualIndex.has(focusedPath)) {
      if (grid || !virtual || renderedItems.some((it) => it.type === "file" && it.file.path === focusedPath)) return focusedPath;
    }
    if (grid || !virtual) return visualFiles[0]?.path ?? null;
    const first = items.slice(itemIndexAt(offsets, scrollTop)).find((it) => it.type === "file");
    return first?.type === "file" ? first.file.path : null;
  });
  /** Arrivée au clavier sur un autre fichier que l'actif : il le devient (sinon les touches agiraient ailleurs). */
  function onListFocus(e: FocusEvent) {
    const el = e.target as HTMLElement;
    const path = el.dataset.filePath;
    if (path && path !== focusedPath && el.matches(":focus-visible")) inspector.setFocusedPath(path);
  }
  // Le focus réel suit le fichier actif quand il est déjà dans la liste (ou nulle part : la ligne vient de disparaître).
  // La ligne visée peut ne pas être montée tout de suite (saut avec Fin, défilement animé) : on l'attend 3 s au plus.
  $effect(() => {
    const path = focusedPath;
    if (!path) return;
    let until = performance.now() + 3000;
    let frame = 0;
    const follow = () => {
      const a = document.activeElement as HTMLElement | null;
      const free = !a || a === document.body;
      if (!free && !(a.dataset.filePath && scrollEl?.contains(a))) return;
      if (free && document.querySelector('[aria-modal="true"], [role="menu"]')) return;
      if (a?.dataset.filePath === path) return;
      const el = rowElement(path);
      if (el) el.focus({ preventScroll: true });
      else if (performance.now() < until) frame = requestAnimationFrame(follow);
    };
    void tick().then(follow);
    return () => { until = 0; cancelAnimationFrame(frame); };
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

  // ── Raccourcis clavier et évènements de ShortcutManager : #lib/fileTable/tableShortcuts.ts ──
  const shortcuts = createTableShortcuts({
    get filteredFiles() { return filteredFiles; },
    get visualFiles() { return visualFiles; },
    get focusedPath() { return focusedPath; },
    get focusedFile() { return focusedFile; },
    get focusedIndex() { return focusedIndex; },
    get viewH() { return viewH; },
    get rowH() { return rowH; },
    get grid() { return grid; },
    get grouped() { return grouped; },
    get editingPath() { return editingPath; },
    get lastSelectedPath() { return lastSelectedPath; },
    set lastSelectedPath(v) { lastSelectedPath = v; },
    gridCols, scrollToFocused, scrollTileIntoView, rowElement, startInlineRename, deleteFiles, openRename,
    openFileMenu: (m) => { ctxMenu = m; },
    canReorder, moveRow, revealSeries, revealMovie, openWorkCtx, collapseAll, expandAll,
  });
  onMount(() => shortcuts.listen());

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

  // ── Fenêtres sur un fichier (Renommer, FFmpeg, Erreur, Similaires) : état dans FileModals ──
  type Pos = { x: number; y: number };
  let modals = $state<ReturnType<typeof FileModals>>();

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
    endFold();
    tableView.setCollapsed(groups.filter((g) => g.key !== key).map((g) => g.key));
  }
  /** Affiche l'œuvre du fichier seule, depuis l'en-tête de son panneau. */
  function isolate(f: AppFile) {
    tableView.work = workKeyOf(f);
    if (scrollEl) { scrollEl.scrollTop = 0; scrollTop = 0; }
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

<FileModals bind:this={modals} />

<FileContextMenu
  menu={ctxMenu}
  onclose={() => (ctxMenu = null)}
  onrename={(file, x, y) => openRename(file, { x, y })}
  onffmpeg={(file, x, y) => modals?.show("ffmpeg", file.path, { x, y })}
  onerror={(file, x, y) => modals?.show("error", file.path, { x, y })}
  onverify={(file) => inspector.showVerification(file.path)}
  onsimilar={(file, x, y) => modals?.show("similar", file.path, { x, y })}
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
  onsort={applySortChoice}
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
    tabStop={tabStopPath === file.path}
    variant={queueLayout.gridStyle}
    workGrouped={dropWorkTitle}
    onclick={handleRowClick}
    ondblclick={handleRowDblClick}
    oncontextmenu={openCtx}
  />
{/snippet}

{#snippet workSheet()}
  {#if soloWork}
    {@const files = filesOfWork(encoder.files, soloWork)}
    <WorkSheet work={soloWork} {files} pending={pendingPaths} preset={groupPresetLabel(files)} editable={editableOf(files).length}
      onpreset={openPresetMenu} onselect={selectPaths}
      oncontext={(e, work) => { e.preventDefault(); e.stopPropagation(); openWorkCtx({ ...menuPoint(e), work }); }} />
  {/if}
{/snippet}

{#snippet groupHeader(item: GroupItem, compact = false)}
  <GroupHeader {item} {compact} {groupBy} preset={groupPresetLabel(item.group.files)} editable={editableOf(item.group.files).length}
    ontoggle={toggleGroup} oncontext={openGroupCtx} onpreset={openPresetMenu}
    onisolate={workGrouped && isWorkGroupKey(item.group.key) && !soloWork && item.group.files.length > 0 ? () => isolate(item.group.files[0]) : undefined} />
{/snippet}

<!-- Tête de la file, sur toute la largeur de l'espace de travail (grille de +page) : QueueBar. -->
<QueueBar
  {filters} {facets} {presetOptionLabel} {statusCounts} solo={!!soloWork}
  grouped={foldable.length > 0} {allCollapsed} oncollapseall={collapseAll} onexpandall={expandAll}
  {selMode} selCount={selPaths.size} selFiles={encoder.files.filter((f) => selPaths.has(f.path))} {selSizeMb} {selHidden}
  onselectall={selectAllReady} onclearselection={clearSelection} onexitselection={exitSelection} onremove={deleteFiles}
  onclear={clearTable} {renameReady}
/>

<!-- Zone de dépôt : survol souris via l'action dropTarget (voir lib/actions/dropTarget.ts) ; le dépôt lui-même passe par Tauri. -->
<div
  role="region"
  aria-label="Liste des fichiers — zone de dépôt"
  data-tour="queue"
  class="filetable-slot {isDragOver && encoder.files.length > 0 ? 'outline-2 -outline-offset-2 outline-accent' : ''}"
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

  {#if presetMenu}
    {@const current = commonPresetId(presetMenu.files)}
    {@const files = presetMenu.files}
    <Menu x={presetMenu.x} y={presetMenu.y} anchor="element" alignEnd label="Préréglage de l'œuvre" onclose={() => (presetMenu = null)}>
      <MenuItem checked={current === ""} onclick={() => applyGroupPreset(files, null)}>Par défaut ({globalLabel})</MenuItem>
      <MenuSeparator />
      {#each allPresets as p (p.id)}
        <MenuItem checked={current === p.id} onclick={() => applyGroupPreset(files, p.id)}>{p.label}</MenuItem>
      {/each}
      <MenuSeparator />
      {@const reason = fileSettingsUi.blockedReason(files)}
      <MenuItem checked={current === CUSTOM_PRESET} disabled={!!reason} note={reason}
        onclick={() => { fileSettingsUi.open(files); presetMenu = null; /* dans cet ordre : `files` vient du menu */ }}>Paramètres d'encodage…</MenuItem>
    </Menu>
  {/if}

  <!-- Analyse d'un nouveau lot alors que la liste contient déjà des fichiers : bandeau + progression. -->
  {#if encoder.analysis.active && encoder.files.length > 0}
    <AnalysisState variant="banner" done={encoder.analysis.done} total={encoder.analysis.total} oncancel={() => encoder.cancelAnalysis()} />
  {/if}

  {#if encoder.files.length > 0}
    <QueueChips {filters} {presetOptionLabel} workTitle={soloWork?.title ?? null} shown={filteredFiles.length} total={encoder.files.length} />
  {/if}

  <!-- En-tête de colonnes : tri au clic (hors zone défilante, donc hors virtualisation). Toujours affiché : c'est le squelette du
       tableau, l'état vide, l'analyse en cours et « aucun résultat » s'affichent DANS le tableau, sous l'en-tête (grisé si aucun fichier). -->
  <!-- File vide (maquette L1-01) : pas d'en-têtes de colonnes, seulement la zone de dépôt. -->
  {#if !grid && encoder.files.length > 0 && !soloWork}<ColumnHeader {sort} onsort={sortByColumn} />{/if}

  <!-- Liste -->
  <!-- Un clic dans la liste ne doit pas retirer le détail (c'est la ligne qui s'en charge) : seul le vide autour le fait.
       Le fichier focalisé, lui, reste : l'inspecteur montre toujours un fichier tant que la file en contient. -->
  <!-- Conteneur de défilement sans sémantique propre (role="presentation") : le clic sur le vide, qui retire le détail,
       est un simple raccourci souris. -->
  <div bind:this={scrollEl} data-file-scroll role="presentation" class="file-scroll" style:padding-right="calc(var(--sp-5) - {scrollGutter}px)" onscroll={onScroll} onfocusin={onListFocus} oncontextmenu={openQueueCtx} onclick={(e) => {
      if ((e.target as Element).closest(`[${FILE_LIST_ATTR}], .sheet-wrap`)) return;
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
      {@render workSheet()}
      <!-- Grille de vignettes : mêmes en-têtes de groupe (collants), tuiles en rangées ; pas de virtualisation (seules les
           tuiles visibles chargent leur vignette), pas de réordonnancement par glisser-déposer (disponible en liste). -->
      <div class="file-grid file-grid--{queueLayout.gridStyle}" class:file-grid--fixed={fixedCols > 0} bind:clientWidth={gridW}
        class:file-grid--exact={exact} style:--tile-w={exact ? `${Math.round(tileLook.min)}px` : null} style:--tile-img-h={exact ? `${Math.round(tileLook.height)}px` : null}
        style:--grid-k={gridK} style:--grid-cols={fixedCols > 0 ? fixedCols : null} role="group" aria-label="Fichiers (grille)" data-file-list>
        {#each gridRows as row (row.kind === "single" ? (row.block.group?.key ?? "all") : `pack:${row.blocks[0].group?.key}`)}
          {#if row.kind === "single"}
            {@const b = row.block}
            {#if b.group}{@render groupHeader(b.group)}{/if}
            {#if b.files.length > 0}
              <!-- Retrait, tri, filtre : les tuiles s'effacent et les voisines se replacent (réglage « Lignes du tableau »). -->
              <div class="tile-grid" class:tile-grid--alone={!b.group} class:tile-grid--wide={tilesAuto && b.files.length === 1} style={tileRow(b.files.length, tileGap * 2 + 2)} use:listAnimate={{ queue: true }} transition:gridFold>
                {#each b.files as file (file.path)}{@render tile(file)}{/each}
              </div>
            {/if}
          {:else}
            <!-- Petites œuvres côte à côte : chaque bloc (en-tête compact + ses cellules) occupe une colonne par fichier. -->
            <div class="tile-grid tile-grid--packed" class:tile-grid--wide={tilesAuto && packedCount(row.blocks) === 1} style={tileRow(packedCount(row.blocks), 0)}>
              {#each row.blocks as b (b.group?.key)}
                <div class="grp-blk" style:grid-column="span {blockSpan(b.files.length)}" style:--blk-n={blockSpan(b.files.length)}>
                  {#if b.group}{@render groupHeader(b.group, true)}{/if}
                  {#if b.files.length > 0}
                    <div class="grp-blk-cells" transition:gridFold style:grid-template-columns={exact ? null : `repeat(${blockSpan(b.files.length)}, minmax(0, 1fr))`}>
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
      {@render workSheet()}
      <!-- Œuvre seule : les titres de colonnes sont sous sa fiche, au-dessus de ses fichiers. -->
      {#if soloWork}<ColumnHeader {sort} onsort={sortByColumn} />{/if}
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
        use:listAnimate={{ queue: true, disabled: virtual || listQuiet }}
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
              tabStop={tabStopPath === file.path}
              pos={(visualIndex.get(file.path) ?? 0) + 1}
              total={visualFiles.length}
              dropEdge={file.path === drag.dragOverPath ? dropEdge : null}
              isBeingDragged={drag.active && drag.draggedPath === file.path}
              reorderable={canDragReorder()}
              editing={editingPath === file.path}
              first={item.first}
              last={item.last}
              solo={item.solo}
              clipH={item.fold ? foldedHeight(item.fold, foldOpen, rowH) : null}
              workGrouped={dropWorkTitle && !item.solo}
              kindInGroup={workGrouped && !item.solo}
              odd={oddPaths.has(file.path)}
              {showEpisodeTitle}
              onrowclick={handleRowClick}
              onrowdblclick={handleRowDblClick}
              onrowcontextmenu={openCtx}
              onarmdrag={drag.arm}
              onshowerror={(e, f) => modals?.show("error", f.path, { x: e.clientX, y: e.clientY + 8 })}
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
  /* La barre au-dessus de la liste (titre, filtres, tri, recherche, « ⋯ ») est dans QueueBar. */
  /* Liste de fichiers : pleine largeur, ne rétrécit pas dans la colonne flex du conteneur de défilement. */
  .file-list { flex: none; width: 100%; box-sizing: border-box; }
  /* Colonne centrale : marge de l'espace de travail à gauche et à droite ; la barre de défilement tient dans celle de droite. */
  .filetable-slot { position: relative; display: flex; flex-direction: column; min-width: 0; min-height: 0; padding: 0 var(--sp-5); overflow: hidden; }
  .file-scroll { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden auto; margin-right: calc(-1 * var(--sp-5)); }
  .file-scroll::after { content: ""; flex: none; height: var(--sp-5); }
  /* Grille : trame de cellules jointives, sans filets (seule la cellule active a une bordure) ; autant de colonnes de
     --cell-min que la largeur en permet. */
  .file-grid { flex: none; width: 100%; box-sizing: border-box; }
  .tile-grid {
    /* Densité (Apparence) : --cell-min et --cell-thumb suivent le même facteur que la hauteur des lignes. */
    display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(var(--cell-min, 300px) * var(--grid-k)), 1fr));
    padding: var(--sp-3);
    border: 1px solid var(--color-border); border-top: 0; border-radius: 0 0 var(--r-card) var(--r-card); background: var(--color-layer-2);
  }
  .tile-grid--alone { margin-top: var(--sp-4); border-top: 1px solid var(--color-border); border-radius: var(--r-card); }
  /* Taille des éléments (curseur, --grid-k = % / 100) : facteur appliqué à la largeur mini et à l'image. Vignettes
     (image au-dessus) : cellules plus étroites que les cartes, l'image prenant toute la largeur. */
  .file-grid { --grid-k: 1; --grid-shape: 1; }
  /* Bandes : cartes séparées ; `auto-fit` : une œuvre de moins de fichiers que de colonnes remplit quand même sa rangée. */
  .file-grid--cards { --grid-shape: 0.93; }
  .file-grid--cards .tile-grid { grid-template-columns: repeat(auto-fit, minmax(calc(var(--cell-min, 300px) * var(--grid-k) * var(--grid-shape)), 1fr)); }
  .file-grid .tile-grid { gap: var(--sp-4); padding: var(--sp-4); }
  .file-grid .grp-blk-cells { gap: var(--sp-4); padding: var(--sp-4); }
  /* Vignettes : colonnes et hauteur d'image posées par rangée (tileRow). Fichier seul : image à gauche, infos à droite. */
  .file-grid--tiles:not(.file-grid--fixed) :global(.tile-img) { aspect-ratio: auto; height: var(--tile-img-h); }
  .tile-grid--wide :global(.btn.tile.tile--v) { grid-template-columns: 46% minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) 4px; }
  .tile-grid--wide :global(.tile-img) { grid-row: 1 / 3; grid-column: 1; }
  .tile-grid--wide :global(.tile-bar) { grid-row: 2; grid-column: 2; }
  .tile-grid--wide :global(.btn.tile.tile--v .tile-body) { grid-row: 1; grid-column: 2; justify-content: center; gap: var(--sp-5); padding: var(--sp-5) var(--sp-6); }
  /* Taille fixe : colonnes de la largeur du curseur, alignées à gauche ; un bloc d'œuvre ajoute ses marges autour de ses éléments. */
  .file-grid--exact { --tile-gap: var(--sp-4); }
  :global(html[data-qd~="gap-tight"]) .file-grid--exact { --tile-gap: var(--sp-2); }
  :global(html[data-qd~="gap-loose"]) .file-grid--exact { --tile-gap: var(--sp-5); }
  .file-grid--exact .tile-grid, .file-grid--exact .grp-blk-cells { grid-template-columns: repeat(auto-fill, min(100%, var(--tile-w))); }
  .file-grid--exact .tile-grid.tile-grid--packed { display: flex; flex-wrap: wrap; align-items: flex-start; }
  .file-grid--exact .grp-blk { flex: none; max-width: 100%; width: calc(var(--tile-w) * var(--blk-n) + var(--tile-gap) * (var(--blk-n) + 1) + 2px); }
  /* Éléments par ligne fixés : exactement N colonnes ; la taille règle alors la hauteur (de la bande, ou de
     l'image en vignettes). */
  .file-grid--fixed .tile-grid { grid-template-columns: repeat(var(--grid-cols), minmax(0, 1fr)); }
  .file-grid--fixed.file-grid--tiles :global(.tile-img) { aspect-ratio: 16 / calc(9 * (0.5 + var(--grid-k) / 2)); }
  /* Affichage de la file : affiche 2:3 (cellules de vignettes plus étroites, image plus haute) et espacement. */
  :global(html[data-qd~="tile-poster"]) .tile-grid--wide :global(.btn.tile.tile--v) { grid-template-columns: calc(var(--tile-img-h) / 1.5) minmax(0, 1fr); }
  :global(html[data-qd~="tile-poster"]) .file-grid--fixed.file-grid--tiles :global(.tile-img) { aspect-ratio: 2 / calc(3 * (0.5 + var(--grid-k) / 2)); }
  :global(html[data-qd~="gap-tight"]) .tile-grid { gap: var(--sp-2); padding: var(--sp-2); }
  :global(html[data-qd~="gap-tight"]) .grp-blk-cells { gap: var(--sp-2); padding: var(--sp-2); }
  :global(html[data-qd~="gap-loose"]) .tile-grid { gap: var(--sp-5); padding: var(--sp-5); }
  :global(html[data-qd~="gap-loose"]) .grp-blk-cells { gap: var(--sp-5); padding: var(--sp-5); }

  /* En-têtes de groupe : GroupHeader. Bloc d'œuvre de la grille (petites œuvres côte à côte) : en-tête compact au-dessus de ses cellules. */
  .file-grid .tile-grid.tile-grid--packed { gap: var(--sp-4); margin-top: var(--sp-4); padding: 0; border: 0; border-radius: 0; background: none; }
  .grp-blk { display: flex; flex-direction: column; min-width: 0; box-sizing: border-box; border: 1px solid var(--color-border); border-radius: var(--r-card); background: var(--color-layer-2); }
  .grp-blk-cells { display: grid; padding: var(--sp-3); }

  /* Pendant le réordonnancement d'une ligne (classe posée par RowDragController) : flèche normale, comme l'Explorateur
     (le trait d'insertion montre la destination ; pas de main « grabbing » de page web). */
  :global(body.row-dragging), :global(body.row-dragging) * {
    cursor: default !important;
    user-select: none !important;
  }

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