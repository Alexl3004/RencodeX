<!--
  ShortcutManager.svelte
  Composant invisible — gère tous les raccourcis clavier globaux de RencodeX.
  Monter dans +page.svelte juste après <TopBar bind:this={topbar} />.
  Étapes 1, 2, 4 et 6 du fil conducteur.
-->
<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { sidebar } from "$lib/stores/app/sidebar.svelte";
  import { inspector } from "$lib/stores/app/inspector.store.svelte";
  import type { InspectorTab } from "$lib/inspector/inspectorModel";
  import { extraction } from "$lib/stores/extraction/extraction.store.svelte";
  import { open }    from "@tauri-apps/plugin-dialog";
  import { invoke }  from "@tauri-apps/api/core";
  import { shortcutsStore, bindingEquals, eventKey, type ShortcutId } from "$lib/stores/prefs/shortcuts.store.svelte";

  // ─── Palette de commandes ─────────────────────────────────────────
  import CommandPalette from "$components/CommandPalette.svelte";

  // ─── Props ────────────────────────────────────────────────────────────────
  // Référence au composant TopBar, bindée depuis +page.svelte.
  let { topbar }: { topbar: { activeTab: string; TABS: { id: string }[] } | null } = $props();

  // ─── État : palette de commandes ─────────────────────────────────────────────
  let showPalette = $state(false);

  // ─── Étape 4 — Pickers déplacés ici (Option A) ───────────────────────────
  // pickFiles et pickFolder vivaient dans FileToolbar.svelte.
  // Ils sont maintenant aussi accessibles depuis ShortcutManager.

  async function pickFiles() {
    if (encoder.encoding) return;
    const result = await open({
      multiple: true,
      filters: [{ name: "Vidéo", extensions: ["mp4", "mkv", "avi", "mov", "flv"] }],
    });
    if (!result) return;
    await encoder.addFiles(Array.isArray(result) ? result : [result]);
  }

  async function pickFolder() {
    if (encoder.encoding) return;
    const folder = await open({ directory: true });
    if (!folder || typeof folder !== "string") return;
    try {
      const paths = await invoke<string[]>("scan_folder", {
        folder,
        extensions: ["mp4", "mkv", "avi", "mov", "flv"],
        scanId: crypto.randomUUID(),
      });
      if (paths.length === 0) {
        encoder.log(`Aucun fichier vidéo dans : ${folder}`, "warn");
        return;
      }
      await encoder.addFiles(paths);
    } catch (e) {
      encoder.log(`Erreur scan dossier : ${e}`, "error");
    }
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
  function gotoTab(n: number): boolean | void {
    const tab = topbar?.TABS?.[n - 1];
    if (!tab || !topbar) return false;
    topbar.activeTab = tab.id;
  }

  // Actions sur le fichier focalisé : propres à l'onglet Accueil, exécutées par FileTable
  // (qui connaît le fichier focalisé et la position de sa ligne).
  function fileAction(name: string): boolean | void {
    if (!topbar || topbar.activeTab !== "home") return false;
    window.dispatchEvent(new CustomEvent(`shortcut:${name}`));
  }

  // Onglets de l'inspecteur (c, s) : activer + focus. Même contexte que les autres raccourcis de fichier :
  // onglet Accueil, et au moins un fichier ciblé (sinon rien ne se déclenche).
  // (i / a / f passent par FileTable, qui connaît la ligne focalisée.)
  function inspectorTabAction(tab: InspectorTab): boolean | void {
    if (!topbar || topbar.activeTab !== "home") return false;
    if (inspector.targets.length === 0) return false;
    void inspector.focusTab(tab);
  }

  // Focus sur un contrôle qui gère lui-même Entrée / Espace (bouton, lien, liste, entrée de menu…).
  function isControlFocused(): boolean {
    const el = document.activeElement as HTMLElement | null;
    return !!el?.closest(
      'button, a[href], select, summary, [role="button"], [role="menuitem"], [role="menuitemradio"], ' +
      '[role="option"], [role="tab"], [role="checkbox"], [role="switch"]',
    );
  }

  // Actions d'ÉTAT du fichier focalisé (encoder, réessayer, ouvrir la destination) : exécutées par
  // FileTable, qui répond via `detail.handled`. Contrairement aux autres, ces touches (Entrée en tête)
  // sont courantes ailleurs : on ne les consomme que si une action a réellement été lancée, jamais
  // quand un bouton a le focus ou qu'une fenêtre modale est ouverte.
  function stateFileAction(id: ShortcutId): boolean | void {
    if (!topbar || topbar.activeTab !== "home") return false;
    if (isControlFocused() || document.querySelector('[aria-modal="true"]')) return false;
    const detail = { id, handled: false };
    window.dispatchEvent(new CustomEvent("shortcut:file-state", { detail }));
    return detail.handled ? undefined : false;
  }

  const ACTIONS: Record<ShortcutId, () => boolean | void> = {
    "command-palette": () => { showPalette = !showPalette; },
    "toggle-sidebar": () => {
      // Sans effet en navigation interne horizontale (plus de barre latérale).
      if (encoder.innerNavLayout !== "vertical") return false;
      sidebar.toggle();
    },
    "add-files":      () => { pickFiles(); },
    "scan-folder":    () => { pickFolder(); },
    "extract-subs":   () => {
      // Ouvre le drawer d'extraction (ou le ré-affiche s'il tourne déjà).
      if (encoder.encoding) return false;
      void extraction.openForSelection();
    },
    "start-encoding": () => {
      // Même règle que la barre d'outils : sans fichier prêt, le bouton devient « Réessayer ».
      const targets = encoder.encodeSelectionMode && encoder.selectedForEncoding.size > 0
        ? encoder.selectedForEncoding.size
        : encoder.files.filter((f) => f.status === "ready").length;
      const hasFailed = encoder.files.some((f) => f.status === "error" && f.error_msg !== undefined);
      if (!encoder.encoding && targets === 0 && hasFailed) encoder.retryFailed();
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
      // Cycle : profils par type → règles selon la source → préréglages fixes → retour aux profils.
      const mode = encoder.assignMode;
      if (mode === "profiles") {
        encoder.setAssignMode("rules");
        encoder.log("Préréglage : règles selon la source", "info");
        return;
      }
      const idx = mode === "rules" ? -1 : presets.findIndex((p) => p.id === encoder.activePresetId);
      if (mode === "none" && idx === presets.length - 1) {
        encoder.setAssignMode("profiles");
        encoder.log("Préréglage : profils par type de contenu", "info");
        return;
      }
      const next = presets[idx + 1]; // « règles » (idx -1) ou « Personnalisé » → 1er préréglage
      encoder.applyPreset(next.id);
      encoder.setAssignMode("none");
      encoder.log(`Préréglage : ${next.label}`, "info");
    },
    "cycle-output":   () => {
      // Parcourt les dossiers de sortie prédéfinis (verrouillé pendant l'encodage, comme le bouton).
      if (encoder.encoding) return false;
      const dirs = encoder.outputDirPresets;
      if (dirs.length === 0) return false;
      const idx = dirs.indexOf(encoder.outputDir); // -1 (dossier personnalisé) → 1er prédéfini
      const next = dirs[(idx + 1) % dirs.length];
      encoder.outputDir = next;
      encoder.log(`Dossier de sortie : ${next}`, "info");
    },
    "goto-settings":  () => { if (topbar) topbar.activeTab = "settings"; },
    "goto-logs":      () => { if (topbar) topbar.activeTab = "logs"; },
    "goto-tab-1":     () => gotoTab(1),
    "goto-tab-2":     () => gotoTab(2),
    "goto-tab-3":     () => gotoTab(3),
    "goto-tab-4":     () => gotoTab(4),
    "goto-tab-5":     () => gotoTab(5),
    "goto-tab-6":     () => gotoTab(6),
    "focus-search":   () => false, // géré en phase de capture (handleSearchKey)
    "rename-file": () => {
      if (!topbar || topbar.activeTab !== "home") return false;
      window.dispatchEvent(new CustomEvent("shortcut:rename-file"));
    },
    "select-all": () => {
      if (!topbar || topbar.activeTab !== "home") return false;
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
      const label = encoder.undo();
      if (label === null) return false;
      encoder.log(`Annulé : ${label}`, "info");
    },
    "redo": () => {
      const label = encoder.redo();
      if (label === null) return false;
      encoder.log(`Rétabli : ${label}`, "info");
    },
    "file-info":      () => fileAction("file-info"),
    "file-thumbnail": () => fileAction("file-thumbnail"),
    "file-ffmpeg":    () => fileAction("file-ffmpeg"),
    "file-rename":    () => fileAction("file-rename"),
    "file-menu":      () => fileAction("file-menu"),
    "file-expand":    () => fileAction("file-expand"),
    "file-chapter-add":    () => inspectorTabAction("chapitre"),
    "file-config":         () => inspectorTabAction("configuration"),
    "file-chapter-import": () => fileAction("file-chapter-import"),
    "file-chapter-export": () => fileAction("file-chapter-export"),
    "file-encode":      () => stateFileAction("file-encode"),
    "file-retry":       () => stateFileAction("file-retry"),
    "file-open-output": () => stateFileAction("file-open-output"),
    "delete-selected": () => {
      if (!topbar || topbar.activeTab !== "home") return false;
      window.dispatchEvent(new CustomEvent("shortcut:delete-selected"));
    },
  };

  // ─── Handler principal ────────────────────────────────────────────────────
  function handleKeydown(e: KeyboardEvent) {
    // Un <KeyCapture> écoute : ne rien déclencher
    if (shortcutsStore.capturing) return;
    // Toujours ignorer si un champ de saisie a le focus
    if (isInputFocused()) return;

    const ctrl  = e.ctrlKey || e.metaKey;
    const shift = e.shiftKey;
    const pressed = { ctrl, shift, alt: e.altKey, key: eventKey(e) };

    for (const s of shortcutsStore.shortcuts) {
      if (!bindingEquals(s.binding, pressed)) continue;
      // Palette ouverte : seule la touche de la palette (fermeture) reste active ; le reste est géré par la palette.
      if (showPalette && s.id !== "command-palette") return;
      if (ACTIONS[s.id]() === false) return;
      e.preventDefault();
      return;
    }

    // ── Non configurables ──────────────────────────────────────────────────
    // Ctrl+Y : alias fixe de « Rétablir » (Windows)
    if (ctrl && !shift && !e.altKey && e.key.toLowerCase() === "y") {
      if (ACTIONS.redo() === false) return;
      e.preventDefault();
      return;
    }
    // Backspace : alias fixe de « supprimer »
    if (!ctrl && !shift && e.key === "Backspace") {
      if (!topbar || topbar.activeTab !== "home") return;
      e.preventDefault();
      window.dispatchEvent(new CustomEvent("shortcut:delete-selected"));
      return;
    }
  }

  // ─── Ctrl+F : champ de recherche de l'onglet actif (phase de capture) ──────
  // Tout champ marqué `data-search-field` (liste de fichiers, raccourcis,
  // exclusions, sources, historique par fichier…) est ciblé : on prend le
  // premier visible, de préférence celui qui est à l'écran. Traité à part du
  // handler principal pour fonctionner aussi quand un champ a déjà le focus
  // (sinon la recherche native s'ouvre) et ne pas être avalé en aval.
  function findSearchField(): HTMLInputElement | null {
    const all = [...document.querySelectorAll<HTMLInputElement>("input[data-search-field]")]
      .filter((el) => !el.disabled && el.offsetParent !== null && el.getClientRects().length > 0);
    // Un champ « global » (recherche des Paramètres) cède la place au filtre
    // propre à la page affichée (ex. filtre de l'onglet Raccourcis).
    const local = all.filter((el) => !el.hasAttribute("data-search-global"));
    const pool = local.length > 0 ? local : all;
    const onScreen = pool.find((el) => {
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < window.innerHeight;
    });
    return onScreen ?? pool[0] ?? null;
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
    const id = (e as CustomEvent<ShortcutId | "focus-search">).detail;
    if (id === "focus-search") { focusSearch(); return; }
    ACTIONS[id]?.();
  }

  onMount(() => {
    window.addEventListener("keydown", handleSearchKey, true);
    window.addEventListener("keydown", handlePaletteKey, true);
    window.addEventListener("keydown", handleKeydown);
    window.addEventListener("app:run-shortcut", onRunShortcut);
  });

  // Même référence de fonction qu'à l'ajout → le retrait fonctionne réellement
  onDestroy(() => {
    window.removeEventListener("keydown", handleSearchKey, true);
    window.removeEventListener("keydown", handlePaletteKey, true);
    window.removeEventListener("keydown", handleKeydown);
    window.removeEventListener("app:run-shortcut", onRunShortcut);
  });
</script>

<!--
  Ce composant ne rend rien visuellement hormis la palette de commandes.
-->
{#if showPalette}
  <CommandPalette onclose={() => (showPalette = false)} />
{/if}
