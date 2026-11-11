<script lang="ts">
  import { onMount } from "svelte";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import WindowControls from "./WindowControls.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { clearConfirm } from "#lib/stores/app/clearConfirm.svelte";
  import { about } from "#lib/stores/app/about.svelte";
  import MenuBar from "./MenuBar.svelte";
  import UpdateBadge from "./UpdateBadge.svelte";
  import { ListX, Command } from "@lucide/svelte";
  import { Button } from "#components/base";

  // ── Vider la session (icône « liste barrée » : un ⟳ se lirait comme « mettre à jour ») ───────────────────────────────────────────────────────────────
  // « Vider la session » entre dans l'historique commun (Ctrl+Z / Ctrl+Maj+Z) : annulable par le
  // bouton de la notification tant que rien d'autre n'a changé, puis par le raccourci.
  // Bloqué pendant un encodage / une extraction (même garde que le raccourci et le menu contextuel).
  const sessionBusy = $derived(encoder.encoding || encoder.extractingSubs);

  async function handleRefresh() {
    if (sessionBusy) return;
    const count = encoder.files.length;
    // Confirmation (bouton, raccourci et menu contextuel passent tous par ici). Annulée → rien ne change.
    if (!(await clearConfirm.ask("session", count))) return;
    if (sessionBusy) return; // un encodage a pu démarrer pendant que la fenêtre était ouverte
    const prevDir = encoder.outputDir;
    // Pas d'annulation possible en plein encodage (recordHistory retourne alors null).
    const entry = count > 0
      ? encoder.recordHistory(`Session vidée (${count} fichier${count > 1 ? "s" : ""})`, () => { encoder.outputDir = prevDir; })
      : null;
    encoder.clearSession();
    try {
      await encoder.resetOutputDirToDefault();
    } catch { /* silently ignore */ }
    if (entry !== null) {
      encoder.log(`Session vidée — ${count} fichier${count > 1 ? "s" : ""} retiré${count > 1 ? "s" : ""} (Ctrl+Z pour annuler)`, "info");
    }
  }

  // Raccourci « Vider la session » (configurable) : dispatché par ShortcutManager.
  onMount(() => {
    const onClear = () => { handleRefresh(); };
    window.addEventListener("shortcut:clear-session", onClear);
    return () => window.removeEventListener("shortcut:clear-session", onClear);
  });

  onMount(() => { void about.init(); });

  // Fenêtre inactive (focus passé à une autre app) : `data-window-inactive` sur <html> atténue la barre de titre,
  // comme une fenêtre Windows native (styles dans app.css). Sans effet hors Tauri.
  onMount(() => {
    const root = document.documentElement;
    const setFocused = (focused: boolean) => root.toggleAttribute("data-window-inactive", !focused);
    const win = getCurrentWindow();
    let un: (() => void) | undefined;
    let disposed = false;
    win.isFocused().then(setFocused).catch(() => {});
    win.onFocusChanged(({ payload }) => setFocused(payload))
      .then((f) => { if (disposed) f(); else un = f; })
      .catch(() => {});
    return () => { disposed = true; un?.(); root.removeAttribute("data-window-inactive"); };
  });
</script>

<!-- ═══════════════════════════════════════════════════════════════════════ -->
<div class="topbar-root">
  <!-- ── Rangée 1 : identité + status + utilitaires ──────────────────────── -->
  <header class="row-top" data-tauri-drag-region>
    <!-- Logo -->
    <div class="logo-zone" data-tauri-drag-region>
      <!-- Icône réelle de l'app (frames 16/24/32 px extraites de src-tauri/icons/icon.ico) : nette à 100 / 150 / 200 % -->
      <img
        class="logo-icon"
        src="/brand/icon-16.png"
        srcset="/brand/icon-16.png 1x, /brand/icon-24.png 1.5x, /brand/icon-32.png 2x"
        width="16"
        height="16"
        alt=""
        aria-hidden="true"
        draggable="false"
      />
      <span class="logo-name" data-tauri-drag-region>RenCodeX</span>
      {#if about.version}<span class="logo-version" title="Version installée" data-tauri-drag-region>v{about.version}</span>{/if}
    </div>

    <!-- Menus : chaque entrée ouvre une fenêtre d'outil au-dessus de l'Accueil -->
    <MenuBar />

    <!-- Zone de déplacement de la fenêtre. L'état du lot (en cours, pause, terminé, erreurs) et le bouton
         Logs sont dans la barre d'état du bas (ProgressStrip) ; son annonce lecteur d'écran y est aussi. -->
    <div class="status-zone" data-tauri-drag-region></div>

    <!-- Mise à jour : visible seulement quand une nouvelle version est disponible -->
    <UpdateBadge />

    <!-- Utilitaires -->
    <div class="utils-zone">
      <div class="v-sep" aria-hidden="true"></div>
      <Button
        variant="ghost"
        class="util-btn"
        onclick={handleRefresh}
        disabled={sessionBusy}
        title={sessionBusy ? "Indisponible pendant un encodage ou une extraction" : withShortcut("Vider la session", "clear-session")}
        aria-label="Vider la session"
      >
        <ListX class="ico" aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        class="util-btn"
        onclick={() => window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: "command-palette" }))}
        title={withShortcut("Palette de commandes", "command-palette")}
        aria-label="Palette de commandes"
      >
        <Command class="ico" aria-hidden="true" />
      </Button>
    </div>
    <WindowControls />
  </header>
</div>

<style>
  /* ── Conteneur global ────────────────────────────────────────────────────── */
  .topbar-root {
    flex-shrink: 0;
    background: var(--chrome-bg);
    user-select: none;
  }

  /* ── Rangée 1 ────────────────────────────────────────────────────────────── */
  .row-top {
    display: flex;
    align-items: center;
    height: var(--titlebar-h);
    padding: 0 0 0 12px;
    gap: 8px;
  }

  /* Logo */
  .logo-zone {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }
  .logo-icon {
    display: block;
    width: 16px;
    height: 16px;
    flex-shrink: 0;
    pointer-events: none; /* le glisser de fenêtre passe par la zone parente */
    user-select: none;
  }
  .logo-name {
    font-size: var(--fs-md);
    font-weight: 600;
    letter-spacing: -0.025em;
    color: var(--color-text);
    line-height: 1;
  }
  .logo-version {
    font-size: var(--fs-2xs);
    font-variant-numeric: tabular-nums;
    color: var(--color-subtext2);
    line-height: 1;
  }
  /* Zone de déplacement */
  .status-zone {
    flex: 1;
    align-self: stretch;
    min-width: 24px; /* reste toujours une zone de déplacement */
    display: flex;
    align-items: center;
    justify-content: flex-end;
  }
  /* Utilitaires */
  .utils-zone {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }
  .v-sep {
    width: 1px;
    height: 14px;
    background: var(--color-border);
    margin: 0 4px;
    flex-shrink: 0;
  }
  .utils-zone { margin-right: 6px; }
  /* Boutons-icônes de la barre de titre : <Button ghost> carré de 28 px (même hauteur que les titres de menu), voile au survol. */
  .utils-zone :global(.btn.util-btn) {
    width: 28px;
    min-height: 28px;
    height: 28px;
    padding: 0;
    color: var(--color-subtext);
  }
  .utils-zone :global(.btn.util-btn:hover:not(:disabled)) { color: var(--color-text); }
</style>