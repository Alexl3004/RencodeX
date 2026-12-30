// tableShortcuts.ts — raccourcis clavier de la file (FileTable.svelte) : navigation au clavier, sélection, suppression,
// actions sur le fichier focalisé et raccourcis de la file (Alt+↑/↓, F8, Ctrl+J…). Les évènements viennent de
// ShortcutManager (« shortcut:* », « queue:* ») et du clavier ; `listen()` les branche et rend de quoi les débrancher.
// L'état (fichiers filtrés, focus, virtualisation, menus) reste dans FileTable, lu à l'appel via `TableShortcutsCtx`.

import { encoder } from "#lib/stores/encoder.svelte";
import { syncView } from "#lib/stores/app/syncView.svelte";
import { ficheView } from "#lib/stores/app/ficheView.svelte";
import { inspector } from "#lib/stores/app/inspector.store.svelte";
import { resultSummaryKind } from "#lib/stores/encoding/resultSummary";
import { notice } from "#lib/stores/app/notice.svelte";
import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
import type { AppFile } from "#lib/stores/types";
import type { ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
import type { WorkView } from "#lib/fileTable/queueViewsModel";
import { chapterActions, type ChapterAction } from "#lib/fileTable/chapterActions.svelte";
import { gridStep, isGridKey } from "#lib/fileTable/gridModel";
import { mergeSelection, selectAllOf, selectionRange, planRangeSelect, nextFocusIndex, jumpFocusIndex, tableKeyBlocked } from "#lib/fileTable/selection";
import { batchOf, fileStateActions, stateActionOfShortcut } from "#lib/fileTable/contextActions";
import { runStateAction, isRunnable } from "#lib/fileTable/stateRunner";
import { encodingPath, neighborPath, nextReviewPath } from "#lib/fileTable/queueNav";

/** Ce que les raccourcis lisent et demandent à la file. Les valeurs sont relues à chaque appel (getters). */
export interface TableShortcutsCtx {
  /** Fichiers de la liste filtrée (groupes repliés compris). */
  readonly filteredFiles: AppFile[];
  /** Fichiers dans l'ordre visuel (groupes repliés ignorés). */
  readonly visualFiles: AppFile[];
  readonly focusedPath: string | null;
  readonly focusedFile: AppFile | null;
  readonly focusedIndex: number;
  /** Zone visible et hauteur d'une ligne (virtualisation). */
  readonly viewH: number;
  readonly rowH: number;
  readonly grid: boolean;
  readonly grouped: boolean;
  readonly editingPath: string | null;
  /** Ancre de Maj+Clic / Maj+Début… */
  lastSelectedPath: string | null;
  gridCols(): number;
  scrollToFocused(path: string): void;
  scrollTileIntoView(path: string): void;
  rowElement(path: string): HTMLElement | null;
  startInlineRename(file: AppFile): void;
  deleteFiles(paths: string[]): void;
  openRename(file: AppFile): void;
  openFileMenu(menu: { x: number; y: number; file: AppFile }): void;
  canReorder(): boolean;
  moveRow(fromPath: string, toPath: string): void;
  revealSeries(norm: string): Promise<void>;
  revealMovie(path: string): Promise<void>;
  openWorkCtx(d: { x: number; y: number; work: WorkView } | undefined): void;
  collapseAll(): void;
  expandAll(): void;
}

export function createTableShortcuts(c: TableShortcutsCtx) {
  // ── Raccourcis clavier (select-all / deselect-all / flèches / suppr) ───────
  // Ctrl+A : tous les fichiers de la liste filtrée (prêts, terminés, en échec…), y compris ceux des groupes repliés (le compteur de la barre
  // précise combien sont cachés). Le curseur va sur le premier fichier VISIBLE.
  function handleSelectAll() {
    // Activer le mode sélection si nécessaire
    if (!encoder.encodeSelectionMode) encoder.setEncodeSelectionMode(true);
    const all = selectAllOf(c.filteredFiles);
    encoder.setEncodeSelection(all.encode);
    encoder.setStateSelection(all.state);
    // Focaliser le premier fichier
    if (c.visualFiles.length > 0) inspector.setFocusedPath(c.visualFiles[0].path);
  }

  // Suppr (configurable) et Retour arrière (alias fixe) → ShortcutManager
  function handleDeleteSelected() {
    if (encoder.encoding) return;
    const focusedPath = c.focusedPath;
    const checked = [...encoder.selectedForEncoding, ...encoder.selectedForState];
    const toDelete =
      checked.length > 0
        ? checked
        : focusedPath
        ? [focusedPath]
        : [];
    if (toDelete.length === 0) return;
    // L'inspecteur montre toujours un fichier : le focus passe au voisin restant (suivant, sinon précédent).
    const gone = new Set(toDelete);
    const order = c.visualFiles.map((f) => f.path);
    const first = order.findIndex((p) => gone.has(p));
    const next = order.slice(first + 1).find((p) => !gone.has(p)) ?? order.slice(0, Math.max(first, 0)).reverse().find((p) => !gone.has(p)) ?? null;
    c.deleteFiles(toDelete);
    inspector.setFocusedPath(next);
  }

  // F2 (configurable) → renommage inline du fichier focalisé
  function handleRenameFocused() {
    if (!c.focusedPath) return;
    const file = c.focusedFile;
    if (file) c.startInlineRename(file);
  }

  // Le fichier focalisé reste affiché dans l'inspecteur : seules les cases sont décochées.
  function handleDeselectAll() {
    encoder.clearEncodeSelection();
  }

  /** Maj+flèches en cours : ligne de départ, dernière ligne atteinte et cases cochées avant de commencer. */
  let shiftRun: { anchor: string; last: string; base: string[] } | null = null;
  /** Étend la sélection de la ligne de départ (comprise) à `targetPath` ; revenir en arrière la réduit. */
  function extendSelection(files: AppFile[], fromPath: string | null, targetPath: string) {
    if (!encoder.encodeSelectionMode) encoder.setEncodeSelectionMode(true);
    if (!shiftRun || shiftRun.last !== fromPath) {
      shiftRun = { anchor: fromPath ?? targetPath, last: targetPath, base: [...encoder.selectedForEncoding] };
    }
    shiftRun.last = targetPath;
    c.lastSelectedPath = shiftRun.anchor;
    encoder.setEncodeSelection(mergeSelection(shiftRun.base, selectionRange(files, shiftRun.anchor, targetPath)));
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
    const files = c.visualFiles;
    if (files.length === 0) return;
    const focusedIndex = c.focusedIndex;
    const focusedPath = c.focusedPath;

    // Début / Fin / Page préc. / Page suiv. : déplacent le curseur sans modifier la sélection ;
    // avec Maj, la sélection s'étend de l'ancre jusqu'à la ligne visée (comme Maj+Clic).
    if ((e.key === "Home" || e.key === "End" || e.key === "PageUp" || e.key === "PageDown") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      // Hauteur d'une ligne et zone visible : mesurées (état de la virtualisation), pas relues dans le DOM.
      const target = jumpFocusIndex(focusedIndex, files.length, e.key, Math.floor(c.viewH / c.rowH) - 1);
      const targetPath = files[target].path;
      if (e.shiftKey) {
        const plan = planRangeSelect(
          files, c.lastSelectedPath, focusedPath, targetPath,
          encoder.selectedForEncoding, encoder.selectedForState,
        );
        if (!encoder.encodeSelectionMode) encoder.setEncodeSelectionMode(true);
        encoder.setEncodeSelection(plan.encodeSelection);
        if (plan.stateSelection) encoder.setStateSelection(plan.stateSelection);
        c.lastSelectedPath = plan.anchorPath;
      }
      inspector.setFocusedPath(targetPath);
      c.scrollToFocused(targetPath);
      return;
    }

    // Grille : ← / → fichier précédent / suivant, ↑ / ↓ une rangée ; Maj étend la sélection comme en liste.
    if (c.grid && isGridKey(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const nextFile = files[gridStep(focusedIndex, files.length, e.key, c.gridCols())];
      inspector.setFocusedPath(nextFile.path);
      if (e.shiftKey) extendSelection(files, focusedPath, nextFile.path); else shiftRun = null;
      c.scrollTileIntoView(nextFile.path);
      return;
    }

    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !e.altKey) {
      e.preventDefault();
      const nextIndex = nextFocusIndex(focusedIndex, files.length, e.key === "ArrowDown" ? 1 : -1);
      const nextFile = files[nextIndex];
      inspector.setFocusedPath(nextFile.path);

      // Shift+Flèche → étendre la sélection
      if (e.shiftKey) extendSelection(files, focusedPath, nextFile.path); else shiftRun = null;

      c.scrollToFocused(nextFile.path);
    }

    // Espace → sélectionner/désélectionner le fichier focalisé
    if (e.key === " " && focusedPath) {
      // Uniquement hors encodage (ShortcutManager gère pause/resume sinon)
      if (!encoder.encoding) {
        e.preventDefault();
        shiftRun = null;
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
    const file = c.focusedFile;
    if (!file) return null;
    const row = c.rowElement(file.path);
    return { file, rect: row?.getBoundingClientRect() };
  }

  // i / a / f (E2) : plus de fenêtre — activent le fichier source, la sortie ou la commande de l'inspecteur et y mettent
  // le focus. Les onglets affichent eux-mêmes leurs états vides (fichier en analyse, en erreur…).
  function openInfoFocused() {
    if (!focusedRow()) return;
    void inspector.focusTab("infos");
  }

  function openThumbnailFocused() {
    if (!focusedRow()) return;
    void inspector.focusTab("apercu");
  }

  function openRenameFocused() {
    const t = focusedRow();
    if (t) c.openRename(t.file);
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
    c.openFileMenu({
      x: t.rect ? t.rect.left + 32 : window.innerWidth / 2,
      y: t.rect ? t.rect.bottom + 2 : window.innerHeight / 2,
      file: t.file,
    });
  }

  // Actions d'ÉTAT au clavier (Entrée / Maj+R / O par défaut) : les mêmes que l'en-tête du menu clic droit,
  // sur le fichier focalisé ou sur toute la sélection s'il en fait partie. Le gestionnaire global
  // (ShortcutManager) fournit `detail.handled` : on y répond `true` seulement si une action a vraiment
  // été lancée, sinon la touche (Entrée, surtout) garde son comportement normal.
  function onStateShortcut(e: Event) {
    const detail = (e as CustomEvent<{ id: ShortcutId; handled: boolean }>).detail;
    if (!detail) return;
    const t = focusedRow();
    if (!t) return;
    const batch = batchOf(t.file, encoder.files, encoder.selectedForEncoding, encoder.selectedForState);
    const action = stateActionOfShortcut(detail.id, fileStateActions(t.file, {
      encoding: encoder.encoding, paused: encoder.paused, canMoveFirst: false, batch,
    }));
    if (!action || !isRunnable(action.id)) return;
    detail.handled = true;
    runStateAction(action.id, action.paths ?? [t.file.path]);
  }

  // ── Raccourcis de la file (Alt+↑/↓, F8, Ctrl+J, Ctrl+←/→) : décisions dans queueNav.ts ──
  /** Met le fichier en focus et le fait défiler en vue (sans toucher à la sélection). */
  function focusFile(path: string) {
    inspector.setFocusedPath(path);
    c.scrollToFocused(path);
  }
  /** Alt+↑ / Alt+↓ : déplace le fichier focalisé d'un cran, avec les mêmes règles que le glisser-déposer. */
  function moveFocused(dir: -1 | 1) {
    const focusedPath = c.focusedPath;
    if (!focusedPath || c.editingPath) return;
    if (c.grouped) { notice.show("Déplacement impossible pendant un groupement : Grouper › Aucun"); return; }
    if (!c.canReorder()) { notice.show("Déplacement impossible : retirez le tri pendant l'encodage"); return; }
    const target = neighborPath(c.visualFiles, focusedPath, dir);
    if (!target) return;
    c.moveRow(focusedPath, target);
    c.scrollToFocused(focusedPath);
  }
  /** F8 / Maj+F8 : fichier suivant / précédent à revoir (erreur, ignoré, vérification en avertissement). */
  function gotoReview(dir: -1 | 1) {
    const path = nextReviewPath(c.visualFiles, c.focusedPath, dir);
    if (path) focusFile(path);
    else notice.show("Aucun fichier à revoir dans la liste affichée");
  }
  /** Ctrl+J : fichier en cours d'encodage. */
  function gotoEncoding() {
    const path = encodingPath(c.visualFiles) ?? encodingPath(encoder.files);
    if (!path) { notice.show("Aucun fichier en cours d'encodage"); return; }
    if (!c.visualFiles.some((f) => f.path === path)) { notice.show("Le fichier en cours est masqué (filtre ou groupe replié)"); return; }
    focusFile(path);
  }

  // ── Events custom dispatchés par ShortcutManager + navigation clavier ──────
  /** Branche les évènements ; la fonction rendue les débranche (à rendre depuis `onMount`). */
  function listen(): () => void {
    const handlers: Record<string, EventListener> = {
      "queue:reveal-series": (e) => void c.revealSeries(String((e as CustomEvent).detail ?? "")),
      "queue:reveal-movie": (e) => void c.revealMovie(String((e as CustomEvent).detail ?? "")),
      "queue:work-menu": (e) => c.openWorkCtx((e as CustomEvent<{ x: number; y: number; work: WorkView }>).detail),
      "shortcut:select-all": handleSelectAll,
      "shortcut:deselect-all": handleDeselectAll,
      "shortcut:delete-selected": handleDeleteSelected,
      "shortcut:rename-file": handleRenameFocused,
      "shortcut:file-info": openInfoFocused,
      "shortcut:file-thumbnail": openThumbnailFocused,
      "shortcut:file-rename": openRenameFocused,
      "shortcut:file-menu": openMenuFocused,
      "shortcut:file-expand": openTracksFocused,
      "shortcut:file-chapter-import": () => chapterActionFocused("import"),
      "shortcut:file-chapter-export": () => chapterActionFocused("export"),
      "shortcut:file-state": onStateShortcut,
      "shortcut:queue-move-up": () => moveFocused(-1),
      "shortcut:queue-move-down": () => moveFocused(1),
      "shortcut:queue-next-issue": () => gotoReview(1),
      "shortcut:queue-prev-issue": () => gotoReview(-1),
      "shortcut:queue-goto-encoding": gotoEncoding,
      "shortcut:queue-collapse-all": () => { if (c.grouped) c.collapseAll(); },
      "shortcut:queue-expand-all": () => { if (c.grouped) c.expandAll(); },
    };
    const onKeyNav = (e: KeyboardEvent) => handleKeyboardNav(e);
    for (const [name, h] of Object.entries(handlers)) window.addEventListener(name, h);
    window.addEventListener("keydown", onKeyNav);
    return () => {
      for (const [name, h] of Object.entries(handlers)) window.removeEventListener(name, h);
      window.removeEventListener("keydown", onKeyNav);
    };
  }

  return { listen };
}
