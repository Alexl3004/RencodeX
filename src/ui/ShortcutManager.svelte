<!--
  ShortcutManager.svelte
  Composant invisible — gère tous les raccourcis clavier globaux de RencodeX.
  Monter dans +page.svelte juste après <TopBar />.

  Fenêtres d'outils (lot 2) : `open-*` / `goto-*` ouvrent une fenêtre (windows.open) ; tant qu'une fenêtre est
  ouverte, les raccourcis de la liste de fichiers sont SUSPENDUS (shortcutsModel.ts : FILE_SHORTCUT_IDS) ;
  Ctrl+F vise d'abord la fenêtre au premier plan ; Échap la ferme (windows.requestClose), sans cascade.
  Les décisions (quelle touche, quelle fenêtre, quel champ) sont pures et testées dans shortcutsModel.ts.
-->
<script lang="ts">
  import { isSupportedVideo, KNOWN_VIDEO_EXTENSIONS, VIDEO_EXTENSIONS } from "#lib/fileTable/videoFormats";
  import { onMount, onDestroy } from "svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { goToQueue } from "#lib/stores/app/goToQueue";
  import { startRecapUi } from "#lib/stores/encoding/startRecapUi.svelte";
  import { tour } from "#lib/stores/app/tour.svelte";
  import { openPresetCreator } from "#lib/stores/app/presetsCreate";
  import { requestNewPreset } from "#lib/stores/app/presetsEditor.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { openStudio, studioUnavailableReason } from "#lib/sync/openStudio";
  import { canPlay } from "#lib/inspector/playerTracks";
  import { mediaPlayer } from "#lib/stores/app/mediaPlayer.svelte";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import { fullscreen } from "#lib/stores/app/fullscreen.svelte";
  import { recentFolders } from "#lib/stores/app/recentFolders.svelte";
  import type { InspectorTab } from "#lib/inspector/inspectorModel";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import { queueViews } from "#lib/stores/app/queueViews.svelte";
  import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
  import { queueLayout } from "#lib/stores/app/queueLayout.svelte";
  import { notice, showUndo } from "#lib/stores/app/notice.svelte";
  import { open }    from "@tauri-apps/plugin-dialog";
  import { invoke }  from "@tauri-apps/api/core";
  import { shortcutsStore, bindingEquals, eventKey, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import {
    WINDOW_SHORTCUT_TARGETS, escapeTarget, pickSearchField, routeKey, runShortcut,
    type WindowShortcutId,
  } from "#lib/stores/prefs/shortcutsModel";
  import { isEditableTarget } from "#lib/ui/focusZones";

  // ─── Palette de commandes ─────────────────────────────────────────
  import CommandPalette from "#components/CommandPalette.svelte";

  // ─── État : palette de commandes ─────────────────────────────────────────────
  let showPalette = $state(false);

  // ─── Étape 4 — Pickers déplacés ici (Option A) ───────────────────────────
  // pickFiles et pickFolder vivaient dans FileToolbar.svelte.
  // Ils sont maintenant aussi accessibles depuis ShortcutManager.

  async function pickFiles() {
    if (encoder.encoding) return;
    const result = await open({
      multiple: true,
      filters: [{ name: "Vidéo", extensions: [...VIDEO_EXTENSIONS] }],
    });
    if (!result) return;
    await encoder.addFiles(Array.isArray(result) ? result : [result]);
  }

  async function pickFolder() {
    if (encoder.encoding) return;
    const folder = await open({ directory: true });
    if (!folder || typeof folder !== "string") return;
    await scanFolder(folder);
  }

  /**
   * Scanne `folder` et ajoute ses vidéos à la file (chemin unique : « Ajouter un dossier », dossiers récents de l'état
   * vide). Le dossier est retenu dans les dossiers récents s'il contient des vidéos ; introuvable, il en est retiré.
   */
  async function scanFolder(folder: string) {
    if (encoder.encoding) return;
    try {
      const paths = await invoke<string[]>("scan_folder", {
        folder,
        extensions: [...KNOWN_VIDEO_EXTENSIONS],
        scanId: crypto.randomUUID(),
      });
      if (paths.length === 0) {
        encoder.log(`Aucun fichier vidéo dans : ${folder}`, "warn");
        // Retour à l'écran, là où on a agi (le journal seul passait inaperçu). Un dossier récent vidé peut être retiré.
        const known = recentFolders.list.some((f) => f.path === folder);
        notice.show(`Aucune vidéo dans ${folderName(folder)}`, known ? { action: { label: "Retirer des récents", run: () => recentFolders.forget(folder) } } : {});
        return;
      }
      const usable = paths.filter(isSupportedVideo).length;
      if (usable > 0) recentFolders.remember(folder, usable);
      await encoder.addFiles(paths);
    } catch (e) {
      recentFolders.forget(folder);
      encoder.log(`Erreur scan dossier : ${e}`, "error");
      notice.show(`Impossible de lire ${folderName(folder)}`, { action: { label: "Voir le journal", run: () => void windows.open({ id: "logs" }) } });
    }
  }

  /** Nom du dossier (dernier segment) pour les messages courts. */
  function folderName(folder: string): string {
    return `« ${folder.split(/[\\/]/).filter(Boolean).pop() ?? folder} »`;
  }

  // État vide › Dossiers récents : `app:scan-folder` (detail = chemin) rescanne ce dossier.
  function onScanFolder(e: Event) {
    const path = (e as CustomEvent).detail;
    if (typeof path === "string" && path) void scanFolder(path);
  }

  // Expose les pickers pour que d'autres composants puissent les appeler
  // via une référence bind:this si nécessaire.
  export { pickFiles, pickFolder };

  // ─── Garde : ignorer si le focus est dans un champ de saisie ─────────────
  function isInputFocused(): boolean {
    const el = document.activeElement;
    if (!el) return false;
    const tag = (el as HTMLElement).tagName.toLowerCase();
    if (tag === "input" || tag === "textarea") return true;
    if ((el as HTMLElement).isContentEditable) return true;
    return false;
  }

  // ─── Actions ──────────────────────────────────────────────────────────────
  // Une action retourne `false` quand sa garde métier échoue : la touche n'est
  // alors ni consommée ni preventDefault-ée (comportement identique à avant).
  function openWindowFor(id: WindowShortcutId): void {
    void windows.open({ ...WINDOW_SHORTCUT_TARGETS[id] }); // garde de la fenêtre remplacée consultée par `open`
  }

  // Actions sur le fichier focalisé : exécutées par FileTable (qui connaît le fichier focalisé et la position de
  // sa ligne). Elles ne sont jamais appelées quand une fenêtre d'outil est ouverte : `runAction` / `decideKey`
  // les suspendent (FILE_SHORTCUT_IDS), donc rien n'est transmis à la table.
  function fileAction(name: string): boolean | void {
    window.dispatchEvent(new CustomEvent(`shortcut:${name}`));
  }

  // Onglets de l'inspecteur (c, s) : activer + focus, s'il y a au moins un fichier ciblé (sinon rien ne se déclenche).
  // (i / a / f passent par FileTable, qui connaît la ligne focalisée.)
  function inspectorTabAction(tab: InspectorTab): boolean | void {
    if (inspector.targets.length === 0) return false;
    void inspector.focusTab(tab);
  }

  // Focus sur un contrôle qui gère lui-même Entrée / Espace (bouton, lien, liste, entrée de menu…).
  // Une ligne de la liste de fichiers (role="option" portant data-file-path) n'en est pas un : Entrée y lance
  // l'action d'état du fichier focalisé (encoder / réessayer), comme quand la ligne était une <tr>.
  function isControlFocused(): boolean {
    const el = document.activeElement as HTMLElement | null;
    return !!el?.closest(
      'button, a[href], select, summary, [role="button"], [role="menuitem"], [role="menuitemradio"], ' +
      '[role="option"]:not([data-file-path]), [role="tab"], [role="checkbox"], [role="switch"]',
    );
  }

  // Actions d'ÉTAT du fichier focalisé (encoder, réessayer, ouvrir la destination) : exécutées par
  // FileTable, qui répond via `detail.handled`. Contrairement aux autres, ces touches (Entrée en tête)
  // sont courantes ailleurs : on ne les consomme que si une action a réellement été lancée, jamais
  // quand un bouton a le focus ou qu'une fenêtre modale est ouverte.
  function stateFileAction(id: ShortcutId): boolean | void {
    if (isControlFocused() || document.querySelector('[aria-modal="true"]')) return false;
    const detail = { id, handled: false };
    window.dispatchEvent(new CustomEvent("shortcut:file-state", { detail }));
    return detail.handled ? undefined : false;
  }

  // Raccourcis du calage des pistes : traités par les vues de calage (src/ui/sync, écouteur en capture, actif seulement tant
  // que le calage est affiché). Ici : jamais consommés (`false`), donc Espace / Ctrl+Entrée gardent leur sens global.
  const modalOnly = (): boolean => false;

  const ACTIONS: Record<ShortcutId, () => boolean | void> = {
    "sub-play-pause": modalOnly, "sub-back-5s": modalOnly, "sub-forward-5s": modalOnly,
    "sub-volume-up": modalOnly, "sub-volume-down": modalOnly, "sub-mute": modalOnly, "sub-seek-start": modalOnly, "sub-seek-end": modalOnly,
    "sub-offset-minus-100": modalOnly, "sub-offset-plus-100": modalOnly,
    "sub-offset-minus-1s": modalOnly, "sub-offset-plus-1s": modalOnly,
    "sub-save": modalOnly, "sub-add": modalOnly, "sub-undo": modalOnly, "sub-redo": modalOnly,
    "command-palette": () => { showPalette = !showPalette; },
    "add-files":      () => { pickFiles(); },
    "scan-folder":    () => { pickFolder(); },
    "extract-subs":   () => {
      // Ouvre la fenêtre d'extraction (ou la ré-affiche si elle tourne déjà).
      if (encoder.encoding) return false;
      void extraction.openForSelection();
    },
    "start-encoding": () => {
      // Même règle que la barre d'outils : sans fichier prêt, le bouton devient « Réessayer ».
      const targets = encoder.encodeSelectionMode && encoder.selectedForEncoding.size > 0
        ? encoder.selectedForEncoding.size
        : encoder.files.filter((f) => f.status === "ready").length;
      const hasFailed = encoder.files.some((f) => f.status === "error" && f.error_msg !== undefined);
      const cancelled = encoder.files.filter((f) => f.status === "cancelled").map((f) => f.path);
      if (!encoder.encoding && targets === 0 && hasFailed) encoder.retryFailed();
      else if (!encoder.encoding && targets === 0 && cancelled.length > 0) void encoder.encodeMany(cancelled);
      else encoder.startEncoding();
    },
    "pause-resume":   () => {
      if (encoder.extractingSubs) {
        if (encoder.extractPaused) encoder.resumeSubtitleExtraction();
        else encoder.pauseSubtitleExtraction();
        return;
      }
      if (!encoder.encoding) return false; // évite les conflits de scroll
      if (encoder.paused) encoder.resumeEncoding();
      else encoder.pauseEncoding();
    },
    "cycle-preset":   () => {
      // Jamais pendant un encodage (le sélecteur de préréglage est désactivé aussi).
      if (encoder.encoding) return false;
      const presets = encoder.allEncodePresets();
      if (presets.length === 0) return false;
      // Préréglage global suivant (« Réglages modifiés » ou id inconnu → le premier) ; le mode d'attribution ne change pas.
      const idx = presets.findIndex((p) => p.id === encoder.activePresetId);
      const next = presets[(idx + 1) % presets.length];
      const prev = idx >= 0 ? presets[idx] : null;
      encoder.applyPreset(next.id);
      encoder.log(`Préréglage global : ${next.label}`, "info");
      // Le raccourci change tous les fichiers sans autre retour visible : on le dit, annulable si l'ancien état est un
      // préréglage (des « Réglages modifiés » ne se reconstituent pas).
      if (prev) showUndo(`Préréglage global : ${next.label}`, () => encoder.applyPreset(prev.id));
      else notice.show(`Préréglage global : ${next.label}`);
    },
    "open-help":      () => openWindowFor("open-help"),
    "goto-settings":  () => openWindowFor("goto-settings"),
    "goto-logs":      () => openWindowFor("goto-logs"),
    "open-auto-assign": () => openWindowFor("open-auto-assign"),
    "open-audio-rules": () => openWindowFor("open-audio-rules"),
    "open-verify":    () => openWindowFor("open-verify"),
    // Vues de la barre de gauche (Ctrl+1…4) : mêmes fenêtres que les entrées de la barre ; Ctrl+1 revient à la file.
    "goto-queue": () => { void goToQueue(); },
    "goto-presets":  () => openWindowFor("goto-presets"),
    "goto-renaming": () => openWindowFor("goto-renaming"),
    "goto-stats":    () => openWindowFor("goto-stats"),
    "goto-releases": () => openWindowFor("goto-releases"),
    // File d'attente
    "toggle-views": () => { queueViews.toggle(); },
    "toggle-inspector": () => { if (!inspectorPanel.roomy) return false; inspectorPanel.toggle(); },
    "queue-toggle-layout": () => { queueLayout.set(queueLayout.value === "grid" ? "list" : "grid"); },
    "queue-clear-done": () => {
      // Comme « Retirer les terminés » de la synthèse : jamais pendant un encodage ; annulable (Ctrl+Z).
      if (encoder.encoding) return false;
      if (encoder.clearDone() === 0) notice.show("Aucun fichier terminé à retirer");
    },
    "queue-move-up":       () => fileAction("queue-move-up"),
    "queue-move-down":     () => fileAction("queue-move-down"),
    "queue-next-issue":    () => fileAction("queue-next-issue"),
    "queue-prev-issue":    () => fileAction("queue-prev-issue"),
    "queue-goto-encoding": () => fileAction("queue-goto-encoding"),
    "queue-collapse-all":  () => fileAction("queue-collapse-all"),
    "queue-expand-all":    () => fileAction("queue-expand-all"),
    "create-preset":  () => {
      // Comme l'entrée de menu : jamais pendant un encodage ; ferme l'éventuel autre outil (garde consultée).
      if (encoder.encoding) return false;
      void openPresetCreator(windows, requestNewPreset);
    },
    "focus-search":   () => false, // géré en phase de capture (handleSearchKey)
    "rename-file": () => {
      window.dispatchEvent(new CustomEvent("shortcut:rename-file"));
    },
    "select-all": () => {
      window.dispatchEvent(new CustomEvent("shortcut:select-all"));
    },
    "deselect-all": () => {
      window.dispatchEvent(new CustomEvent("shortcut:deselect-all"));
    },
    "clear-session": () => {
      // Jamais pendant un encodage / une extraction (évite de perdre la file en cours).
      if (encoder.encoding || encoder.extractingSubs) return false;
      window.dispatchEvent(new CustomEvent("shortcut:clear-session"));
    },
    "undo": () => {
      // Sans effet (touche non consommée) quand il n'y a rien à annuler ou pendant un encodage.
      // `encoder.undo()` écrit déjà « Annulé : … » dans le journal.
      if (encoder.undo() === null) return false;
    },
    "redo": () => {
      if (encoder.redo() === null) return false;
    },
    "file-info":      () => fileAction("file-info"),
    "file-thumbnail": () => fileAction("file-thumbnail"),
    "file-rename":    () => fileAction("file-rename"),
    "file-menu":      () => fileAction("file-menu"),
    "file-expand":    () => fileAction("file-expand"),
    // Studio du premier fichier ciblé (même chemin que le menu du fichier et l'en-tête de l'inspecteur).
    "open-studio": () => {
      const path = inspector.targets[0];
      const f = path ? encoder.files.find((x) => x.path === path) : undefined;
      if (!f || studioUnavailableReason(f, encoder.encoding) !== null || !openStudio(f)) return false;
    },
    // Agrandit le lecteur du premier fichier ciblé ; déjà agrandi : plein écran (au clavier, MediaPlayer traite la touche).
    "player-expand": () => {
      if (startRecapUi.current) return false;
      if (syncView.current) {
        if (syncView.current.kind !== "player") return false;
        fullscreen.toggle();
        return;
      }
      const path = inspector.targets[0];
      const f = path ? encoder.files.find((x) => x.path === path) : undefined;
      if (!f || !canPlay(f)) return false;
      if (mediaPlayer.mini?.path === f.path) mediaPlayer.mini.expand();
      else syncView.open({ kind: "player", path: f.path });
    },
    "file-chapter-import": () => fileAction("file-chapter-import"),
    "file-chapter-export": () => fileAction("file-chapter-export"),
    "file-encode":      () => stateFileAction("file-encode"),
    "file-retry":       () => stateFileAction("file-retry"),
    "file-open-output": () => stateFileAction("file-open-output"),
    "delete-selected": () => {
      window.dispatchEvent(new CustomEvent("shortcut:delete-selected"));
    },
  };

  /**
   * Point d'entrée unique des actions (clavier, menu contextuel, palette) : mêmes gardes partout.
   * Retourne `false` si l'action est suspendue (fenêtre ouverte), inconnue (id supprimé / périmé) ou refusée
   * par sa garde métier → la touche n'est alors ni consommée ni preventDefault-ée.
   */
  const runAction = (id: string): boolean => runShortcut(id, windows.anyOpen, ACTIONS);

  // ─── Handler principal ────────────────────────────────────────────────────
  function handleKeydown(e: KeyboardEvent) {
    // Un <KeyCapture> écoute : ne rien déclencher
    if (shortcutsStore.capturing) return;
    // Toujours ignorer si un champ de saisie a le focus
    // (`e.target` : le champ d'où part la touche, même s'il vient de rendre le focus en validant sur Entrée).
    if (isInputFocused() || isEditableTarget(e.target)) return;

    const ctrl  = e.ctrlKey || e.metaKey;
    const pressed = { ctrl, shift: e.shiftKey, alt: e.altKey, key: eventKey(e) };

    // Décision + exécution : voir shortcutsModel.ts (suspension des raccourcis de fichier, alias Ctrl+Y / Retour arrière).
    if (routeKey(pressed, shortcutsStore.shortcuts, { anyOpen: windows.anyOpen, paletteOpen: showPalette }, ACTIONS)) {
      e.preventDefault();
    }
  }

  // ─── Échap : ferme la fenêtre d'outil au premier plan (phase de capture) ────
  // Une seule cible (escapeTarget) et la propagation est stoppée : ni sortie du mode sélection de la table,
  // ni second requestClose via Modal. On s'efface devant ce qui possède déjà Échap : champ de saisie, menu,
  // vraie modale, palette, visite guidée, capture d'un raccourci.
  function handleEscapeKey(e: KeyboardEvent) {
    if (e.key !== "Escape" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
    // Revue avant encodage ouverte : Échap annule le lot (traité par StartReview), jamais la section masquée derrière.
    if (startRecapUi.current) return;
    // Console Logs ouverte (flottante, par-dessus un espace ou l'Accueil) : c'est elle qu'Échap ferme quand elle a le
    // focus, ou quand aucune autre fenêtre n'est ouverte ; sinon la section d'espace affichée.
    const logsFirst = windows.logsOpen && (!windows.current || !!document.activeElement?.closest(".win-logs"));
    const id = escapeTarget({
      windowId: logsFirst ? "logs" : (windows.current?.id ?? null),
      capturing: shortcutsStore.capturing,
      paletteOpen: showPalette,
      tourVisible: tour.visible,
      // Un volet ouvert (Flyout) possède Échap : il se ferme, la section reste.
      overlayOpen: document.querySelector('[role="menu"], [aria-modal="true"], [data-surface="flyout"][data-state="open"]') !== null,
      editableFocused: isEditableTarget(document.activeElement) || isEditableTarget(e.target),
    });
    if (!id) return;
    e.preventDefault();
    e.stopPropagation();
    void windows.requestClose(id);
  }

  // ─── Ctrl+F : champ de recherche (phase de capture) ────────────────────────
  // Tout champ marqué `data-search-field` (liste de fichiers, raccourcis, exclusions, sources, historique par
  // fichier…) est ciblé. Priorité (pickSearchField) : champ de la fenêtre d'outil au premier plan
  // (`[data-app-window]`, posé par AppWindow), sinon recherche de la liste de fichiers de l'Accueil.
  // Traité à part du handler principal pour fonctionner aussi quand un champ a déjà le focus (sinon la
  // recherche native s'ouvre) et ne pas être avalé en aval.
  function findSearchField(): HTMLInputElement | null {
    const visible = [...document.querySelectorAll<HTMLInputElement>("input[data-search-field]")]
      .filter((el) => !el.disabled && el.offsetParent !== null && el.getClientRects().length > 0);
    return pickSearchField(
      visible.map((el) => {
        const r = el.getBoundingClientRect();
        return {
          el,
          inWindow: el.closest("[data-app-window]") !== null,
          // Champ « global » (recherche des Paramètres) : cède la place au filtre propre à la page affichée.
          global: el.hasAttribute("data-search-global"),
          onScreen: r.bottom > 0 && r.top < window.innerHeight,
        };
      }),
    );
  }

  function handleSearchKey(e: KeyboardEvent) {
    if (shortcutsStore.capturing) return;
    const def = shortcutsStore.shortcuts.find((x) => x.id === "focus-search");
    if (!def) return;
    const b = def.binding;
    // Raccourci personnalisé sans Ctrl/Alt : ne pas détourner la frappe dans un champ.
    if (!b.ctrl && !b.alt && isInputFocused()) return;
    const pressed = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey, key: eventKey(e) };
    if (!bindingEquals(b, pressed)) return;
    // Dans tous les cas on bloque la recherche native (inutile dans l'app).
    e.preventDefault();
    e.stopPropagation();
    focusSearch();
  }

  // Palette de commandes : capture, pour fonctionner aussi depuis un champ de saisie (touche avec Ctrl/Alt).
  function handlePaletteKey(e: KeyboardEvent) {
    if (shortcutsStore.capturing) return;
    const def = shortcutsStore.shortcuts.find((x) => x.id === "command-palette");
    if (!def || !(def.binding.ctrl || def.binding.alt)) return;
    const pressed = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey, key: eventKey(e) };
    if (!bindingEquals(def.binding, pressed)) return;
    e.preventDefault();
    e.stopPropagation();
    showPalette = !showPalette;
  }

  function focusSearch() {
    const field = findSearchField();
    if (field) {
      field.focus();
      field.select();
    }
  }

  // Menu contextuel global : exécute une action avec les mêmes gardes que le clavier.
  function onRunShortcut(e: Event) {
    const id = (e as CustomEvent<string>).detail;
    if (id === "focus-search") { focusSearch(); return; }
    runAction(id); // id supprimé / inconnu (ancienne source) : sans effet, sans exception
  }

  onMount(() => {
    window.addEventListener("keydown", handleSearchKey, true);
    window.addEventListener("keydown", handlePaletteKey, true);
    window.addEventListener("keydown", handleEscapeKey, true);
    window.addEventListener("keydown", handleKeydown);
    window.addEventListener("app:run-shortcut", onRunShortcut);
    window.addEventListener("app:scan-folder", onScanFolder);
  });

  // Même référence de fonction qu'à l'ajout → le retrait fonctionne réellement
  onDestroy(() => {
    window.removeEventListener("keydown", handleSearchKey, true);
    window.removeEventListener("keydown", handlePaletteKey, true);
    window.removeEventListener("keydown", handleEscapeKey, true);
    window.removeEventListener("keydown", handleKeydown);
    window.removeEventListener("app:run-shortcut", onRunShortcut);
    window.removeEventListener("app:scan-folder", onScanFolder);
  });
</script>

<!--
  Ce composant ne rend rien visuellement hormis la palette de commandes.
-->
{#if showPalette}
  <CommandPalette onclose={() => (showPalette = false)} />
{/if}
