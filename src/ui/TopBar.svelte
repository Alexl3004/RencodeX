<script lang="ts">
  import { onMount } from "svelte";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { shortcutLabel, withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { sectionLabel, spaceOf } from "#lib/stores/app/spacesModel";
  import WindowControls from "./WindowControls.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { clearConfirm } from "#lib/stores/app/clearConfirm.svelte";
  import { about } from "#lib/stores/app/about.svelte";
  import MenuBar from "./MenuBar.svelte";
  import UpdateBadge from "./UpdateBadge.svelte";
  import { ListX, Search } from "@lucide/svelte";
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

  // Fil d'Ariane : « File d'attente » sur l'Accueil (Logs flotte par-dessus), sinon « Espace › Section ».
  const crumb = $derived.by(() => {
    const id = windows.current?.id;
    const sp = spaceOf(id);
    return sp && id ? `${sp.label} › ${sectionLabel(id) ?? ""}` : "File d'attente";
  });
  const paletteKey = $derived(shortcutLabel("command-palette"));
  function openPalette() {
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: "command-palette" }));
  }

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
    <!-- Logo + fil d'Ariane (version dans l'infobulle) -->
    <div class="logo-zone" data-tauri-drag-region title={about.version ? `RenCodeX v${about.version}` : "RenCodeX"}>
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
      <span class="crumb-sep" aria-hidden="true" data-tauri-drag-region>/</span>
      <span class="crumb" data-tauri-drag-region>{crumb}</span>
    </div>
    <!-- Menus : chaque entrée ouvre une fenêtre d'outil (remplacés par les espaces de travail au lot suivant). -->
    <MenuBar />
    <!-- Zone de déplacement de la fenêtre, avec au centre l'entrée de la palette de commandes (Studio : la recherche
         est l'entrée principale). L'état du lot et Logs sont dans la barre de rendu du bas. -->
    <div class="status-zone" data-tauri-drag-region>
      <Button variant="ghost" class="cmd-field" onclick={openPalette} title={withShortcut("Palette de commandes", "command-palette")} aria-label="Rechercher un fichier, une commande ou un réglage">
        <Search class="ico" aria-hidden="true" />
        <span class="cmd-text">Rechercher un fichier, une commande, un réglage…</span>
        {#if paletteKey}<kbd class="cmd-kbd">{paletteKey}</kbd>{/if}
      </Button>
    </div>
    <!-- Mise à jour : visible seulement quand une nouvelle version est disponible -->
    <UpdateBadge />
    <!-- Utilitaires -->
    <div class="utils-zone">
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
  .crumb-sep { font-size: var(--fs-xs); color: var(--color-subtext2); line-height: 1; }
  .crumb { font-size: var(--fs-xs); color: var(--color-text); line-height: 1; white-space: nowrap; max-width: 260px; overflow: hidden; text-overflow: ellipsis; }
  /* Zone de déplacement */
  .status-zone {
    flex: 1;
    align-self: stretch;
    min-width: 24px; /* reste toujours une zone de déplacement */
    display: flex;
    align-items: center;
    justify-content: center;
  }
  /* Entrée de la palette : a l'allure d'un champ (fond de couche, filet), c'est un bouton qui ouvre la palette existante. */
  .status-zone :global(.btn.cmd-field) {
    width: min(440px, 100%);
    min-height: 0;
    height: 28px;
    justify-content: flex-start;
    gap: var(--sp-4);
    padding: 0 var(--sp-3) 0 var(--sp-4);
    border: 1px solid var(--color-border);
    background-color: var(--color-layer-2);
    font-size: var(--fs-xs);
    font-weight: 400;
    color: var(--color-subtext);
  }
  .status-zone :global(.btn.cmd-field:hover) { color: var(--color-text); }
  .cmd-text { flex: 1 1 0; min-width: 0; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cmd-kbd {
    flex: none; padding: 0 var(--sp-2); border-radius: 3px; border: 1px solid var(--color-border2);
    background: var(--color-layer-1); font-family: inherit; font-size: var(--fs-2xs); line-height: 16px; color: var(--color-subtext);
  }
  /* Utilitaires */
  .utils-zone {
    display: flex;
    align-items: center;
    gap: 2px;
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