<!--
  ShortcutManager.svelte
  Composant invisible — gère tous les raccourcis clavier globaux de RencodeX.
  Monter dans +page.svelte juste après <TopBar bind:this={topbar} />.
  Étapes 1, 2, 4 et 6 du fil conducteur.
-->
<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { open }    from "@tauri-apps/plugin-dialog";
  import { invoke }  from "@tauri-apps/api/core";

  // ─── Étape 6 : modale raccourcis ─────────────────────────────────────────
  import ShortcutsModal from "$components/modals/ShortcutsModal.svelte";

  // ─── Props ────────────────────────────────────────────────────────────────
  // Référence au composant TopBar, bindée depuis +page.svelte.
  let { topbar }: { topbar: { activeTab: string; TABS: { id: string }[] } | null } = $props();

  // ─── État : modale raccourcis ─────────────────────────────────────────────
  let showShortcuts = $state(false);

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

  // ─── Handler principal ────────────────────────────────────────────────────
  function handleKeydown(e: KeyboardEvent) {
    // Toujours ignorer si un champ de saisie a le focus
    if (isInputFocused()) return;

    const ctrl  = e.ctrlKey || e.metaKey;
    const shift = e.shiftKey;
    const key   = e.key;

    // ── Ctrl+/ — Afficher / masquer la liste des raccourcis ────────────────
    if (ctrl && !shift && key === ":") {
      e.preventDefault();
      showShortcuts = !showShortcuts;
      return;
    }

    // Si la modale est ouverte, seul Escape la ferme (géré dans la modale)
    if (showShortcuts) return;

    // ── Ctrl+O — Ajouter des fichiers ──────────────────────────────────────
    if (ctrl && !shift && key === "o") {
      e.preventDefault();
      pickFiles();
      return;
    }

    // ── Ctrl+Shift+O — Scanner un dossier ─────────────────────────────────
    if (ctrl && shift && key === "O") {
      e.preventDefault();
      pickFolder();
      return;
    }

    // ── Ctrl+Enter — Lancer l'encodage ────────────────────────────────────
    if (ctrl && key === "Enter") {
      e.preventDefault();
      encoder.startEncoding();
      return;
    }

    // ── Space — Pause / Reprendre (seulement si encodage en cours) ─────────
    if (!ctrl && !shift && key === " ") {
      if (!encoder.encoding) return; // garde : évite conflits scroll
      e.preventDefault();
      if (encoder.paused) {
        encoder.resumeEncoding();
      } else {
        encoder.pauseEncoding();
      }
      return;
    }

    // ── Escape — Annuler l'encodage ────────────────────────────────────────
    if (!ctrl && key === "Escape") {
      e.preventDefault();
      encoder.clearSession();
      return;
    }

    // ── Ctrl+, — Aller aux Paramètres ─────────────────────────────────────
    if (ctrl && key === ",") {
      e.preventDefault();
      if (topbar) topbar.activeTab = "settings";
      return;
    }

    // ── Ctrl+L — Aller aux Logs ────────────────────────────────────────────
    if (ctrl && !shift && key === "l") {
      e.preventDefault();
      if (topbar) topbar.activeTab = "logs";
      return;
    }

    // ── Ctrl+A — Tout sélectionner (seulement sur l'onglet home) ──────────
    if (ctrl && !shift && key === "a") {
      if (!topbar || topbar.activeTab !== "home") return;
      e.preventDefault();
      window.dispatchEvent(new CustomEvent("shortcut:select-all"));
      return;
    }

    // ── Ctrl+Shift+A — Tout désélectionner ────────────────────────────────
    if (ctrl && shift && key === "A") {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent("shortcut:deselect-all"));
      return;
    }

    // ── Delete / Backspace — Supprimer fichier(s) sélectionné(s) ──────────
    if (!ctrl && (key === "Delete" || key === "Backspace")) {
      if (!topbar || topbar.activeTab !== "home") return;
      e.preventDefault();
      window.dispatchEvent(new CustomEvent("shortcut:delete-selected"));
      return;
    }

    // ── Ctrl+1…6 — Changer d'onglet ───────────────────────────────────────
    if (ctrl && !shift && /^[1-6]$/.test(key)) {
      e.preventDefault();
      if (!topbar) return;
      const idx = parseInt(key, 10) - 1;
      const tab = topbar.TABS?.[idx];
      if (tab) topbar.activeTab = tab.id;
      return;
    }
  }

    onMount(() => {
    window.addEventListener("keydown", handleKeydown);
    window.addEventListener("shortcut:toggle-modal", () => (showShortcuts = !showShortcuts)); 
    });

    onDestroy(() => {
    window.removeEventListener("keydown", handleKeydown);
    window.removeEventListener("shortcut:toggle-modal", () => (showShortcuts = !showShortcuts)); 
    });
</script>

<!--
  Ce composant ne rend rien visuellement hormis la modale raccourcis.
-->
{#if showShortcuts}
  <ShortcutsModal onclose={() => (showShortcuts = false)} />
{/if}