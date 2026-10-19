<script lang="ts">
  import { Field } from "$components/base";
  import { listAnimate } from "$lib/actions/listAnimate";
  import { tableView } from "$lib/fileTable/tableView.store.svelte";
  import { saveTablePrefs } from "$lib/fileTable/tablePrefs";
  import {
    COL_ORDER, effectiveWidths, isDefaultWidths,
  } from "$lib/fileTable/columnWidths";
  import { withShortcut } from "$lib/stores/prefs/shortcuts.store.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { type AppFile } from "$lib/stores/types";
  import FileRenameModal from "$components/modals/FileRenameModal.svelte";
  import FileInfoModal from "$components/modals/FileInfoModal.svelte";
  import ThumbnailModal from "$components/modals/ThumbnailModal.svelte";
  import FileFfmpegModal from "$components/modals/FileFfmpegModal.svelte";
  import FileErrorModal from "$components/modals/FileErrorModal.svelte";
  import { verifyReportUi } from "$lib/stores/encoding/verifyReportUi.svelte";
  import TrackPanel from "$components/fileTable/TrackPanel.svelte";
  import ResultSummary from "$components/fileTable/ResultSummary.svelte";
  import { resultSummaryKind } from "$lib/stores/encoding/resultSummary";
  import { toggleExpanded, pruneExpanded } from "$lib/fileTable/expandedRows";
  import { chapterActions, type ChapterAction } from "$lib/fileTable/chapterActions.svelte";
  import ExternalSubModal from "$components/modals/ExternalSubModal.svelte";
  import FileContextMenu from "$components/menus/FileContextMenu.svelte";
  import SimilarApplyModal from "$components/modals/SimilarApplyModal.svelte";
  import FileTableHeader from "$components/fileTable/FileTableHeader.svelte";
  import FileRow from "$components/fileTable/FileRow.svelte";
  import EmptyState from "$components/fileTable/EmptyState.svelte";
  import { onMount, onDestroy } from "svelte";
  import { X, Search, ListChecks, Upload, ListFilter, Check } from "@lucide/svelte";
  import { Popover, Portal } from "@skeletonlabs/skeleton-svelte";
  import {
    nextSort, computePendingPaths, sameSet, computeStatusCounts, filterAndSortFiles,
    computeFacets, FACET_ALL, PRESET_GLOBAL,
    type SortKey, type StatusFilter,
  } from "$lib/fileTable/sortFilter";
  import { CODEC_LABELS, RESOLUTION_LABELS } from "$lib/stores/encoding/autoPreset";
  import { filePresetCell } from "$lib/stores/encoding/filePreset";
  import { presetLabel as globalPresetLabel } from "$lib/stores/encoding/progressView";
  import { extraction } from "$lib/stores/extraction/extraction.store.svelte";
  import { planRowClick, planRangeSelect, nextFocusIndex, jumpFocusIndex, tableKeyBlocked, isStateSelectable } from "$lib/fileTable/selection";
  import { batchOf, fileStateActions, stateActionOfShortcut } from "$lib/fileTable/contextActions";
  import { runStateAction, isRunnable } from "$lib/fileTable/stateRunner";
  import type { ShortcutId } from "$lib/stores/prefs/shortcuts.store.svelte";
  import { autoHiddenCols, type OptCol } from "$lib/fileTable/columns";
  import { columnsStore } from "$lib/fileTable/columns.store.svelte";
  import { moveTarget, type MoveWhere } from "$lib/fileTable/queueOrder";
  import { RowDragController } from "$lib/fileTable/rowDrag.svelte";
  import { startFileDropListener } from "$lib/fileTable/fileDrop";
  import { scrollBehavior, motionMs, motionReduced, playClearAnimation } from "$lib/motion";
  import { slide, fade } from "svelte/transition";
  import { cubicOut } from "svelte/easing";

  // ── Filtre / tri / colonnes ───────────────────────────────────────────────
  // Les filtres sont relus depuis `tableView.filters` à chaque montage : le tableau est démonté
  // au changement d'onglet, ils ne doivent pas revenir à « Tous ». Recopiés dans le store dès
  // qu'ils changent (cf. $effect plus bas) ; en mémoire seulement, ils repartent à zéro au
  // lancement suivant.
  let filterText = $state(tableView.filters.text);
  let searchInput = $state<HTMLInputElement | null>(null);
  let filterStatus = $state<StatusFilter>(tableView.filters.status);
  // Tri et largeurs de colonnes : restaurés depuis la session précédente (tableView.store,
  // aussi utilisé par l'import de configuration).
  let sort = $derived(tableView.sort);
  let colWidths = $derived(tableView.colWidths); // %
  function toggleSort(key: SortKey) { tableView.sort = nextSort(tableView.sort, key); }
  // Sauvegarde (différée : le redimensionnement à la souris change la valeur en continu).
  $effect(() => {
    const snapshot = tableView.snapshot();
    const t = setTimeout(() => saveTablePrefs(snapshot), 250);
    return () => clearTimeout(t);
  });
  // Choix de l'utilisateur (persisté) ; les colonnes sans information en plus sont masquées
  // d'office (autoHidden) sans toucher à ce choix : elles reviennent d'elles-mêmes.
  let userHiddenCols = $derived(columnsStore.hidden);
  let autoHidden = $derived(
    autoHiddenCols(encoder.files.map((f) => encoder.filePresetState(f).kind)).filter((k) => !userHiddenCols.includes(k)),
  );
  let hiddenCols = $derived([...userHiddenCols, ...autoHidden]);
  function toggleCol(k: OptCol) { columnsStore.toggle(k); }
  let showSize  = $derived(!hiddenCols.includes("size"));
  let showAudio = $derived(!hiddenCols.includes("audio"));
  let showSubs  = $derived(!hiddenCols.includes("subs"));
  let showTime  = $derived(!hiddenCols.includes("time"));
  let showPreset = $derived(!hiddenCols.includes("preset"));
  // Colonnes affichées, dans l'ordre : « Fichier de sortie » et « Statut » sont toujours là.
  let visibleCols = $derived(
    COL_ORDER.filter((k) => k === "name" || k === "status" || !hiddenCols.includes(k as OptCol)),
  );
  let effWidths = $derived(effectiveWidths(colWidths, visibleCols));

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

  // ── Filtres codec / résolution / préréglage ───────────────────────────────
  let filterCodec = $state<string>(tableView.filters.codec);
  let filterResolution = $state<string>(tableView.filters.resolution);
  let filterPreset = $state<string>(tableView.filters.preset);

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
  let globalLabel = $derived(globalPresetLabel(encoder.activePresetId, encoder.customPresets) ?? "Custom");
  function presetLabelOf(f: AppFile): string {
    return filePresetCell(encoder.filePresetState(f), globalLabel).text;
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

  // ── Réinitialiser l'affichage ─────────────────────────────────────────────
  // Tri, largeurs, colonnes masquées et filtres : tout revient à l'état d'usine.
  let isDefaultView = $derived(
    sort.key === null &&
      userHiddenCols.length === 0 &&
      isDefaultWidths(colWidths, visibleCols) &&
      filterText === "" &&
      filterStatus === "all" &&
      !facetFilterActive,
  );
  function resetView() {
    tableView.reset();
    columnsStore.set([]);
    filterText = "";
    filterStatus = "all";
    resetFacetFilters();
    encoder.log("Affichage de la table réinitialisé", "info");
  }

  /** Vide recherche + filtres de statut et de facettes (sans toucher aux colonnes ni au tri). */
  // Sortie animée des lignes avant un « Vider » (cf. playClearAnimation) : fondu + glissement décalés.
  function animateRowsOut(e: Event) {
    const rows = Array.from(tableBody?.querySelectorAll<HTMLElement>("tr") ?? []).slice(0, 24);
    if (rows.length === 0) return;
    const total = motionMs(modeMs());
    const step = Math.min(18, total / rows.length);
    const dx = motionReduced() ? "0px" : "-24px";
    const anims = rows.map((r, i) => r.animate(
      [{ opacity: 1, transform: "translateX(0)" }, { opacity: 0, transform: `translateX(${dx})` }],
      { duration: total, delay: i * step, easing: "ease-in", fill: "forwards" },
    ).finished.then(() => {}, () => {}));
    (e as CustomEvent<{ promises: Promise<void>[] }>).detail.promises.push(Promise.all(anims).then(() => {}));
  }
  const modeMs = () => 220;
  onMount(() => {
    window.addEventListener("app:animate-clear", animateRowsOut);
    return () => window.removeEventListener("app:animate-clear", animateRowsOut);
  });

  function clearFilters() {
    filterText = "";
    filterStatus = "all";
    resetFacetFilters();
  }

  let statusCounts = $derived(computeStatusCounts(encoder.files, pendingPaths));
  /** Retire de la liste les fichiers terminés (annulable avec Ctrl+Z). */
  function clearDone() {
    const paths = encoder.files.filter((f) => f.status === "done").map((f) => f.path);
    if (paths.length === 0) return;
    const n = paths.length;
    encoder.removeFiles(paths);
    if (filterStatus === "done") filterStatus = "all";
    encoder.log(`${n} fichier${n > 1 ? "s" : ""} terminé${n > 1 ? "s" : ""} retiré${n > 1 ? "s" : ""} de la liste`, "info");
  }

  let filteredFiles = $derived(
    filterAndSortFiles(encoder.files, {
      status: filterStatus, text: filterText, sort, pending: pendingPaths,
      codec: filterCodec, resolution: filterResolution, preset: filterPreset,
      presetLabel: presetLabelOf, knownPresetIds,
    }),
  );

  // ── Curseur clavier & ancre Shift+Clic ────────────────────────────────────
  // focusedPath : « curseur » clavier, indépendant de la sélection d'encodage
  // (encoder.selectedForEncoding).
  let focusedPath = $state<string | null>(null);
  let lastSelectedPath = $state<string | null>(null);
  let focusedIndex = $derived(
    focusedPath ? filteredFiles.findIndex((f) => f.path === focusedPath) : -1,
  );

  let tableBody = $state<HTMLTableSectionElement | null>(null);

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
  const canReorder = () => sort.key === null || !encoder.encoding;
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
    isBlocked: () => !!editingPath,
    onDrop: moveRow,
  });
  onDestroy(() => drag.dispose());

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
  }

  // ── Clic sur une ligne ────────────────────────────────────────────────────
  // La décision (plage Shift, Ctrl, bascule, détail) est prise par planRowClick.
  function handleRowClick(e: MouseEvent, file: AppFile) {
    if (drag.consumeSuppressedClick()) { e.stopPropagation(); return; }
    if ((e.target as HTMLElement).closest("button")) return;

    const plan = planRowClick({
      file,
      files: filteredFiles,
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey || e.metaKey,
      anchorPath: lastSelectedPath,
      encodeSelectionMode: encoder.encodeSelectionMode,
      extractSelectionMode: encoder.extractSelectionMode,
      selectedForEncoding: encoder.selectedForEncoding,
      selectedForState: encoder.selectedForState,
    });

    focusedPath = plan.focusPath;
    if (plan.enableEncodeMode) encoder.setEncodeSelectionMode(true);
    if (plan.setEncodeSelection) encoder.setEncodeSelection(plan.setEncodeSelection);
    if (plan.toggleEncode) encoder.toggleEncodeSelection(file.path);
    if (plan.toggleExtract) encoder.toggleExtractSelection(file.path);
    if (plan.setStateSelection) encoder.setStateSelection(plan.setStateSelection);
    if (plan.toggleState) encoder.toggleStateSelection(file.path);
    if (plan.newAnchor) lastSelectedPath = plan.newAnchor;
    if (plan.openDetail) encoder.setDetailFile(file.path);
  }

  function handleRowDblClick(e: MouseEvent, file: AppFile) {
    if ((e.target as HTMLElement).closest("button")) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    infoPath = file.path;
    infoPosition = { x: rect.right - 200, y: rect.bottom + 4 };
  }

  function openCtx(e: MouseEvent, file: AppFile) {
    e.preventDefault();
    ctxMenu = { x: e.clientX, y: e.clientY, file };
  }

  // ── Raccourcis clavier (select-all / deselect-all / flèches / suppr) ───────
  function handleSelectAll() {
    // Activer le mode sélection si nécessaire
    if (!encoder.encodeSelectionMode) encoder.setEncodeSelectionMode(true);
    encoder.setEncodeSelection(
      filteredFiles.filter((f) => f.status === "ready").map((f) => f.path)
    );
    // Focaliser le premier fichier
    if (filteredFiles.length > 0) focusedPath = filteredFiles[0].path;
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
    if (toDelete.length > 0) deleteFiles(toDelete);
    focusedPath = null;
  }

  // F2 (configurable) → renommage inline du fichier focalisé
  function handleRenameFocused() {
    if (!focusedPath) return;
    const f = filteredFiles.find((f) => f.path === focusedPath);
    if (f) startInlineRename(f);
  }

  function handleDeselectAll() {
    encoder.clearEncodeSelection();
    focusedPath = null;
  }

  function handleKeyboardNav(e: KeyboardEvent) {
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

    const files = filteredFiles;
    if (files.length === 0) return;

    // Début / Fin / Page préc. / Page suiv. : déplacent le curseur sans modifier la sélection ;
    // avec Maj, la sélection s'étend de l'ancre jusqu'à la ligne visée (comme Maj+Clic).
    if ((e.key === "Home" || e.key === "End" || e.key === "PageUp" || e.key === "PageDown") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const rowH = tableBody?.querySelector("tr[data-file-path]")?.getBoundingClientRect().height || 44;
      const viewH = tableBody?.closest("table")?.parentElement?.clientHeight ?? 400;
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
      focusedPath = targetPath;
      scrollToFocused(target);
      return;
    }

    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const nextIndex = nextFocusIndex(focusedIndex, files.length, e.key === "ArrowDown" ? 1 : -1);
      const nextFile = files[nextIndex];
      focusedPath = nextFile.path;

      // Shift+Flèche → étendre la sélection
      if (e.shiftKey && nextFile.status === "ready") {
        if (!encoder.encodeSelectionMode) encoder.setEncodeSelectionMode(true);
        encoder.toggleEncodeSelection(nextFile.path);
      }

      scrollToFocused(nextIndex);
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
    if (!focusedPath) return null;
    const file = filteredFiles[focusedIndex];
    if (!file) return null;
    const row = tableBody?.querySelectorAll("tr[data-file-path]")[focusedIndex] as HTMLElement | undefined;
    return { file, rect: row?.getBoundingClientRect() };
  }

  function popupPos(rect: DOMRect | undefined, dx: number, dy: number) {
    return {
      x: rect ? rect.right + dx : window.innerWidth / 2,
      y: rect ? rect.bottom + dy : window.innerHeight / 2,
    };
  }

  function openInfoFocused() {
    const t = focusedRow();
    if (!t) return;
    infoPath = t.file.path;
    infoPosition = popupPos(t.rect, -200, 4);
  }

  function openThumbnailFocused() {
    const t = focusedRow();
    if (!t) return;
    thumbPath = t.file.path;
    thumbOutputPath = t.file.status === "done" ? (t.file.result?.path ?? null) : null;
    thumbPosition = popupPos(t.rect, -200, 4);
  }

  function openFfmpegFocused() {
    const t = focusedRow();
    // Même garde que l'entrée du menu contextuel (indisponible tant que le fichier n'est pas analysé).
    if (!t || ["pending", "analysing", "error"].includes(t.file.status)) return;
    ffmpegPath = t.file.path;
    ffmpegPosition = popupPos(t.rect, -200, 4);
  }

  function openRenameFocused() {
    const t = focusedRow();
    if (!t) return;
    renamePath = t.file.path;
    renamePosition = {
      x: t.rect ? t.rect.left + 8 : window.innerWidth / 2,
      y: t.rect ? t.rect.bottom + 4 : window.innerHeight / 2,
    };
  }

  // Déplie / replie le panneau de pistes de la ligne focalisée (comme le chevron).
  function toggleExpandFocused() {
    const t = focusedRow();
    if (!t || t.file.streams.length === 0) return;
    toggleRowExpand(t.file);
  }

  // Raccourcis chapitres : déplie la ligne focalisée (si besoin) puis demande l'action à son panneau.
  // Sans panneau éditable (fichier terminé → résumé du résultat, ou sans piste), rien ne se passe.
  function chapterActionFocused(action: ChapterAction) {
    const t = focusedRow();
    if (!t || t.file.streams.length === 0 || resultSummaryKind(t.file)) return;
    if (!expandedPaths.has(t.file.path)) expandedPaths = toggleExpanded(expandedPaths, t.file.path);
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

  function scrollToFocused(index: number) {
    if (!tableBody) return;
    const row = tableBody.querySelectorAll("tr[data-file-path]")[index] as HTMLElement | undefined;
    row?.scrollIntoView({ block: "nearest", behavior: scrollBehavior() });
  }

  // ── Events custom dispatchés par ShortcutManager + navigation clavier ──────
  onMount(() => {
    const handlers: Record<string, EventListener> = {
      "shortcut:select-all": handleSelectAll,
      "shortcut:deselect-all": handleDeselectAll,
      "shortcut:delete-selected": handleDeleteSelected,
      "shortcut:rename-file": handleRenameFocused,
      "shortcut:file-info": openInfoFocused,
      "shortcut:file-thumbnail": openThumbnailFocused,
      "shortcut:file-ffmpeg": openFfmpegFocused,
      "shortcut:file-rename": openRenameFocused,
      "shortcut:file-menu": openMenuFocused,
      "shortcut:file-expand": toggleExpandFocused,
      "shortcut:file-chapter-add": () => chapterActionFocused("add"),
      "shortcut:file-chapter-import": () => chapterActionFocused("import"),
      "shortcut:file-chapter-export": () => chapterActionFocused("export"),
      "shortcut:file-state": onStateShortcut,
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
  // Listener Tauri unique : voir $lib/fileTable/fileDrop.ts. Ici on ne gère que
  // l'état visuel (overlay) piloté par les events DOM du conteneur.
  let isDragOver = $state(false);
  let dragEnterCount = 0; // compteur pour ignorer les events des enfants

  onMount(() =>
    startFileDropListener(
      () => {
        isDragOver = false;
        dragEnterCount = 0;
      },
      // Survol piloté par Tauri : les events DOM dragenter/dragleave ne partent pas quand la
      // webview intercepte le glisser natif (dragDropEnabled).
      (over) => {
        isDragOver = over && !encoder.encoding;
        if (!over) dragEnterCount = 0;
      },
    ),
  );

  // ── Modals (état dérivé de encoder.files pour rester à jour) ───────────────
  type Pos = { x: number; y: number };
  const byPath = (p: string | null) => (p ? (encoder.files.find((f) => f.path === p) ?? null) : null);

  let infoPath = $state<string | null>(null);
  let infoPosition = $state<Pos | null>(null);
  let infoFile = $derived(byPath(infoPath));

  let thumbPath = $state<string | null>(null);
  let thumbOutputPath = $state<string | null>(null);
  let thumbPosition = $state<Pos | null>(null);
  let thumbFile = $derived(byPath(thumbPath));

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

  // Lignes dépliées (panneau de pistes sous la ligne). Le nombre maximal de lignes ouvertes en
  // même temps se règle dans `lib/fileTable/expandedRows.ts` (MAX_EXPANDED_ROWS).
  let expandedPaths = $state<Set<string>>(new Set());
  function toggleRowExpand(file: AppFile) {
    expandedPaths = toggleExpanded(expandedPaths, file.path);
  }
  // Un fichier retiré de la liste ne doit pas laisser de ligne dépliée orpheline.
  $effect(() => {
    const alive = new Set(encoder.files.map((f) => f.path));
    if ([...expandedPaths].some((p) => !alive.has(p))) expandedPaths = pruneExpanded(expandedPaths, alive);
  });
  /** Modifiable seulement quand le fichier est prêt (comme l'ancienne modale). */
  const tracksEditable = (f: AppFile) => f.status === "ready";

  // Fenêtre « Ajouter un sous-titre » : ouverte juste après le choix du fichier .srt / .ass.
  let addSubPath = $state<string | null>(null);
  let addSubSource = $state<string | null>(null);
  let addSubFile = $derived(byPath(addSubPath));

  let errorPath = $state<string | null>(null);
  let errorPosition = $state<Pos | null>(null);
  let errorFile = $derived(byPath(errorPath));

  // Aperçu « appliquer aux fichiers de même structure » (ouvert depuis le menu clic droit)
  let similarPath = $state<string | null>(null);
  let similarPosition = $state<Pos | null>(null);
  let similarFile = $derived(byPath(similarPath));

  // Menu clic droit — l'état interne est délégué à FileContextMenu
  let ctxMenu = $state<{ x: number; y: number; file: AppFile } | null>(null);
</script>

{#if infoFile && infoPosition}
  <FileInfoModal
    file={infoFile}
    position={infoPosition}
    onclose={() => { infoPath = null; infoPosition = null; }}
  />
{/if}

{#if thumbFile && thumbPosition}
  <ThumbnailModal
    file={thumbFile}
    position={thumbPosition}
    outputPath={thumbOutputPath ?? undefined}
    onclose={() => { thumbPath = null; thumbOutputPath = null; thumbPosition = null; }}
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

{#if addSubFile && addSubSource}
  <ExternalSubModal
    file={addSubFile}
    subPath={addSubSource}
    onclose={() => { addSubPath = null; addSubSource = null; }}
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
  onrename={(file, x, y) => { renamePath = file.path; renamePosition = { x, y }; }}
  onffmpeg={(file, x, y) => { ffmpegPath = file.path; ffmpegPosition = { x, y }; }}
  onerror={(file, x, y) => { errorPath = file.path; errorPosition = { x, y }; }}
  onverify={(file) => verifyReportUi.open(file.path)}
  onsimilar={(file, x, y) => { similarPath = file.path; similarPosition = { x, y }; }}
  onaddsub={(file, subPath) => { addSubPath = file.path; addSubSource = subPath; }}
  onthumbnail={(file, x, y) => {
    thumbPath       = file.path;
    thumbOutputPath = file.status === "done" ? (file.result?.path ?? null) : null;
    thumbPosition   = { x, y };
  }}
  onmovefirst={(file) => moveFile(file, "first")}
  onmovelast={(file) => moveFile(file, "last")}
  canMoveFirst={(file) => canMoveFile(file, "first")}
  canMoveLast={(file) => canMoveFile(file, "last")}
/>

<!--
  Zone de dépôt : le conteneur porte les handlers drag & drop souris.
  `role="region"` est un rôle non-interactif → Svelte avertit sur les listeners
  souris et sur un éventuel tabindex. Or la zone de drop est par nature
  souris-only (le drag & drop clavier passe par le ShortcutManager global),
  donc on silence explicitement le warning sans ajouter un rôle interactif
  inapproprié (role="application" changerait le comportement lecteur d'écran).
-->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  role="region"
  aria-label="Liste des fichiers — zone de dépôt"
  class="flex flex-col rounded-md h-full overflow-hidden relative border {isDragOver ? 'border-accent' : 'border-border'}"
  style="transition: border-color calc(0.15s * var(--motion-scale, 1));"
  ondragenter={(e) => {
    e.preventDefault();
    dragEnterCount++;
    if (!encoder.encoding) { isDragOver = true; }
  }}
  ondragover={(e) => { e.preventDefault(); }}
  ondragleave={() => {
    dragEnterCount = Math.max(0, dragEnterCount - 1);
    if (dragEnterCount === 0) { isDragOver = false; }
  }}
  ondrop={(e) => {
    e.preventDefault();
  }}
>
  <!-- Overlay drop ─────────────────────────────────────────── -->
  {#if isDragOver}
    <div class="drop-overlay" aria-hidden="true">
      <div class="drop-overlay-inner">
        <Upload class="drop-icon" />
        <span class="drop-label">Déposer des fichiers ou dossiers vidéo</span>
        <span class="drop-hint">mp4 · mkv · avi · mov · flv</span>
      </div>
    </div>
  {/if}

  <!-- Barre de filtres -->
    <div class="table-bar">
      <!-- Vider le tableau -->
      <button
        onclick={async () => {
          const paths = encoder.files.map((f) => f.path);
          if (paths.length === 0) return;
          const n = paths.length;
          await playClearAnimation();
          encoder.removeFiles(paths);
          encoder.clearEncodeSelection();
          encoder.log(`Liste vidée — ${n} fichier${n > 1 ? "s" : ""} supprimé${n > 1 ? "s" : ""}`, "info");
        }}
        title="Vider la liste"
        aria-label="Vider la liste des fichiers"
        class="clear-all-btn"
      >
        <X class="w-3 h-3" />
      </button>


      <div class="bar-sep" aria-hidden="true"></div>

      <!-- Recherche -->
      <div class="search-field">
        <Search class="search-icon" />
        <Field class="w-full"
          bind:el={searchInput}
          data-search-field
          bind:value={filterText}
          onkeydown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            if (filterText) filterText = "";
            else searchInput?.blur();
          }}
          placeholder="Rechercher…"
          aria-label="Rechercher dans la liste"
        />
        {#if filterText}
          <button
            onclick={() => (filterText = "")}
            class="search-clear"
            aria-label="Effacer la recherche"
          >
            <X class="w-3 h-3" />
          </button>
        {/if}
      </div>

      <div class="bar-sep" aria-hidden="true"></div>

      <!-- Filtres par statut. « Tous » ne sert que s'il y a autre chose à filtrer : tant que tous les
           fichiers sont prêts, le nombre de fichiers est dans le titre « Fichiers N » et celui des fichiers
           à encoder dans le bouton « Encoder (N) » — une seule source chacun. -->
      {#if statusCounts.ready !== statusCounts.all || filterStatus !== "all"}
        <button
          onclick={() => (filterStatus = "all")}
          class="font-mono text-2xs px-1.5 py-0.5 rounded-sm flex items-center gap-1 transition-colors"
          style={filterStatus === "all"
            ? "background: var(--color-accent); color: var(--color-on-accent);"
            : "background: var(--color-panel); border: 1px solid var(--color-border); color: var(--color-subtext);"}
          aria-pressed={filterStatus === "all"}
          title="Afficher tous les fichiers"
        >
          Tous <span class="opacity-75">{statusCounts.all}</span>
        </button>
      {/if}

      {#each [{ key: "queued", label: "En file", count: statusCounts.queued }, { key: "encoding", label: "En cours", count: statusCounts.encoding }, { key: "done", label: "Terminé", count: statusCounts.done }, { key: "skipped", label: "Ignoré", count: statusCounts.skipped }, { key: "cancelled", label: "Annulé", count: statusCounts.cancelled }, { key: "error", label: "Erreur", count: statusCounts.error }] as btn}
        {#if btn.count > 0}
          <button
            onclick={() => (filterStatus = filterStatus === btn.key ? "all" : (btn.key as typeof filterStatus))}
            oncontextmenu={btn.key === "done" ? (e) => { e.preventDefault(); e.stopPropagation(); clearDone(); } : undefined}
            title={btn.key === "done" ? "Clic : filtrer · Clic droit : retirer les terminés de la liste" : undefined}
            class="font-mono text-2xs px-1.5 py-0.5 rounded-sm flex items-center gap-1 transition-colors"
            style={filterStatus === btn.key
              ? "background: var(--color-accent); color: var(--color-on-accent);"
              : "background: var(--color-panel); border: 1px solid var(--color-border); color: var(--color-subtext);"}
            aria-pressed={filterStatus === btn.key}
          >
            {btn.label}
            <span class="opacity-75">{btn.count}</span>
          </button>
        {/if}
      {/each}

      <!-- Filtres codec / résolution / préréglage : un seul menu, valeurs présentes dans la liste -->
      {#if facetGroups.length > 0}
        <Popover positioning={{ placement: "bottom-start" }}>
          <Popover.Trigger class="facet-btn {facetCount > 0 ? 'facet-btn--active' : ''}" title="Filtrer par codec, résolution ou préréglage">
            <ListFilter class="w-3 h-3" />
            <span>Filtres</span>
            {#if facetCount > 0}<span class="facet-badge">{facetCount}</span>{/if}
          </Popover.Trigger>
          <Portal>
            <Popover.Positioner>
              <Popover.Content class="facet-popover">
                {#each facetGroups as g (g.key)}
                  <div class="facet-group" role="radiogroup" aria-label={g.title}>
                    <p class="facet-title">{g.title}</p>
                    <div class="facet-options">
                      {#each g.options as o (o.value)}
                        <button
                          type="button"
                          role="radio"
                          aria-checked={g.value === o.value}
                          class="facet-opt {g.value === o.value ? 'facet-opt--on' : ''}"
                          onclick={() => setFacet(g.key, o.value)}
                          title={o.label}
                        >
                          {#if g.value === o.value}<Check class="w-3 h-3" />{/if}
                          <span class="facet-opt-label">{o.label}</span>
                        </button>
                      {/each}
                    </div>
                  </div>
                {/each}
                {#if facetFilterActive}
                  <div class="facet-foot">
                    <button type="button" class="facet-clear" onclick={resetFacetFilters}>Effacer les filtres</button>
                  </div>
                {/if}
              </Popover.Content>
            </Popover.Positioner>
          </Portal>
        </Popover>

        <!-- Filtres actifs : pastilles retirables -->
        {#if filterCodec !== FACET_ALL}
          <button type="button" class="facet-chip" onclick={() => (filterCodec = FACET_ALL)} aria-label="Retirer le filtre codec {codecLabel(filterCodec)}" title="Retirer le filtre">
            {codecLabel(filterCodec)} <X class="w-2.5 h-2.5" />
          </button>
        {/if}
        {#if filterResolution !== FACET_ALL}
          <button type="button" class="facet-chip" onclick={() => (filterResolution = FACET_ALL)} aria-label="Retirer le filtre résolution {resolutionLabel(filterResolution)}" title="Retirer le filtre">
            {resolutionLabel(filterResolution)} <X class="w-2.5 h-2.5" />
          </button>
        {/if}
        {#if filterPreset !== FACET_ALL}
          <button type="button" class="facet-chip" onclick={() => (filterPreset = FACET_ALL)} aria-label="Retirer le filtre préréglage {presetFilterLabel(filterPreset)}" title="Retirer le filtre">
            {presetFilterLabel(filterPreset)} <X class="w-2.5 h-2.5" />
          </button>
        {/if}
      {/if}

      {#if filterText || filterStatus !== "all" || facetFilterActive}
        <span class="font-mono text-2xs text-subtext">
          {filteredFiles.length}/{encoder.files.length}
        </span>
      {/if}

      <!-- Spacer -->
      <div class="flex-1"></div>

      <!-- ── Groupe sélection unifié (encodage + extraction) ────────────── -->
      {#if encoder.files.some((f) => f.status === "ready" || isStateSelectable(f))}
        {@const selMode =
          encoder.encodeSelectionMode || encoder.extractSelectionMode}
        {@const selEncCount = encoder.selectedForEncoding.size + encoder.selectedForState.size}
        {@const selExtCount = encoder.selectedForExtraction.size}
        {@const hasExtract =
          encoder.showExtractButton &&
          encoder.files.some((f) => f.sub_langs.length > 0)}

        <div class="sel-group" class:sel-group--on={selMode}>
          <button
            type="button"
            class="sel-main"
            aria-pressed={selMode}
            title="Mode sélection : cliquer sur les lignes pour les sélectionner (Échap pour quitter)"
            onclick={() => {
              const next = !selMode;
              encoder.setEncodeSelectionMode(next);
              if (hasExtract) encoder.setExtractSelectionMode(next);
            }}
          >
            <ListChecks class="w-3 h-3" />
            <span>Sélection</span>
            {#if selMode && selEncCount > 0}
              <span class="sel-count">{selEncCount}</span>
            {/if}
          </button>
          {#if selMode}
            <button
              type="button"
              class="sel-tool"
              onclick={() => {
                encoder.setEncodeSelection(
                  encoder.files
                    .filter((f) => f.status === "ready")
                    .map((f) => f.path),
                );
                if (hasExtract)
                  encoder.setExtractSelection(
                    encoder.files
                      .filter(
                        (f) => f.status === "ready" && f.sub_langs.length > 0,
                      )
                      .map((f) => f.path),
                  );
              }}
              title={withShortcut("Tout sélectionner", "select-all")}
            >Tout</button>
            <button
              type="button"
              class="sel-tool"
              onclick={() => {
                encoder.clearEncodeSelection();
                if (hasExtract) encoder.clearExtractSelection();
              }}
              disabled={selEncCount === 0 && selExtCount === 0}
              title={withShortcut("Tout désélectionner", "deselect-all")}
            >Aucun</button>
          {/if}
        </div>
      {/if}
    </div>

  <!-- Table -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="flex-1 overflow-auto flex flex-col" onclick={() => {
      encoder.setDetailFile(null);
      focusedPath = null;
    }}>
    {#if encoder.files.length === 0}
      <EmptyState variant="empty" />
    {:else if filteredFiles.length === 0}
      <EmptyState variant="no-results" onClearFilters={clearFilters} />
    {:else}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <table class="w-full text-body file-table" onclick={(e) => e.stopPropagation()}>
        <colgroup>
          {#each visibleCols as k (k)}<col style="width: {effWidths[k]}%;" />{/each}
        </colgroup>
        <FileTableHeader
          sortKey={sort.key}
          sortDir={sort.dir}
          ontoggleSort={toggleSort}
          {hiddenCols}
          {autoHidden}
          ontogglecol={toggleCol}
          bind:colWidths={tableView.colWidths}
          visible={visibleCols}
          onreset={resetView}
          canReset={!isDefaultView}
        />
        <tbody bind:this={tableBody} use:listAnimate={{ table: true, add: false }}>
          {#each filteredFiles as file (file.path)}
            <FileRow
              {file}
              isCurrentEncoding={file.path === currentEncodingPath}
              isPending={pendingPaths.has(file.path)}
              isFocused={focusedPath === file.path}
              isDragOver={drag.dragOverPath === file.path && drag.draggedPath !== file.path}
              isBeingDragged={drag.active && drag.draggedPath === file.path}
              reorderable={canReorder()}
              editing={editingPath === file.path}
              expanded={expandedPaths.has(file.path)}
              ontoggleexpand={toggleRowExpand}
              {showSize}
              {showAudio}
              {showSubs}
              {showTime}
              {showPreset}
              onrowclick={handleRowClick}
              onrowdblclick={handleRowDblClick}
              onrowcontextmenu={openCtx}
              onarmdrag={drag.arm}
              onstartrename={startInlineRename}
              oncommitrename={commitInlineRename}
              oncancelrename={cancelInlineRename}
            />
            {#if expandedPaths.has(file.path)}
              <tr class="track-detail-row">
                <td colspan={visibleCols.length}>
                  <!-- Ouverture / fermeture : la hauteur se déploie (la zone de détail porte son propre
                       padding pour s'animer avec), le contenu fond à l'ouverture seulement (un fondu de sortie plus court que `slide` ferait réapparaître le contenu). -->
                  <div class="detail-wrap" transition:slide={{ duration: motionMs(motionReduced() ? 0 : 240), easing: cubicOut }}>
                    <div in:fade={{ duration: motionMs(180), delay: motionMs(50) }}>
                      {#if resultSummaryKind(file)}
                        <!-- Fichier terminé : résumé du résultat au lieu du panneau en lecture seule -->
                        <ResultSummary {file} onopenerror={(x, y) => { errorPath = file.path; errorPosition = { x, y }; }} />
                      {:else}
                        <TrackPanel {file} readonly={!tracksEditable(file)} />
                      {/if}
                    </div>
                  </div>
                </td>
              </tr>
            {/if}
          {/each}
        </tbody>
      </table>
    {/if}
  </div>
</div>

<style>
  /* ── Barre au-dessus du tableau ── */
  .table-bar {
    display: flex; align-items: center; flex-wrap: wrap; flex-shrink: 0; gap: 8px;
    padding: 8px 12px;
    background: var(--color-surface);
    border-bottom: 1px solid var(--color-border);
  }
  /* Ligne de détail (panneau de pistes) : sans bordure propre, collée à sa ligne de fichier. */
  /* Zone de détail : fond en retrait (plus sombre en thème sombre, plus clair en thème clair) dans lequel
     le panneau ressort comme une carte ; trait de fermeture plus marqué que les séparateurs de lignes. */
  .track-detail-row > td {
    padding: 0;
    background: color-mix(in srgb, var(--color-field) 55%, var(--color-surface));
    border-bottom: 1px solid var(--color-border2);
  }
  /* overflow: hidden seulement pendant la transition (posé par `slide`), pour ne pas rogner les menus du panneau. */
  .detail-wrap { padding: 5px 10px 9px 12px; }
  .file-table .track-detail-row:hover > td {
    background: color-mix(in srgb, var(--color-field) 55%, var(--color-surface));
  }
  .bar-sep { width: 1px; height: 18px; flex-shrink: 0; background: var(--color-border); }

  /* « Vider la liste » : bouton icône carré. */
  .clear-all-btn {
    display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
    width: 28px; height: 28px; padding: 0; cursor: pointer;
    color: var(--color-subtext); background: var(--color-field, var(--color-panel));
    border: 1px solid var(--color-border); border-radius: var(--radius-sm);
    transition: background calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1)), border-color calc(0.1s * var(--motion-scale, 1));
  }
  .clear-all-btn:hover { background: color-mix(in srgb, var(--color-danger) 12%, var(--color-panel)); border-color: var(--color-danger); color: var(--color-danger); }

  /* Recherche. */
  .search-field { position: relative; display: flex; align-items: center; flex: 0 1 220px; min-width: 130px; }
  .search-field :global(.ctl-input) { width: 100%; padding: 0 28px; }
  .search-field :global(.search-icon) {
    position: absolute; left: 9px; width: 13px; height: 13px; pointer-events: none; color: var(--color-subtext2);
    transition: color calc(0.12s * var(--motion-scale, 1));
  }
  .search-field:focus-within :global(.search-icon) { color: var(--color-accent); }
  .search-clear {
    position: absolute; right: 5px; display: inline-flex; align-items: center; justify-content: center;
    width: 18px; height: 18px; border: none; border-radius: 50%; cursor: pointer;
    background: transparent; color: var(--color-subtext);
    transition: background calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
  }
  .search-clear:hover { background: var(--color-border); color: var(--color-text); }

  :global(.facet-btn) {
    display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px;
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs);
    border-radius: var(--radius-sm); border: 1px solid var(--color-border);
    background: var(--color-panel); color: var(--color-subtext); cursor: pointer;
    transition: border-color 0.12s, color 0.12s, background 0.12s;
  }
  :global(.facet-btn:hover), :global(.facet-btn[data-state="open"]) { border-color: var(--color-accent); color: var(--color-text); }
  :global(.facet-btn--active) {
    border-color: color-mix(in srgb, var(--color-accent) 55%, var(--color-border));
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 8%, var(--color-panel));
  }
  :global(.facet-btn:focus-visible) { outline: 2px solid var(--color-accent); outline-offset: 1px; }
  .facet-badge {
    min-width: 14px; height: 14px; padding: 0 4px; display: inline-flex; align-items: center; justify-content: center;
    border-radius: 999px; background: var(--color-accent); color: var(--color-on-accent); font-size: var(--fs-2xs); font-weight: 600;
  }
  .facet-chip {
    display: inline-flex; align-items: center; gap: 4px; max-width: 160px; padding: 2px 6px;
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    border-radius: var(--r-ctl); cursor: pointer;
    border: 1px solid color-mix(in srgb, var(--color-accent) 45%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 10%, var(--color-panel)); color: var(--color-accent);
  }
  .facet-chip:hover { background: color-mix(in srgb, var(--color-accent) 18%, var(--color-panel)); }
  .facet-chip:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
  :global(.facet-popover) {
    display: flex; flex-direction: column; gap: 12px; min-width: 240px; max-width: 340px; max-height: 70vh; overflow-y: auto;
    padding: 12px; border-radius: var(--radius-md, var(--radius-sm)); border: 1px solid var(--color-border);
    background: var(--color-panel); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3); z-index: 60;
  }
  .facet-title {
    margin: 0 0 6px; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); font-weight: 500;
    text-transform: uppercase; letter-spacing: 0.04em; color: var(--color-subtext2);
  }
  .facet-options { display: flex; flex-wrap: wrap; gap: 5px; }
  .facet-opt {
    display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 3px 9px;
    font-size: var(--fs-xs); color: var(--color-subtext); cursor: pointer;
    border-radius: var(--r-ctl); border: 1px solid var(--color-border); background: var(--color-surface);
    transition: border-color 0.12s, color 0.12s, background 0.12s;
  }
  .facet-opt:hover { border-color: var(--color-subtext2); color: var(--color-text); }
  .facet-opt:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
  .facet-opt--on {
    border-color: color-mix(in srgb, var(--color-accent) 55%, var(--color-border)); color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 10%, var(--color-surface));
  }
  .facet-opt-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .facet-foot { display: flex; justify-content: flex-end; padding-top: 8px; border-top: 1px solid var(--color-border); }
  .facet-clear { background: transparent; border: none; padding: 0; cursor: pointer; font-size: var(--fs-xs); color: var(--color-subtext); }
  .facet-clear:hover { color: var(--color-danger); text-decoration: underline; }
  .file-table {
    table-layout: fixed;
    width: 100%;
  }

  /* Curseur « grabbing » pendant le réordonnancement d'une ligne (classe posée par RowDragController) */
  :global(body.row-dragging), :global(body.row-dragging) * {
    cursor: grabbing !important;
    user-select: none !important;
  }

  /* Groupes de sélection dans la barre de filtres */
  /* Sélection : mêmes boutons que « Filtres » (.facet-btn). Tout / Aucun n'apparaissent qu'en mode sélection. */
  .sel-group { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .sel-main, .sel-tool {
    display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px;
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); white-space: nowrap;
    border-radius: var(--radius-sm); border: 1px solid var(--color-border);
    background: var(--color-panel); color: var(--color-subtext); cursor: pointer;
    transition: border-color 0.12s, color 0.12s, background 0.12s;
  }
  .sel-main:hover, .sel-tool:hover:not(:disabled) { border-color: var(--color-accent); color: var(--color-text); }
  .sel-main:focus-visible, .sel-tool:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
  .sel-group--on .sel-main {
    border-color: color-mix(in srgb, var(--color-accent) 55%, var(--color-border));
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 8%, var(--color-panel));
  }
  .sel-tool:disabled { opacity: 0.4; cursor: not-allowed; }
  .sel-count {
    min-width: 14px; height: 14px; padding: 0 4px; display: inline-flex; align-items: center; justify-content: center;
    border-radius: 999px; background: var(--color-accent); color: var(--color-on-accent); font-size: var(--fs-2xs); font-weight: 600;
  }
  /* ── Drop overlay ─────────────────────────────────────────────────────── */
  .drop-overlay {
    position: absolute;
    inset: 0;
    z-index: 50;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-md);
    background: color-mix(in srgb, var(--color-accent) 8%, var(--color-surface));
    backdrop-filter: blur(2px);
    pointer-events: none;
    outline: 2px dashed color-mix(in srgb, var(--color-accent) 55%, transparent);
    outline-offset: -8px;
    animation: drop-in calc(0.16s * var(--motion-scale, 1)) ease-out backwards;
  }
  @keyframes drop-in { from { opacity: 0; } to { opacity: 1; } }
  .drop-overlay-inner {
    animation: drop-inner-in calc(0.3s * var(--motion-scale, 1)) cubic-bezier(0.34, 1.56, 0.64, 1) backwards;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }
  @keyframes drop-inner-in { from { opacity: 0; transform: translateY(8px) scale(0.96); } to { opacity: 1; transform: translateY(0) scale(1); } }
  @keyframes drop-bounce {
    from { transform: translateY(0px); }
    to   { transform: translateY(-6px); }
  }
  .drop-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-md);
    font-weight: 700;
    letter-spacing: 0.04em;
    color: var(--color-accent);
  }
  .drop-hint {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    opacity: 0.7;
    letter-spacing: 0.06em;
  }
</style>