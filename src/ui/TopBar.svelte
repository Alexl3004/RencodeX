<script lang="ts">
  import { onMount } from "svelte";
  import { withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import WindowControls from "./WindowControls.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { about } from "#lib/stores/app/about.svelte";
  import { summarizeGlobalStatus } from "#lib/stores/encoding/globalStatus";
  import { useRunningTasks } from "#lib/stores/encoding/useRunningTasks.svelte";
  import TasksPopover from "./TasksPopover.svelte";
  import MenuBar from "./MenuBar.svelte";
  import LogsButton from "./LogsButton.svelte";
  import UpdateBadge from "./UpdateBadge.svelte";
  import { RefreshCw, Keyboard } from "@lucide/svelte";

  // ── Refresh ───────────────────────────────────────────────────────────────
  // « Vider la session » entre dans l'historique commun (Ctrl+Z / Ctrl+Maj+Z) : annulable par le
  // bouton de la notification tant que rien d'autre n'a changé, puis par le raccourci.
  // Bloqué pendant un encodage / une extraction (même garde que le raccourci et le menu contextuel).
  const sessionBusy = $derived(encoder.encoding || encoder.extractingSubs);

  async function handleRefresh() {
    if (sessionBusy) return;
    const count = encoder.files.length;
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

  // ── Métriques ─────────────────────────────────────────────────────────────
  let globalStatus = $derived(summarizeGlobalStatus({
    files: encoder.files,
    encoding: encoder.encoding,
    paused: encoder.paused || encoder.extractPaused,
    extracting: encoder.extractingSubs,
    percent: encoder.progress?.percent ?? null,
  }));
  let statusKind  = $derived(globalStatus.kind);
  let statusLabel = $derived(globalStatus.label);

  // Tâches de fond : quand la pastille est visible et qu'une tâche tourne, un clic ouvre le détail
  // (sur tous les onglets). Le badge lui-même ne change pas : même texte, même rendu.
  const running = useRunningTasks();
  let pillVisible = $derived(statusKind !== "ready" && statusKind !== "idle");

  onMount(() => { void about.init(); });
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

    <!-- Zone de drag + status -->
    <div class="status-zone" aria-live="polite" aria-atomic="true" data-tauri-drag-region>
      <!-- « Prêt » / « Inactif » sont déjà dits par la ligne « Fichiers N » et le filtre : la pastille ne s'affiche que
           pour un état actif (encodage, pause, erreur, terminé). La zone aria-live reste, donc le passage
           à un état actif est toujours annoncé. -->
      {#if pillVisible && running.tasks.length > 0}
        <TasksPopover tasks={running.tasks} label={statusLabel} placement="bottom-end" triggerClass="status-pill status-pill--btn status-pill--{statusKind}">
          <span class="status-dot" aria-hidden="true"></span>
          {statusLabel}
        </TasksPopover>
      {:else if pillVisible}
        <span class="status-pill status-pill--{statusKind}" data-tauri-drag-region>
          <span class="status-dot" aria-hidden="true"></span>
          {statusLabel}
        </span>
      {/if}
    </div>

    <!-- Mise à jour : visible seulement quand une nouvelle version est disponible -->
    <UpdateBadge />

    <!-- Logs : bouton à badge d'alertes, toujours visible -->
    <LogsButton />

    <!-- Utilitaires -->
    <div class="utils-zone">
      <div class="v-sep" aria-hidden="true"></div>
      <button
        type="button"
        onclick={handleRefresh}
        class="util-btn"
        disabled={sessionBusy}
        title={sessionBusy ? "Indisponible pendant un encodage ou une extraction" : withShortcut("Vider la session", "clear-session")}
        aria-label="Vider la session"
      >
        <RefreshCw class="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        onclick={() => window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: "command-palette" }))}
        class="util-btn"
        title={withShortcut("Palette de commandes", "command-palette")}
        aria-label="Palette de commandes"
      >
        <Keyboard class="w-3.5 h-3.5" aria-hidden="true" />
      </button>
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
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
    line-height: 1;
  }
  /* Status */
  .status-zone {
    flex: 1;
    align-self: stretch;
    min-width: 24px; /* reste toujours une zone de déplacement */
    display: flex;
    align-items: center;
    justify-content: flex-end;
  }
  .status-zone :global(.status-pill) {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 10px;
    border-radius: var(--radius-full);
    border: 1px solid transparent;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    letter-spacing: 0.02em;
    white-space: nowrap;
    line-height: 1;
  }
  .status-zone :global(.status-pill--encoding) {
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 28%, var(--color-border));
    color: var(--color-accent);
  }
  .status-zone :global(.status-pill--done) {
    background: color-mix(in srgb, var(--color-success) 10%, transparent);
    border-color: color-mix(in srgb, var(--color-success) 28%, var(--color-border));
    color: var(--color-success);
  }
  .status-zone :global(.status-pill--ready) {
    background: var(--color-surface);
    border-color: var(--color-border);
    color: var(--color-subtext);
  }
  .status-zone :global(.status-pill--paused) {
    background: color-mix(in srgb, var(--color-warning) 10%, transparent);
    border-color: color-mix(in srgb, var(--color-warning) 30%, var(--color-border));
    color: var(--color-warning);
  }
  .status-zone :global(.status-pill--error) {
    background: color-mix(in srgb, var(--color-danger) 10%, transparent);
    border-color: color-mix(in srgb, var(--color-danger) 28%, var(--color-border));
    color: var(--color-danger);
  }
  .status-zone :global(.status-pill--idle) {
    color: var(--color-subtext2);
  }
  /* Déclencheur du popover : un bouton qui ressemble à la pastille. */
  /* Même rendu que le badge statique : on neutralise seulement les styles par défaut d'un <button>. */
  .status-zone :global(.status-pill--btn) { appearance: none; margin: 0; text-transform: none; }
  .status-zone :global(.status-pill--btn:hover), .status-zone :global(.status-pill--btn[data-state="open"]) { filter: brightness(1.15); }
  .status-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: currentColor;
    flex-shrink: 0;
    opacity: 0.7;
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
  .util-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-xs);
    border: 1px solid transparent;
    background: transparent;
    color: var(--color-subtext);
    transition: background calc(0.1s * var(--motion-scale, 1)), border-color calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
  }
  .util-btn:hover {
    background: var(--color-panel2);
    border-color: var(--color-border);
    color: var(--color-text);
  }
  .util-btn:active { transform: translateY(1px); }
  .util-btn:disabled { opacity: 0.38; cursor: not-allowed; transform: none; }

  .util-btn--on {
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 28%, var(--color-border));
    color: var(--color-accent);
  }
</style>