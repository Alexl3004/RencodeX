<script lang="ts">
  import { withShortcut } from "$lib/stores/shortcuts.store.svelte";
  import { encoder} from "$lib/stores/encoder.svelte";
  import { toasts } from "$lib/stores/toasts.svelte";
  import { type AppFile } from "$lib/stores/types";
  import { formatDuration } from "$lib/stores/naming";
  import { formatSize } from "$lib/utils";
  import FileRenameModal from "$components/modals/FileRenameModal.svelte";
  import FileInfoModal from "$components/modals/FileInfoModal.svelte";
  import FileLangModal from "$components/modals/FileLangModal.svelte";
  import ThumbnailModal from "$components/modals/ThumbnailModal.svelte";
  import FileFfmpegModal from "$components/modals/FileFfmpegModal.svelte";
  import FileContextMenu from "$components/menus/FileContextMenu.svelte";
  import { listen, type UnlistenFn } from "@tauri-apps/api/event";
  import { invoke } from "@tauri-apps/api/core";
  import { onMount, onDestroy } from "svelte";
  import {
    X,
    Search,
    SearchX,
    CircleCheck,
    AlertTriangle,
    Trash2,
    Upload,
    Columns3,
    Check,
  } from "@lucide/svelte";
  import { sortedLangs } from "$lib/stores/naming";
  import { computeCopyHint } from "$lib/stores/copyHint";
  import { dotPulse, lineSpinner } from "ldrs";
  dotPulse.register();
  lineSpinner.register();

  let filterText = $state("");
  let searchInput = $state<HTMLInputElement | null>(null);
  let filterStatus = $state<
    "all" | "ready" | "queued" | "encoding" | "done" | "skipped" | "cancelled" | "error"
  >("all");

  // ── Sélection clavier ─────────────────────────────────────────────────────
  // focusedPath : l'entrée courante du "curseur" clavier (indépendant de la
  // sélection d'encodage déjà gérée par encoder.selectedForEncoding).
  let focusedPath = $state<string | null>(null);

  // ── Shift+Clic : mémoriser le dernier élément ancré ───────────────────────
  let lastSelectedPath = $state<string | null>(null);

  // ── Renommage inline (F2 / double-clic sur le nom) ────────────────────────
  let editingPath  = $state<string | null>(null);
  let editingValue = $state("");
  let inlineInput  = $state<HTMLInputElement | null>(null);

  function startInlineRename(file: AppFile) {
    editingPath  = file.path;
    editingValue = file.output_name;
    // Focus au prochain tick, une fois l'input monté par le {#if}
    requestAnimationFrame(() => inlineInput?.select());
  }

  function commitInlineRename() {
    if (editingPath && editingValue.trim()) {
      encoder.renameFile(editingPath, editingValue.trim());
    }
    editingPath = null;
  }

  function cancelInlineRename() {
    editingPath = null;
  }

  // ── Réordonnancement par glisser-déposer des lignes ───────────────────────
  // Sans icône : on saisit la ligne entière. Pour éviter tout déplacement
  // accidentel (simple clic, double-clic de renommage, sélection), le drag ne
  // démarre qu'après un déplacement de DRAG_THRESHOLD px avec le bouton enfoncé.
  // Actif uniquement sans tri de colonne (sortKey === null), hors mode
  // sélection multiple, et seulement sur les fichiers ready/queued.
  //
  // ⚠️ Implémenté en pointer events et NON en drag&drop HTML5 natif : dans une
  // webview Tauri, "dragDropEnabled" intercepte le drag natif pour le dépôt de
  // fichiers, ce qui empêche le drag&drop DOM classique de fonctionner. Le dépôt
  // de fichiers OS (zone de dépôt du tableau) reste intact.
  const DRAG_THRESHOLD = 6;
  let draggedPath  = $state<string | null>(null);
  let dragOverPath = $state<string | null>(null);
  let pointerDragActive = $state(false);

  $effect(() => {
    document.body.classList.toggle("row-dragging", pointerDragActive);
    return () => document.body.classList.remove("row-dragging");
  });

  let pendingDragPath: string | null = null;
  let pendingStartX = 0;
  let pendingStartY = 0;
  // Après un vrai drag, le navigateur émet un « click » au relâchement : on l'ignore.
  let suppressNextClick = false;

  function armRowDrag(e: PointerEvent, path: string) {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    // Ne pas armer depuis un contrôle interactif ni pendant un renommage.
    if (t.closest("button, input, textarea, a, select")) return;
    if (editingPath) return;
    pendingDragPath = path;
    pendingStartX = e.clientX;
    pendingStartY = e.clientY;
    window.addEventListener("pointermove", onRowPointerMove);
    window.addEventListener("pointerup", endRowPointerDrag);
    window.addEventListener("pointercancel", endRowPointerDrag);
  }

  function onRowPointerMove(e: PointerEvent) {
    if (!pointerDragActive) {
      if (!pendingDragPath) return;
      if (Math.hypot(e.clientX - pendingStartX, e.clientY - pendingStartY) < DRAG_THRESHOLD) return;
      // Seuil franchi → le drag démarre vraiment.
      draggedPath = pendingDragPath;
      dragOverPath = pendingDragPath;
      pointerDragActive = true;
      window.getSelection()?.removeAllRanges();
    }
    e.preventDefault();
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const row = el?.closest<HTMLElement>("tr[data-file-path]");
    const path = row?.dataset.filePath;
    if (path && path !== dragOverPath) dragOverPath = path;
  }

  function endRowPointerDrag() {
    window.removeEventListener("pointermove", onRowPointerMove);
    window.removeEventListener("pointerup", endRowPointerDrag);
    window.removeEventListener("pointercancel", endRowPointerDrag);
    if (pointerDragActive) {
      suppressNextClick = true;
      setTimeout(() => (suppressNextClick = false), 0);
      if (draggedPath && dragOverPath && draggedPath !== dragOverPath) {
        // Pendant l'encodage, l'ordre réel est décidé côté Rust : on répercute
        // aussi le déplacement dans la file d'attente backend.
        if (encoder.encoding) {
          encoder.reorderQueue(draggedPath, dragOverPath);
        } else {
          encoder.reorderFiles(draggedPath, dragOverPath);
        }
      }
    }
    pendingDragPath = null;
    draggedPath = null;
    dragOverPath = null;
    pointerDragActive = false;
  }

  // ── Colonne redimensionnable ──────────────────────────────────────────────
  let colNameWidth = $state(42); // % initial
  let isResizing   = $state(false);
  let resizeStartX = 0;
  let resizeStartW = 0;
  let tableBody = $state<HTMLTableSectionElement | null>(null);

  // ── Suppression batch avec toast + annulation ─────────────────────────────
  function deleteFiles(paths: string[]) {
    encoder.removeFiles(paths);
    encoder.clearEncodeSelection();
    const n = paths.length;
    toasts.info(
      `${n} fichier${n > 1 ? "s" : ""} supprimé${n > 1 ? "s" : ""}`,
      {
        duration: 5000,
        action: {
          label: "Annuler",
          onClick: () => encoder.undoLastDelete(),
        },
      }
    );
  }

  // ── Gestion des raccourcis clavier (select-all / deselect-all / arrows / delete) ──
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
    // Ignorer si focus dans un champ de saisie
    const target = e.target as HTMLElement;
    if (
      target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.isContentEditable
    ) return;

    const files = filteredFiles;
    if (files.length === 0) return;

    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const dir = e.key === "ArrowDown" ? 1 : -1;

      let nextIndex: number;
      if (focusedIndex < 0) {
        nextIndex = dir === 1 ? 0 : files.length - 1;
      } else {
        nextIndex = Math.max(0, Math.min(files.length - 1, focusedIndex + dir));
      }

      const nextFile = files[nextIndex];
      focusedPath = nextFile.path;

      // Shift+Arrow → étendre la sélection
      if (e.shiftKey && nextFile.status === "ready") {
        if (!encoder.encodeSelectionMode) encoder.setEncodeSelectionMode(true);
        encoder.toggleEncodeSelection(nextFile.path);
      }

      // Scroll vers la ligne focalisée
      scrollToFocused(nextIndex);
    }

    // Espace → sélectionner/désélectionner le fichier focalisé
    if (e.key === " " && focusedPath) {
      // On ne gère l'espace ici QUE si l'encodage n'est pas en cours
      // (ShortcutManager gère pause/resume sinon)
      if (!encoder.encoding) {
        e.preventDefault();
        const file = files[focusedIndex];
        if (file && file.status === "ready") {
          if (!encoder.encodeSelectionMode) encoder.setEncodeSelectionMode(true);
          encoder.toggleEncodeSelection(file.path);
        }
      }
    }

    // Suppr / Retour / F2 : gérés via ShortcutManager (raccourcis configurables),
    // voir handleDeleteSelected / handleRenameFocused ci-dessous.


    // Infos / Aperçu / Commande FFmpeg / Renommer / Menu contextuel : plus de touches
    // codées en dur ici — ce sont des raccourcis configurables (voir openInfoFocused…).
  }

  // ── Actions sur le fichier focalisé (raccourcis configurables) ───────────────
  // Déclenchées par ShortcutManager via les events « shortcut:file-* ». Touches par
  // défaut : I, A, F, R, M — modifiables dans Paramètres › Raccourcis.
  function focusedRow() {
    if (!focusedPath) return null;
    const file = filteredFiles[focusedIndex];
    if (!file) return null;
    const row = tableBody?.querySelectorAll("tr")[focusedIndex] as HTMLElement | undefined;
    return { file, rect: row?.getBoundingClientRect() };
  }

  function openInfoFocused() {
    const t = focusedRow();
    if (!t) return;
    infoPath = t.file.path;
    infoPosition = {
      x: t.rect ? t.rect.right - 200 : window.innerWidth / 2,
      y: t.rect ? t.rect.bottom + 4 : window.innerHeight / 2,
    };
  }

  function openThumbnailFocused() {
    const t = focusedRow();
    if (!t) return;
    thumbPath = t.file.path;
    thumbOutputPath = t.file.status === "done" ? (t.file.result?.path ?? null) : null;
    thumbPosition = {
      x: t.rect ? t.rect.right - 200 : window.innerWidth / 2,
      y: t.rect ? t.rect.bottom + 4 : window.innerHeight / 2,
    };
  }

  function openFfmpegFocused() {
    const t = focusedRow();
    // Même garde que l'entrée du menu contextuel (commande indisponible tant que le fichier n'est pas analysé).
    if (!t || ["pending", "analysing", "error"].includes(t.file.status)) return;
    ffmpegPath = t.file.path;
    ffmpegPosition = {
      x: t.rect ? t.rect.right - 200 : window.innerWidth / 2,
      y: t.rect ? t.rect.bottom + 4 : window.innerHeight / 2,
    };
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

  function openMenuFocused() {
    const t = focusedRow();
    if (!t) return;
    ctxMenu = {
      x: t.rect ? t.rect.left + 32 : window.innerWidth / 2,
      y: t.rect ? t.rect.bottom + 2 : window.innerHeight / 2,
      file: t.file,
    };
  }

  function scrollToFocused(index: number) {
    if (!tableBody) return;
    const rows = tableBody.querySelectorAll("tr");
    const row = rows[index] as HTMLElement | undefined;
    row?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  // ── Écoute des events custom dispatched par ShortcutManager ──────────────
  let unlistenSelectAll: (() => void) | null = null;
  let unlistenDeselectAll: (() => void) | null = null;

  onMount(() => {
    const onSelectAll = () => handleSelectAll();
    const onDeselectAll = () => handleDeselectAll();
    const onKeyNav = (e: KeyboardEvent) => handleKeyboardNav(e);
    const onDelete = () => handleDeleteSelected();
    const onRename = () => handleRenameFocused();

    window.addEventListener("shortcut:select-all", onSelectAll as EventListener);
    window.addEventListener("shortcut:deselect-all", onDeselectAll as EventListener);
    window.addEventListener("shortcut:delete-selected", onDelete);
    window.addEventListener("shortcut:rename-file", onRename);
    const fileActions: Record<string, () => void> = {
      "shortcut:file-info": openInfoFocused,
      "shortcut:file-thumbnail": openThumbnailFocused,
      "shortcut:file-ffmpeg": openFfmpegFocused,
      "shortcut:file-rename": openRenameFocused,
      "shortcut:file-menu": openMenuFocused,
    };
    for (const [name, handler] of Object.entries(fileActions)) window.addEventListener(name, handler);
    window.addEventListener("keydown", onKeyNav);

    unlistenSelectAll = () => window.removeEventListener("shortcut:select-all", onSelectAll as EventListener);
    unlistenDeselectAll = () => window.removeEventListener("shortcut:deselect-all", onDeselectAll as EventListener);

    return () => {
      unlistenSelectAll?.();
      unlistenDeselectAll?.();
      window.removeEventListener("shortcut:delete-selected", onDelete);
      window.removeEventListener("shortcut:rename-file", onRename);
      for (const [name, handler] of Object.entries(fileActions)) window.removeEventListener(name, handler);
      window.removeEventListener("keydown", onKeyNav);
    };
  });

  // ── Drag & drop natif Tauri ────────────────────────────────────────────────
  // Point d'entrée UNIQUE pour le drag & drop fichiers — +page.svelte n'écoute pas
  // ces events pour éviter un double appel à addFiles().
  // On écoute deux noms d'event pour couvrir Tauri v1 (tauri://file-drop) et
  // v2 (tauri://drag-drop) sans avoir à détecter la version au runtime.
  let isDragOver = $state(false);
  let dragEnterCount = 0; // compteur pour ignorer les events des enfants
  let tableContainer = $state<HTMLDivElement | null>(null);

  $effect(() => {
    const unlisteners: UnlistenFn[] = [];

    async function setup() {

      const eventNames = [
        "tauri://drag-drop",   // Tauri v2 (nom canonique)
        "tauri://file-drop",   // Tauri v1 / compat
        // "tauri://drop" supprimé — alias non documenté, évite un 3e appel addFiles()
      ];

      for (const name of eventNames) {
        try {
          const u = await listen<{ paths: string[]; position: { x: number; y: number } }>(
            name,
            (event) => {

              const paths: string[] =
                Array.isArray(event.payload)
                  ? (event.payload as unknown as string[])  // v1 payload = string[]
                  : event.payload?.paths ?? [];

              // isDragOver est déjà false ici (ondragleave DOM fire avant Tauri)
              // → on check uniquement encoding et paths
              if (!encoder.encoding && paths.length > 0) {
                // Les dossiers déposés sont scannés récursivement côté Rust ;
                // en cas d'échec de la commande, on retombe sur les chemins bruts.
                invoke<string[]>("expand_dropped_paths", {
                  paths,
                  extensions: ["mp4", "mkv", "avi", "mov", "flv"],
                })
                  .then((expanded) => {
                    if (expanded.length === 0) {
                      encoder.log("Aucun fichier vidéo dans les éléments déposés", "warn");
                      return;
                    }
                    return encoder.addFiles(expanded);
                  })
                  .catch(() => encoder.addFiles(paths));
              }

              isDragOver = false;
              dragEnterCount = 0;
            }
          );
          unlisteners.push(u);
        } catch (err) {
          // Event non supporté sur cette version Tauri — ignoré silencieusement
        }
      }

    }

    setup().catch(() => {});

    return () => {
      unlisteners.forEach((u) => u());
    };
  });
  // Sélection modale renommage — dérivée de encoder.files pour rester à jour
  // Modal info
  let infoPath = $state<string | null>(null);
  let infoPosition = $state<{ x: number; y: number } | null>(null);
  let infoFile = $derived(
    infoPath ? (encoder.files.find((f) => f.path === infoPath) ?? null) : null,
  );

  let thumbPath       = $state<string | null>(null);
  let thumbOutputPath = $state<string | null>(null);
  let thumbPosition   = $state<{ x: number; y: number } | null>(null);
  let thumbFile       = $derived(
    thumbPath ? (encoder.files.find((f) => f.path === thumbPath) ?? null) : null,
  );

  // Modal renommage
  let renamePath = $state<string | null>(null);
  let renameFile = $derived(
    renamePath ? (encoder.files.find((f) => f.path === renamePath) ?? null) : null,
  );
  let renamePosition = $state<{ x: number; y: number } | null>(null);

  // Modal pistes par fichier
  let langModalFile = $state<AppFile | null>(null);

  // Modal aperçu de la commande FFmpeg
  let ffmpegPath = $state<string | null>(null);
  let ffmpegFile = $derived(
    ffmpegPath ? (encoder.files.find((f) => f.path === ffmpegPath) ?? null) : null,
  );
  let ffmpegPosition = $state<{ x: number; y: number } | null>(null);

  // Context menu clic droit — l'état interne est délégué à FileContextMenu
  let ctxMenu = $state<{ x: number; y: number; file: AppFile } | null>(null);

  // Langues affichées dans les colonnes Audio / Sous-titres (utilisé par le tableau uniquement)
  function effectiveLangs(file: AppFile, codecType: "audio" | "subtitle"): string[] {
    const overrides =
      codecType === "audio"
        ? (encoder.audioOverrides[file.path] ?? {})
        : (encoder.subOverrides[file.path] ?? {});
    const set = new Set<string>();
    for (const s of file.streams) {
      if (s.codec_type !== codecType) continue;
      set.add(overrides[s.index] || s.language);
    }
    if (codecType === "subtitle" && file.external_subs) {
      for (const ext of file.external_subs) {
        if (ext.language) set.add(ext.language);
      }
    }
    return sortedLangs([...set]);
  }

  function openCtx(e: MouseEvent, file: AppFile) {
    e.preventDefault();
    ctxMenu = { x: e.clientX, y: e.clientY, file };
  }

  type SortKey = "name" | "size" | "duration" | "status";
  type SortDir = "asc" | "desc";
  let sortKey = $state<SortKey | null>(null);
  let sortDir = $state<SortDir>("asc");

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      if (sortDir === "asc") sortDir = "desc";
      else { sortKey = null; sortDir = "asc"; }
    } else {
      sortKey = key;
      sortDir = "asc";
    }
  }

  const STATUS_ORDER: Record<string, number> = {
    encoding: 0, analysing: 1, queued: 2, ready: 3, done: 4, skipped: 5, cancelled: 6, error: 7,
  };

  function openInfoModal(f: AppFile) { 
    // On utilise désormais la position du menu contextuel, donc on ne l'appelle plus directement.
    // Cette fonction est conservée pour compatibilité mais on utilisera l'ouverture depuis le menu.
  }
  function openRenameModal(f: AppFile) { renamePath = f.path; }
  function handleRename(n: string) {
    if (renamePath) encoder.renameFile(renamePath, n);
    renamePath = null;
  }

  function isCurrentlyEncoding(file: AppFile): boolean {
    return (
      file.status === "encoding" &&
      encoder.progress?.file_index ===
        encoder.files.findIndex((f) => f.path === file.path)
    );
  }

  let pendingPaths = $derived.by(() => {
    if (!encoder.encoding) return new Set<string>();
    const currentIdx = encoder.progress?.file_index ?? -1;
    return new Set(
      encoder.files
        .filter((f, i) => f.status === "ready" && i > currentIdx)
        .map((f) => f.path)
    );
  });

  let statusCounts = $derived.by(() => {
    const counts = {
      all: encoder.files.length,
      ready: 0,
      queued: 0,
      encoding: 0,
      done: 0,
      skipped: 0,
      cancelled: 0,
      error: 0,
    };
    for (const f of encoder.files) {
      if (f.status === "queued" || (f.status === "ready" && pendingPaths.has(f.path)))
        counts.queued++;
      else if (f.status === "encoding" && !pendingPaths.has(f.path)) counts.encoding++;
      else if (f.status === "ready")     counts.ready++;
      else if (f.status === "done")      counts.done++;
      else if (f.status === "skipped")   counts.skipped++;
      else if (f.status === "cancelled") counts.cancelled++;
      else if (f.status === "error")     counts.error++;
    }
    return counts;
  });

  let filteredFiles = $derived.by(() => {
    let result = encoder.files;
    if (filterStatus !== "all") {
      result = result.filter((f) => {
        if (filterStatus === "queued")
          return f.status === "queued" || pendingPaths.has(f.path);
        if (filterStatus === "encoding")
          return f.status === "encoding" && !pendingPaths.has(f.path);
        return f.status === filterStatus;
      });
    }
    if (filterText.trim()) {
      const q = filterText.trim().toLowerCase();
      result = result.filter(
        (f) =>
          f.output_name.toLowerCase().includes(q) ||
          f.filename.toLowerCase().includes(q),
      );
    }
    if (sortKey) {
      const dir = sortDir === "asc" ? 1 : -1;
      result = [...result].sort((a, b) => {
        if (sortKey === "name") {
          return dir * (a.output_name + a.output_ext).localeCompare(b.output_name + b.output_ext);
        }
        if (sortKey === "size") {
          return dir * (a.size_mb - b.size_mb);
        }
        if (sortKey === "duration") {
          const da = a.result?.duration_secs ?? a.duration_secs ?? 0;
          const db = b.result?.duration_secs ?? b.duration_secs ?? 0;
          return dir * (da - db);
        }
        if (sortKey === "status") {
          const sa = STATUS_ORDER[pendingPaths.has(a.path) ? "queued" : a.status] ?? 99;
          const sb = STATUS_ORDER[pendingPaths.has(b.path) ? "queued" : b.status] ?? 99;
          return dir * (sa - sb);
        }
        return 0;
      });
    }
    return result;
  });

  let focusedIndex = $derived(
  focusedPath ? filteredFiles.findIndex((f) => f.path === focusedPath) : -1
);

  function getStatusLabel(file: AppFile): string {
    if (file.status === "analysing")  return "Analyse";
    if (file.status === "encoding")   return encoder.paused ? "En pause" : "En cours";
    if (file.status === "queued")     return encoder.paused ? "En pause" : "En file";
    if (file.status === "ready")      return pendingPaths.has(file.path) ? "En file" : "Prêt";
    if (file.status === "done")       return "Terminé";
    if (file.status === "skipped")    return "Ignoré";
    if (file.status === "cancelled")  return "Annulé";
    if (file.status === "error")      return "Erreur";
    return "—";
  }

  /**
   * Alerte « pas en copie » : la source est déjà en AV1/HEVC mais le profil
   * actif réencode. Uniquement pour les fichiers pas encore traités.
   * `null` = aucune alerte.
   */
  function getCopyWarning(file: AppFile): { label: string; title: string } | null {
    if (encoder.videoMode === "copy") return null;
    if (file.status !== "ready" && file.status !== "queued") return null;
    const hint = computeCopyHint(file);
    if (!hint.codec) return null;
    return hint.suggest
      ? { label: "Mode copie", title: `Copie conseillée — ${hint.reason}` }
      : {
          label: `${hint.codec} hors copie`,
          title: `Source déjà en ${hint.codec} : le profil actuel réencode la vidéo.`,
        };
  }

  const STATUS_COLOR: Record<string, string> = {
    analysing: "text-[var(--color-accent)]",
    encoding: "text-[var(--color-accent)]",
    paused: "text-[var(--color-warning)]",
    queued: "text-[var(--color-subtext)]",
    ready: "text-[var(--color-success)]",
    pending: "text-[var(--color-subtext)]",
    done: "text-[var(--color-success)]",
    skipped: "text-[var(--color-subtext)]",
    error: "text-[var(--color-danger)]",
    cancelled: "text-[var(--color-warning)]",
  };

  function getStatusColor(file: AppFile): string {
    if (file.status === "queued")   return encoder.paused ? STATUS_COLOR.paused : STATUS_COLOR.queued;
    if (file.status === "encoding") return encoder.paused ? STATUS_COLOR.paused : STATUS_COLOR.encoding;
    if (file.status === "ready" && pendingPaths.has(file.path)) return STATUS_COLOR.pending;
    return STATUS_COLOR[file.status] ?? "";
  }

  type Tone = "accent" | "success" | "danger" | "warn" | "muted";
  const STATUS_TONE: Record<string, Tone> = {
    analysing: "accent", encoding: "accent", paused: "warn", queued: "muted",
    ready: "success", pending: "muted", done: "success", skipped: "muted",
    error: "danger", cancelled: "warn",
  };
  function getStatusTone(file: AppFile): Tone {
    if (file.status === "queued" || file.status === "encoding") {
      return encoder.paused ? "warn" : STATUS_TONE[file.status];
    }
    if (file.status === "ready" && pendingPaths.has(file.path)) return STATUS_TONE.pending;
    return STATUS_TONE[file.status] ?? "muted";
  }

  // ── Colonnes masquables (persistées) ───────────────────────────────────
  type OptCol = "size" | "audio" | "subs" | "time";
  const OPT_COLS: { key: OptCol; label: string }[] = [
    { key: "size", label: "Taille" },
    { key: "audio", label: "Audio" },
    { key: "subs", label: "Sous-titres" },
    { key: "time", label: "Durée" },
  ];
  const COLS_KEY = "filetable.hiddenCols";
  function loadHiddenCols(): OptCol[] {
    try {
      const raw = JSON.parse(localStorage.getItem(COLS_KEY) ?? "[]");
      return Array.isArray(raw) ? raw.filter((k) => OPT_COLS.some((c) => c.key === k)) : [];
    } catch { return []; }
  }
  let hiddenCols = $state<OptCol[]>(loadHiddenCols());
  let colMenuOpen = $state(false);
  function toggleCol(k: OptCol) {
    hiddenCols = hiddenCols.includes(k) ? hiddenCols.filter((x) => x !== k) : [...hiddenCols, k];
    try { localStorage.setItem(COLS_KEY, JSON.stringify(hiddenCols)); } catch { /* ignore */ }
  }
  let showSize  = $derived(!hiddenCols.includes("size"));
  let showAudio = $derived(!hiddenCols.includes("audio"));
  let showSubs  = $derived(!hiddenCols.includes("subs"));
  let showTime  = $derived(!hiddenCols.includes("time"));

  function getSubExtractStatus(file: AppFile) {
    switch (file.sub_extract_status) {
      case "done":
        return {
          label: "Extraits",
          color: "text-[var(--color-success)]",
          icon: CircleCheck,
        };
      case "error":
        return {
          label: "Erreur extraction",
          color: "text-[var(--color-danger)]",
          icon: AlertTriangle,
        };
      default:
        return { label: "", color: "", icon: undefined };
    }
  }

</script>

<svelte:window
  onclickcapture={(e) => { if (colMenuOpen && !(e.target as HTMLElement).closest?.(".col-menu-wrap")) colMenuOpen = false; }}
  onkeydown={(e) => { if (e.key === "Escape" && colMenuOpen) colMenuOpen = false; }}
/>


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

{#if renameFile && renamePosition}
  <FileRenameModal
    file={renameFile}
    position={renamePosition}
    onclose={() => { renamePath = null; renamePosition = null; }}
    onrename={handleRename}
  />
{/if}

{#if langModalFile}
  <FileLangModal file={langModalFile} onclose={() => (langModalFile = null)} />
{/if}

<FileContextMenu
  menu={ctxMenu}
  onclose={() => (ctxMenu = null)}
  oninfo={(file, x, y) => { infoPath = file.path; infoPosition = { x, y }; }}
  onrename={(file, x, y) => { renamePath = file.path; renamePosition = { x, y }; }}
  onffmpeg={(file, x, y) => { ffmpegPath = file.path; ffmpegPosition = { x, y }; }}
  onthumbnail={(file, x, y) => {
    thumbPath       = file.path;
    thumbOutputPath = file.status === "done" ? (file.result?.path ?? null) : null;
    thumbPosition   = { x, y };
  }}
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
  bind:this={tableContainer}
  role="region"
  aria-label="Liste des fichiers — zone de dépôt"
  class="flex flex-col rounded-[var(--radius-md)] h-full overflow-hidden relative"
  style="border: 1px solid {isDragOver ? 'var(--color-accent)' : 'var(--color-border)'}; transition: border-color 0.15s;"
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
    // ⚠️ Ne pas remettre isDragOver = false ici : Tauri lit isDragOver juste après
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
    <div
      class="flex items-center gap-1.5 px-2 py-1.5 shrink-0 flex-wrap"
      style="border-bottom: 1px solid var(--color-border); background: var(--color-surface);"
    >
      <!-- Vider le tableau -->
      <button
        onclick={() => {
          const paths = encoder.files.map((f) => f.path);
          if (paths.length === 0) return;
          const n = paths.length;
          encoder.removeFiles(paths);
          encoder.clearEncodeSelection();
          toasts.info(
            `Liste vidée — ${n} fichier${n > 1 ? "s" : ""} supprimé${n > 1 ? "s" : ""}`,
            {
              duration: 5000,
              action: {
                label: "Annuler",
                onClick: () => encoder.undoLastDelete(),
              },
            }
          );
        }}
        title="Vider la liste"
        aria-label="Vider la liste des fichiers"
        class="clear-all-btn"
      >
        <X class="w-3 h-3" />
      </button>

      <!-- Supprimer la sélection -->
      <button
        onclick={() => {
          if (encoder.selectedForEncoding.size > 0) {
            deleteFiles([...encoder.selectedForEncoding]);
          }
        }}
        title={encoder.selectedForEncoding.size > 0 ? withShortcut(`Supprimer les ${encoder.selectedForEncoding.size} fichiers sélectionnés`, "delete-selected") : "Aucun fichier sélectionné"}
        aria-label="Supprimer les fichiers sélectionnés"
        class="delete-sel-btn"
        disabled={encoder.selectedForEncoding.size === 0 || encoder.encoding || encoder.extractingSubs}
      >
        <Trash2 class="w-3 h-3" />
      </button>

      <!-- Recherche -->
      <div class="relative flex items-center">
        <Search
          class="absolute left-2 w-3 h-3 pointer-events-none"
          style="color: var(--color-subtext);"
        />
        <input
          type="text"
          bind:this={searchInput}
          data-search-field
          bind:value={filterText}
          onkeydown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            if (filterText) filterText = "";
            else searchInput?.blur();
          }}
          placeholder="Rechercher…"
          class="font-mono text-[length:var(--fs-xs)] pl-6 pr-2 py-1 rounded-[var(--radius-sm)] w-36 outline-none"
          style="background: var(--color-panel); border: 1px solid var(--color-border); color: var(--color-text);"
        />
        {#if filterText}
          <button
            onclick={() => (filterText = "")}
            class="absolute right-1.5"
            style="color: var(--color-subtext);"
            aria-label="Effacer la recherche"
          >
            <X class="w-3 h-3" />
          </button>
        {/if}
      </div>

      <!-- Filtres par statut -->
      <!-- Badge fusionné Tous + Prêt -->
      <button
        onclick={() => (filterStatus = "all")}
        class="font-mono text-[length:var(--fs-2xs)] px-1.5 py-0.5 rounded-[var(--radius-sm)] flex items-center gap-1 transition-colors"
        style={filterStatus === "all"
          ? "background: var(--color-accent); color: var(--color-on-accent);"
          : "background: var(--color-panel); border: 1px solid var(--color-border); color: var(--color-subtext);"}
        aria-pressed={filterStatus === "all"}
      >
        Prêt <span class="opacity-75"
          >{statusCounts.ready}/{statusCounts.all}</span
        >
      </button>

      {#each [{ key: "queued", label: "En file", count: statusCounts.queued }, { key: "encoding", label: "En cours", count: statusCounts.encoding }, { key: "done", label: "Terminé", count: statusCounts.done }, { key: "skipped", label: "Ignoré", count: statusCounts.skipped }, { key: "cancelled", label: "Annulé", count: statusCounts.cancelled }, { key: "error", label: "Erreur", count: statusCounts.error }] as btn}
        {#if btn.count > 0}
          <button
            onclick={() => (filterStatus = btn.key as typeof filterStatus)}
            class="font-mono text-[length:var(--fs-2xs)] px-1.5 py-0.5 rounded-[var(--radius-sm)] flex items-center gap-1 transition-colors"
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

      {#if filterText || filterStatus !== "all"}
        <span class="font-mono text-[length:var(--fs-2xs)]" style="color: var(--color-subtext);">
          {filteredFiles.length}/{encoder.files.length}
        </span>
      {/if}

      <!-- Spacer -->
      <div class="flex-1"></div>

      <!-- ── Groupe sélection unifié (encodage + extraction) ────────────── -->
      {#if encoder.files.some((f) => f.status === "ready")}
        {@const selMode =
          encoder.encodeSelectionMode || encoder.extractSelectionMode}
        {@const selEncCount = encoder.selectedForEncoding.size}
        {@const selExtCount = encoder.selectedForExtraction.size}
        {@const hasExtract =
          encoder.showExtractButton &&
          encoder.files.some((f) => f.sub_langs.length > 0)}

        <div class="sel-group">
          <label
            class="sel-toggle"
            title="Mode sélection : cliquer sur les lignes pour les sélectionner"
          >
            <span class="sel-toggle-label">
              <span class="sel-count">
                {#if selMode && selEncCount > 0}
                  ({selEncCount})
                {/if}
              </span>
              Sélection
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={selMode}
              aria-label={selMode
                ? "Désactiver le mode sélection"
                : "Activer le mode sélection"}
              onclick={() => {
                const next = !selMode;
                encoder.setEncodeSelectionMode(next);
                if (hasExtract) encoder.setExtractSelectionMode(next);
              }}
              class="toggle {selMode ? 'on' : ''}"
            ></button>
          </label>
          <button
            type="button"
            onclick={() => {
              encoder.clearEncodeSelection();
              if (hasExtract) encoder.clearExtractSelection();
            }}
            disabled={!selMode || (selEncCount === 0 && selExtCount === 0)}
            title={withShortcut("Tout désélectionner", "deselect-all")}
            class="micro-btn">Aucun</button
          >
          <button
            type="button"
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
            disabled={!selMode}
            title={withShortcut("Tout sélectionner", "select-all")}
            class="micro-btn">Tout</button
          >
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
      <!-- État vide : aucun fichier dans la liste — remplit toute la hauteur -->
      <div class="empty-state-full">
        <div class="empty-state">
          <div class="empty-badge">
            <Upload class="empty-icon" aria-hidden="true" />
          </div>
          <p class="empty-title">Aucun fichier</p>
          <p class="empty-hint">Glissez des fichiers vidéo ici</p>
        </div>
      </div>
    {:else if filteredFiles.length === 0}
      <!-- État vide : aucun résultat après filtrage — remplit toute la hauteur -->
      <div class="empty-state-full">
        <div class="empty-state">
          <div class="empty-badge empty-badge--muted">
            <SearchX class="empty-icon" aria-hidden="true" />
          </div>
          <p class="empty-title">Aucun résultat</p>
          <p class="empty-hint">
            Aucun fichier ne correspond à ce filtre
          </p>
        </div>
      </div>
    {:else}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <table class="w-full text-[length:var(--fs-xs)] file-table" onclick={(e) => e.stopPropagation()}>
        <colgroup>
          <col style="width: {colNameWidth}%;" />   <!-- Fichier de sortie (redimensionnable) -->
          {#if showSize}<col style="width: 9%;" />{/if}
          {#if showAudio}<col style="width: 12%;" />{/if}
          {#if showSubs}<col style="width: 12%;" />{/if}
          {#if showTime}<col style="width: 9%;" />{/if}
          <col style="width: 15%;" />   <!-- Statut -->
        </colgroup>
        <thead
          class="sticky top-0 z-10"
          style="background: var(--color-surface);"
        >
          <tr>
            <th class="text-left th-resizable">
              <button class="th-sort-btn" onclick={() => toggleSort("name")} aria-label="Trier par nom">
                Fichier de sortie
                <span class="sort-icon" class:sort-active={sortKey === "name"} aria-hidden="true">
                  {#if sortKey === "name"}{sortDir === "asc" ? "↑" : "↓"}{:else}↕{/if}
                </span>
              </button>
              <!-- Poignée de redimensionnement -->
              <div
                class="col-resize-handle"
                role="separator"
                aria-label="Redimensionner la colonne"
                onmousedown={(e) => {
                  e.preventDefault();
                  isResizing = true;
                  resizeStartX = e.clientX;
                  resizeStartW = colNameWidth;
                  const onMove = (ev: MouseEvent) => {
                    const tableW = tableContainer?.offsetWidth ?? 800;
                    const delta = ((ev.clientX - resizeStartX) / tableW) * 100;
                    colNameWidth = Math.max(20, Math.min(70, resizeStartW + delta));
                  };
                  const onUp = () => {
                    isResizing = false;
                    window.removeEventListener("mousemove", onMove);
                    window.removeEventListener("mouseup", onUp);
                  };
                  window.addEventListener("mousemove", onMove);
                  window.addEventListener("mouseup", onUp);
                }}
              ></div>
            </th>
            {#if showSize}
            <th class="text-right">
              <button class="th-sort-btn th-sort-right" onclick={() => toggleSort("size")} aria-label="Trier par taille">
                Taille
                <span class="sort-icon" class:sort-active={sortKey === "size"} aria-hidden="true">
                  {#if sortKey === "size"}{sortDir === "asc" ? "↑" : "↓"}{:else}↕{/if}
                </span>
              </button>
            </th>
            {/if}
            {#if showAudio}<th class="text-center">Audio</th>{/if}
            {#if showSubs}<th class="text-center">Sous-titres</th>{/if}
            {#if showTime}
            <th class="text-right">
              <button class="th-sort-btn th-sort-right" onclick={() => toggleSort("duration")} aria-label="Trier par durée">
                Durée
                <span class="sort-icon" class:sort-active={sortKey === "duration"} aria-hidden="true">
                  {#if sortKey === "duration"}{sortDir === "asc" ? "↑" : "↓"}{:else}↕{/if}
                </span>
              </button>
            </th>
            {/if}
            <th class="text-center th-last">
              <button class="th-sort-btn th-sort-center" onclick={() => toggleSort("status")} aria-label="Trier par statut">
                Statut
                <span class="sort-icon" class:sort-active={sortKey === "status"} aria-hidden="true">
                  {#if sortKey === "status"}{sortDir === "asc" ? "↑" : "↓"}{:else}↕{/if}
                </span>
              </button>
              <div class="col-menu-wrap">
                <button
                  type="button"
                  class="col-menu-btn"
                  aria-label="Choisir les colonnes"
                  aria-haspopup="true"
                  aria-expanded={colMenuOpen}
                  title="Colonnes"
                  onclick={(e) => { e.stopPropagation(); colMenuOpen = !colMenuOpen; }}
                ><Columns3 class="w-3 h-3" aria-hidden="true" /></button>
                {#if colMenuOpen}
                  <div class="col-menu" role="menu">
                    {#each OPT_COLS as c}
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={!hiddenCols.includes(c.key)}
                        class="col-menu-item"
                        onclick={(e) => { e.stopPropagation(); toggleCol(c.key); }}
                      >
                        <span class="col-menu-check">{#if !hiddenCols.includes(c.key)}<Check class="w-3 h-3" aria-hidden="true" />{/if}</span>
                        {c.label}
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>
            </th>
          </tr>
        </thead>
        <tbody bind:this={tableBody}>
          {#each filteredFiles as file (file.path)}
            {@const isCurrentEncoding = isCurrentlyEncoding(file)}
            {@const subStatus = getSubExtractStatus(file)}
            {@const copyWarn = getCopyWarning(file)}
            {@const durSecs = file.result?.duration_secs ?? file.duration_secs ?? 0}

            {@const isEncodeEligible = file.status === "ready"}
            {@const isEncodeSelected = encoder.selectedForEncoding.has(
              file.path,
            )}
            {@const inEncodeMode = encoder.encodeSelectionMode}

            {@const isExtractEligible =
              file.status === "ready" && file.sub_langs.length > 0}
            {@const isExtractSelected = encoder.selectedForExtraction.has(
              file.path,
            )}
            {@const inExtractMode = encoder.extractSelectionMode}

            <!-- En mode sélection unifié les deux modes sont actifs en même temps -->
            {@const inSelMode = inEncodeMode || inExtractMode}
            {@const isSelected = isEncodeSelected || isExtractSelected}
            {@const isEligible = isEncodeEligible}

            <!-- Réordonnancement : sans tri actif, hors mode sélection, fichiers
                 ready/queued uniquement (jamais celui en cours d'encodage). -->
            {@const canDrag =
              sortKey === null &&
              !inSelMode &&
              (file.status === "ready" || file.status === "queued")}

            <tr
              class="group transition-colors
                {isCurrentEncoding ? 'row-encoding' : ''}
                {isSelected ? 'row-selected' : ''}
                {inSelMode && isEligible ? 'row-sel-mode' : ''}
                {!inSelMode ? 'row-clickable' : ''}
                {inSelMode && !isEligible ? 'row-sel-disabled' : ''}
                {file.status === 'done' && (file.result?.encode_secs ?? 0) > 0 ? 'row-done' : ''}
                {copyWarn ? 'row-copy-warn' : ''}
                {focusedPath === file.path ? 'row-focused' : ''}
                {canDrag ? 'row-draggable' : ''}
                {dragOverPath === file.path && draggedPath !== file.path ? 'row-drag-over' : ''}
                {pointerDragActive && draggedPath === file.path ? 'row-being-dragged' : ''}"
              tabindex="0"
              data-file-path={file.path}
              onpointerdown={(e) => { if (canDrag) armRowDrag(e, file.path); }}
              oncontextmenu={(e) => openCtx(e, file)}
              onclick={(e) => {
                if (suppressNextClick) { e.stopPropagation(); return; }
                if ((e.target as HTMLElement).closest("button")) return;
                focusedPath = file.path;

                // Shift+Clic → sélectionner la plage entre lastSelectedPath et ici
                if (e.shiftKey && lastSelectedPath && isEncodeEligible) {
                  if (!encoder.encodeSelectionMode) encoder.setEncodeSelectionMode(true);
                  const idxA = filteredFiles.findIndex((f) => f.path === lastSelectedPath);
                  const idxB = filteredFiles.findIndex((f) => f.path === file.path);
                  const [from, to] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
                  const range = filteredFiles
                    .slice(from, to + 1)
                    .filter((f) => f.status === "ready")
                    .map((f) => f.path);
                  encoder.setEncodeSelection(
                    [...new Set([...encoder.selectedForEncoding, ...range])]
                  );
                  return;
                }

                // Ctrl+Clic (ou Cmd+Clic sur Mac) → activer le mode sélection et toggler
                if ((e.ctrlKey || e.metaKey) && isEncodeEligible) {
                  if (!encoder.encodeSelectionMode) encoder.setEncodeSelectionMode(true);
                  encoder.toggleEncodeSelection(file.path);
                  if (encoder.extractSelectionMode && isExtractEligible) {
                    encoder.toggleExtractSelection(file.path);
                  }
                  lastSelectedPath = file.path;
                  return;
                }

                lastSelectedPath = file.path;

                if (inSelMode && isEncodeEligible) {
                  encoder.toggleEncodeSelection(file.path);
                  if (inExtractMode && isExtractEligible) {
                    encoder.toggleExtractSelection(file.path);
                  }
                }

                if (!inSelMode && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
                  encoder.setDetailFile(file.path);
                }
              }}
              ondblclick={(e) => {
                if ((e.target as HTMLElement).closest("button")) return;
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                infoPath = file.path;
                infoPosition = { x: rect.right - 200, y: rect.bottom + 4 };
              }}
              title={inSelMode
                ? isEncodeEligible
                  ? isEncodeSelected
                    ? "Désélectionner"
                    : "Sélectionner"
                  : "Fichier non prêt"
                : isEncodeEligible
                  ? "Ctrl+Clic pour sélectionner"
                  : ""}
            >
              <!-- Indicateur de sélection et couleur de fond selon le mode -->
              <td
                class="td-name"
                ondblclick={(e) => {
                  // Isolé du dblclick de la ligne (qui ouvre le panneau d'info) :
                  // double-clic sur le nom = renommage inline, pas l'aperçu.
                  e.stopPropagation();
                  if ((e.target as HTMLElement).closest("button")) return;
                  startInlineRename(file);
                }}
              >
                <div class="td-name-inner">
                {#if editingPath === file.path}
                  <input
                    bind:this={inlineInput}
                    class="inline-rename-input font-mono"
                    bind:value={editingValue}
                    onclick={(e) => e.stopPropagation()}
                    onblur={commitInlineRename}
                    onkeydown={(e) => {
                      // Empêche handleKeyboardNav (flèches, espace, F2...) de
                      // réagir pendant la saisie du nom.
                      e.stopPropagation();
                      if (e.key === "Enter") commitInlineRename();
                      if (e.key === "Escape") cancelInlineRename();
                    }}
                  />
                {:else}
                  <span
                    class="truncate font-mono block"
                    style="color: var(--color-text);"
                    title={file.output_name + file.output_ext}
                  >
                    {#if inSelMode && isEncodeSelected}
                      <span class="sel-dot encode-dot" aria-hidden="true"></span>
                    {:else if inSelMode && isExtractSelected}
                      <span class="sel-dot extract-dot" aria-hidden="true"></span>
                    {/if}
                    {file.output_name}{file.output_ext}
                  {#if encoder.fileSelAudio.has(file.path) || encoder.fileSelSubs.has(file.path)}
                    <span class="override-dot" title="Pistes personnalisées"></span>
                  {/if}
                  </span>
                {/if}
                </div>
              </td>

              {#if showSize}
              <td class="num">
                {file.size_mb > 0 ? formatSize(file.size_mb) : "—"}
              </td>
              {/if}

              <!-- Audio -->
              {#if showAudio}
              <td class="text-center font-mono" style="color: var(--color-subtext);">
                {#if file.status === "analysing"}
                  <l-dot-pulse size="24" speed="1.2" color="var(--color-accent)"></l-dot-pulse>
                {:else}
                  {@const fileAudioSel = encoder.fileSelAudio.get(file.path) ?? encoder.selAudio}
                  {@const hasAudioOverride = encoder.fileSelAudio.has(file.path)}
                  {@const audioLangsEff = effectiveLangs(file, "audio")}
                  <span class="cell-lang-grid" title={hasAudioOverride ? "Pistes personnalisées" : ""}>
                    {#each audioLangsEff as lang}
                      <span class="cell-lang-tag {fileAudioSel.has(lang) ? 'cell-lang-tag--on' : 'cell-lang-tag--off'}">{lang.toUpperCase()}</span>
                    {/each}
                    {#if audioLangsEff.length === 0}<span>—</span>{/if}
                    {#if hasAudioOverride}<span class="cell-override-dot" title="Override actif">●</span>{/if}
                  </span>
                {/if}
              </td>

              {/if}

              <!-- Sous-titres -->
              {#if showSubs}
              <td class="text-center font-mono" style="color: var(--color-subtext);">
                {#if true}
                  {@const fileSubSel = encoder.fileSelSubs.get(file.path) ?? encoder.selSubs}
                  {@const hasSubOverride = encoder.fileSelSubs.has(file.path)}
                  {@const subLangsEff = effectiveLangs(file, "subtitle")}
                  <span class="cell-lang-grid" title={hasSubOverride ? "Pistes personnalisées" : ""}>
                    {#each subLangsEff as lang}
                      <span class="cell-lang-tag {fileSubSel.has(lang) ? 'cell-lang-tag--sub' : 'cell-lang-tag--off'}">{lang.toUpperCase()}</span>
                    {/each}
                    {#if subLangsEff.length === 0}<span>—</span>{/if}
                    {#if hasSubOverride}<span class="cell-override-dot" title="Override actif">●</span>{/if}
                  </span>
                {/if}
              </td>

              {/if}

              {#if showTime}
              <td class="num">
                {#if durSecs > 0}
                  {Math.floor(durSecs / 60)}m{Math.floor(durSecs % 60)}s
                {:else}—{/if}
              </td>
              {/if}

              <!-- Statut -->
              <td class="text-center td-status">
                {#if isCurrentEncoding && encoder.progress}
                  <div class="status-stack">
                    <span class="status-pill status-pill--accent">
                      <l-line-spinner size="10" stroke="2" speed="1.2" color="var(--color-accent)"></l-line-spinner>
                      {getStatusLabel(file)}
                    </span>
                    <div class="prog-bar-wrap">
                      <div class="prog-bar-fill" style="width: {encoder.progress.percent}%"></div>
                    </div>
                  </div>
                {:else if file.status === "analysing"}
                  <span class="status-pill status-pill--accent">
                    <l-line-spinner size="10" stroke="2" speed="1.4" color="var(--color-accent)"></l-line-spinner>
                    {getStatusLabel(file)}
                  </span>
                {:else if file.sub_extract_status === "extracting"}
                  <span class="status-pill status-pill--accent">
                    <l-ring-2 size="10" stroke="2" speed="0.9" color="var(--color-accent)"></l-ring-2>
                    Extraction…
                  </span>
                {:else if file.status === "done" && file.result}
                  <span
                    class="status-inline"
                    title={file.result.encode_secs > 0 ? `Temps d'encodage : ${formatDuration(file.result.encode_secs)}` : ""}
                  >
                    <span class="status-pill status-pill--success">{getStatusLabel(file)}</span>
                    <span class="status-gain">
                      -{(
                        ((file.result.original_mb - file.result.encoded_mb) /
                          file.result.original_mb) *
                        100
                      ).toFixed(1)}%
                    </span>
                  </span>
                {:else}
                  <span class="status-pill status-pill--{getStatusTone(file)}">{getStatusLabel(file)}</span>
                {/if}

                {#if copyWarn}
                  <div class="flex flex-col items-center gap-0.5 mt-0.5 max-w-full min-w-0">
                    <span class="copy-warn-badge" title={copyWarn.title}>
                      <AlertTriangle class="w-2.5 h-2.5 shrink-0" />
                      <span class="copy-warn-label">{copyWarn.label}</span>
                    </span>
                  </div>
                {/if}

                {#if subStatus.label}
                  <div class="flex flex-col items-center gap-0.5 mt-0.5">
                    <span
                      class="font-mono text-[length:var(--fs-2xs)] {subStatus.color} inline-flex items-center gap-0.5"
                    >
                      {#if file.sub_extract_status === "done"}
                        <CircleCheck class="w-2.5 h-2.5" />
                      {:else if file.sub_extract_status === "error"}
                        <AlertTriangle class="w-2.5 h-2.5" />
                      {/if}
                      {subStatus.label}
                    </span>
                  </div>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </div>
</div>

<style>
  /* ctx-menu CSS déplacé dans FileContextMenu.svelte */

  /* ── Override dot (utilisé dans le tableau) ──────────────────────────── */
  .override-dot {
    display: inline-block;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--color-accent);
    margin-left: 4px;
    vertical-align: middle;
    flex-shrink: 0;
    opacity: 0.85;
  }

  /* se-badge déplacé dans FileContextMenu.svelte */

  .clear-all-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 4px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-panel);
    color: var(--color-subtext);
    cursor: pointer;
    transition:
      background 0.1s,
      color 0.1s,
      border-color 0.1s;
    flex-shrink: 0;
  }
  .clear-all-btn:hover {
    background: color-mix(in srgb, var(--color-danger) 12%, var(--color-panel));
    border-color: var(--color-danger);
    color: var(--color-danger);
  }

  .delete-sel-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 7px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-panel);
    color: var(--color-subtext);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.1s, color 0.1s, border-color 0.1s, opacity 0.1s;
  }
  .delete-sel-btn:not(:disabled) {
    border-color: var(--color-danger);
    background: color-mix(in srgb, var(--color-danger) 10%, var(--color-panel));
    color: var(--color-danger);
  }
  .delete-sel-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-danger) 22%, var(--color-panel));
  }
  .delete-sel-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .file-table {
    table-layout: fixed;
    width: 100%;
  }
  .col-name {
    width: auto;
    min-width: 160px;
  }
  .td-name {
    max-width: 0;
    overflow: hidden;
    position: relative;
  }
  .td-name-inner {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
    min-width: 0; /* indispensable pour que le span "truncate" enfant puisse rétrécir dans le flex */
  }
  .td-name-inner > span.truncate {
    flex: 1 1 auto;
    min-width: 0;
  }

  /* ── Réordonnancement des lignes (pointer events, pas de drag&drop natif) ──
     Aucune icône : toute la ligne est saisissable après DRAG_THRESHOLD px. */
  tr.row-draggable {
    touch-action: none; /* évite le scroll tactile pendant le pointerdown/move */
  }
  tr.row-drag-over {
    outline: 2px dashed var(--color-accent);
    outline-offset: -2px;
  }
  tr.row-being-dragged {
    opacity: 0.5;
  }
  :global(body.row-dragging), :global(body.row-dragging) * {
    cursor: grabbing !important;
    user-select: none !important;
  }

  /* ── Renommage inline ──────────────────────────────────────────────────── */
  .inline-rename-input {
    width: 100%;
    min-width: 0;
    background: var(--color-bg, transparent);
    border: 1px solid var(--color-accent);
    border-radius: 4px;
    padding: 1px 4px;
    font-size: inherit;
    color: var(--color-text);
    outline: none;
  }

  /* ── Entrée des lignes ─────────────────────────────────────────────────── */
  @keyframes row-in {
    from { opacity: 0; transform: translateY(-3px); }
    to   { opacity: 1; transform: translateY(0); }
  }
  tbody tr {
    animation: row-in 0.16s ease-out both;
    height: var(--row-h, 44px);
    max-height: var(--row-h, 44px);
  }
  /* Les lignes "done" affichent 3 infos dans la colonne Statut (label + ratio + temps d'encodage). */
  /* (statut « done » tient désormais sur une ligne : même hauteur que les autres) */
  tbody td {
    overflow: hidden;
    white-space: nowrap;
  }

  /* ── Shimmer sur la ligne en cours d'encodage ─────────────────────────── */
  @keyframes row-shimmer {
    0%   { background-position: -100% center; }
    100% { background-position:  200% center; }
  }
  .row-encoding {
    background: color-mix(in srgb, var(--color-accent) 8%, transparent);
  }
  .row-encoding td {
    background: transparent !important;
  }
  
  .row-encoding.row-selected td {
  background: color-mix(in srgb, var(--color-accent) 14%, transparent) !important;
  }

  /* Sélectionné encodage → teinte verte/primaire */
  .row-selected td {
    background: color-mix(in srgb, var(--color-accent) 7%, transparent);
  }

  .row-clickable {
    cursor: pointer;
  }
  .row-clickable:hover td {
    background: color-mix(in srgb, var(--color-accent) 6%, transparent);
  }
  .row-sel-mode {
    cursor: pointer;
  }
  .row-sel-mode:hover td {
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
  }
  .row-sel-disabled {
    cursor: default;
    opacity: 0.45;
  }

  /* Point coloré indiquant le type de sélection */
  .sel-dot {
    display: inline-block;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    margin-right: 5px;
    vertical-align: middle;
    flex-shrink: 0;
  }
  .encode-dot {
    background: var(--color-accent);
  }
  .extract-dot {
    background: var(--color-success);
  }

  /* ── Barre de progression encodage ───────────────────────────────────── */
  .prog-bar-wrap {
    width: 52px;
    height: 3px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-accent) 20%, transparent);
    overflow: hidden;
  }
  .prog-bar-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--color-accent);
    transition: width 0.35s ease-out;
    min-width: 4px;
  }

  /* Groupes de sélection dans la barre de filtres */
  .sel-group {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .sel-sep {
    width: 1px;
    height: 16px;
    background: var(--color-border);
    flex-shrink: 0;
    margin: 0 2px;
  }
  .sel-toggle {
    display: flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
    user-select: none;
  }
  .sel-toggle-label {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
    white-space: nowrap;
  }
  .sel-count {
    display: inline-block;
    min-width: 26px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    color: var(--color-accent);
  }
  .micro-btn {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    padding: 2px 7px;
    border-radius: var(--radius-xs, 4px);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    cursor: pointer;
    transition:
      background 0.1s,
      color 0.1s;
    width: 38px;
    text-align: center;
  }
  .micro-btn:hover:not(:disabled) {
    background: var(--color-border);
    color: var(--color-text);
  }
  .micro-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  /* ── Colonne redimensionnable ────────────────────────────────────────── */
  .th-resizable {
    position: relative;
  }
  .col-resize-handle {
    position: absolute;
    right: 0;
    top: 0;
    bottom: 0;
    width: 6px;
    cursor: col-resize;
    background: transparent;
    transition: background 0.1s;
    z-index: 1;
  }
  .col-resize-handle:hover,
  .col-resize-handle:active {
    background: var(--color-accent);
    opacity: 0.5;
  }

  /* Sortable column headers */
  .th-sort-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    background: transparent;
    border: none;
    cursor: pointer;
    font-family: var(--font-mono), monospace;
    font-size: inherit;
    font-weight: inherit;
    color: var(--color-subtext);
    padding: 0;
    white-space: nowrap;
    transition: color 0.1s;
  }
  .th-sort-btn:hover {
    color: var(--color-text);
  }
  .th-sort-right {
    margin-left: auto;
  }
  .th-sort-center {
    margin: 0 auto;
  }
  .sort-icon {
    font-size: var(--fs-2xs);
    opacity: 0.45;
    line-height: 1;
  }
  thead th {
    padding: 5px 8px;
    font-size: var(--fs-xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    box-shadow: inset 0 -1px 0 var(--color-border);
  }
  .th-sort-btn .sort-icon { opacity: 0; transition: opacity 0.1s; }
  .th-sort-btn:hover .sort-icon { opacity: 0.5; }
  .th-sort-btn .sort-icon.sort-active { opacity: 0.9; color: var(--color-accent); }
  tbody td { padding-top: 3px; padding-bottom: 3px; }
  .num {
    text-align: right;
    font-family: var(--font-mono), monospace;
    font-variant-numeric: tabular-nums;
    color: var(--color-subtext);
  }

  /* ── Pastilles de statut ── */
  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    line-height: 1;
    padding: 3px 8px;
    border-radius: var(--radius-full, 999px);
    border: 1px solid transparent;
    white-space: nowrap;
  }
  .status-pill--accent  { color: var(--color-accent);  background: color-mix(in srgb, var(--color-accent) 12%, transparent);  border-color: color-mix(in srgb, var(--color-accent) 25%, transparent); }
  .status-pill--success { color: var(--color-success); background: color-mix(in srgb, var(--color-success) 11%, transparent); border-color: color-mix(in srgb, var(--color-success) 25%, transparent); }
  .status-pill--danger  { color: var(--color-danger);  background: color-mix(in srgb, var(--color-danger) 11%, transparent);  border-color: color-mix(in srgb, var(--color-danger) 25%, transparent); }
  .status-pill--warn    { color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 12%, transparent); border-color: color-mix(in srgb, var(--color-warning) 28%, transparent); }
  .status-pill--muted   { color: var(--color-subtext); background: color-mix(in srgb, var(--color-muted) 30%, transparent);   border-color: color-mix(in srgb, var(--color-border) 80%, transparent); }
  .status-stack { display: flex; flex-direction: column; align-items: center; gap: 3px; }
  .status-inline { display: inline-flex; align-items: center; gap: 6px; }
  .status-gain {
    font-family: var(--font-mono), monospace;
    font-variant-numeric: tabular-nums;
    font-size: var(--fs-xs);
    color: var(--color-success);
  }
  .td-status { white-space: nowrap; }

  /* ── Menu des colonnes ── */
  .th-last { position: relative; }
  .col-menu-wrap { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); }
  .col-menu-btn {
    display: inline-flex; align-items: center; justify-content: center;
    padding: 3px; border: none; border-radius: var(--radius-xs, 4px);
    background: transparent; color: var(--color-subtext2); cursor: pointer;
  }
  .col-menu-btn:hover, .col-menu-btn[aria-expanded="true"] { background: var(--color-border); color: var(--color-text); }
  .col-menu {
    position: absolute; right: 0; top: calc(100% + 4px); z-index: 40;
    min-width: 140px; padding: 4px;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);
    text-transform: none; letter-spacing: 0;
  }
  .col-menu-item {
    display: flex; align-items: center; gap: 6px; width: 100%;
    padding: 4px 6px; border: none; border-radius: 4px;
    background: transparent; color: var(--color-text);
    font-size: var(--fs-xs); text-align: left; cursor: pointer;
  }
  .col-menu-item:hover { background: var(--color-border); }
  .col-menu-check { display: inline-flex; width: 12px; color: var(--color-accent); }

  /* ── Tags langue dans cellules ── */
  .cell-lang-grid {
    display: grid;
    grid-template-columns: repeat(2, auto);
    gap: 2px;
    justify-content: center;
    justify-items: center;
    max-height: calc(2 * (1.4em + 4px) + 2px); /* 2 lignes de tags */
    overflow: hidden;
  }
  .cell-lang-tag {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    padding: 1px 4px;
    border-radius: 3px;
    border: 1px solid transparent;
    line-height: 1.4;
    white-space: nowrap;
  }
  .cell-lang-tag--off {
    color: var(--color-subtext2);
    opacity: 0.45;
  }
  .cell-lang-tag--on {
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 30%, transparent);
    color: var(--color-accent);
  }
  .cell-lang-tag--sub {
    background: color-mix(in srgb, var(--color-success) 10%, transparent);
    border-color: color-mix(in srgb, var(--color-success) 28%, transparent);
    color: var(--color-success);
  }
  .cell-override-dot {
    font-size: var(--fs-2xs);
    color: var(--color-warning);
    line-height: 1;
    align-self: flex-start;
    margin-top: 2px;
  }

  /* ── Bouton reset pistes rapide ── */
  .apply-all-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    padding: 2px 8px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    cursor: pointer;
    transition: background 0.1s, color 0.1s, border-color 0.1s;
    white-space: nowrap;
  }
  .apply-all-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-warning) 10%, transparent);
    border-color: var(--color-warning);
    color: var(--color-warning);
  }
  .apply-all-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  /* ctx-ext-*, ctx-und-* CSS déplacés dans FileContextMenu.svelte */

  /* ── Empêcher la sélection de texte au Shift+clic / double-clic ─────── */
  tbody tr {
    user-select: none;
  }

  /* ── Alerte « source AV1/HEVC mais profil pas en copie » ─────────────────
     Teinte sur le <tr> (les cellules sélection/survol se superposent en alpha,
     donc elle reste visible) + liseré de 3 px sur la 1re cellule. */
  tbody tr.row-copy-warn {
    background: color-mix(in srgb, var(--color-warning) 9%, transparent);
  }
  tbody tr.row-copy-warn td:first-child {
    box-shadow: inset 3px 0 0 var(--color-warning);
  }
  .copy-warn-badge {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    color: var(--color-warning);
    cursor: help;
    max-width: 100%;
    min-width: 0;
  }
  .copy-warn-label {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  /* ── Ligne focalisée (curseur clavier) ───────────────────────────────── */
  .row-focused td {
    outline: none;
    background: color-mix(in srgb, var(--color-accent) 8%, transparent);
  }
  .row-focused td:first-child {
    box-shadow: inset 2px 0 0 var(--color-accent);
  }
  tbody tr:focus {
    outline: none;
  }

  /* ── Empty state ──────────────────────────────────────────────────────── */
  /* Conteneur de l'état vide qui remplit toute la hauteur disponible.
     Le parent (.flex-1.overflow-auto.flex.flex-col) étire cet enfant via
     flex: 1, et min-height: 100% garantit qu'il occupe au moins toute la
     zone visible même si le calcul flex est capricieux dans une webview. */
  .empty-state-full {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 100%;
    width: 100%;
  }
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 20px 16px;
  }
  .empty-badge {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 48px;
    height: 48px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 24%, transparent);
    margin-bottom: 10px;
    animation: empty-float 2.6s ease-in-out infinite alternate;
  }
  .empty-badge--muted {
    background: var(--color-panel2);
    border-color: var(--color-border);
  }
  .empty-icon {
    width: 20px;
    height: 20px;
    color: var(--color-accent);
  }
  .empty-badge--muted :global(.empty-icon) {
    color: var(--color-subtext);
  }
  @keyframes empty-float {
    from { transform: translateY(0px);  }
    to   { transform: translateY(-5px); }
  }
  .empty-title {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--color-text);
  }
  .empty-hint {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    opacity: 0.7;
    letter-spacing: 0.02em;
    margin: 2px 0 12px;
  }
  .empty-cta {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 14px;
    border-radius: var(--radius-sm);
    border: 1px solid color-mix(in srgb, var(--color-accent) 35%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 15%, transparent);
    color: var(--color-accent);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    cursor: pointer;
    transition:
      background 0.12s,
      border-color 0.12s,
      transform 0.12s;
  }
  .empty-cta:hover {
    background: color-mix(in srgb, var(--color-accent) 25%, transparent);
    transform: translateY(-1px);
  }
  .empty-cta--ghost {
    border-color: var(--color-border);
    background: transparent;
    color: var(--color-subtext);
  }
  .empty-cta--ghost:hover {
    background: var(--color-panel2);
    border-color: var(--color-border2);
    color: var(--color-text);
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
  }
  .drop-overlay-inner {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }
  .drop-icon {
    width: 36px;
    height: 36px;
    color: var(--color-accent);
    opacity: 0.85;
    animation: drop-bounce 0.6s ease-in-out infinite alternate;
  }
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