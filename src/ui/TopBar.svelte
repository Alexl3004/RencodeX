<script lang="ts">
  import { onMount } from "svelte";
  import { withShortcut, type ShortcutId } from "$lib/stores/prefs/shortcuts.store.svelte";
  import Num from "./Num.svelte";
  import WindowControls from "./WindowControls.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { playClearAnimation } from "$lib/motion";
  import { restoreTab, readSavedTab, saveTab } from "$lib/stores/app/activeTab";
  import { about } from "$lib/stores/app/about.svelte";
  import { summarizeGlobalStatus } from "$lib/stores/encoding/globalStatus";
  import { useRunningTasks } from "$lib/stores/encoding/useRunningTasks.svelte";
  import TasksPopover from "./TasksPopover.svelte";
  import {
    SlidersHorizontal, Tags,
    Terminal , RefreshCw, Cpu, ChartColumnDecreasing, Home, Settings, Keyboard,
  } from "@lucide/svelte";

  export { activeTab, TABS };
  // ── Onglets ───────────────────────────────────────────────────────────────
  type TabId = "home" | "encoding" | "renaming" | "stats" | "logs" | "settings";

  // svelte-ignore non_reactive_update (constante, jamais réassignée ; exportée pour ShortcutManager)
  const TABS: { id: TabId; label: string; icon: any; badge?: () => number | null }[] = [
    { id: "home",     label: "Accueil",      icon: Home },
    { id: "encoding", label: "Encodage",     icon: SlidersHorizontal },
    { id: "renaming", label: "Nommage",      icon: Tags },
    { id: "stats",    label: "Statistiques", icon: ChartColumnDecreasing },
    { id: "logs",     label: "Logs",         icon: Terminal ,
      badge: () => (errorCount + warnCount) || null },
    { id: "settings", label: "Paramètres",  icon: Settings },
  ];

  // Onglet restauré depuis le dernier lancement (« home » si absent ou invalide).
  let activeTab = $state<TabId>(restoreTab(readSavedTab(), TABS.map((t) => t.id), "home"));
  $effect(() => { saveTab(activeTab); });

  function setTab(id: TabId) {
    activeTab = id;
  }

  // Infobulle d'un onglet = libellé + raccourci(s) ACTUEL(S) (configurables).
  // Ctrl+N suit la position de l'onglet (même logique que ShortcutManager.gotoTab) ;
  // Logs / Paramètres ont en plus leur raccourci dédié.
  function tabTip(tab: { id: string; label: string }): string {
    const idx = TABS.findIndex((t) => t.id === tab.id);
    const ids: ShortcutId[] = [];
    if (idx >= 0 && idx < 6) ids.push(`goto-tab-${idx + 1}` as ShortcutId);
    if (tab.id === "logs") ids.push("goto-logs");
    if (tab.id === "settings") ids.push("goto-settings");
    return withShortcut(tab.label, ...ids);
  }

  // ── Refresh ───────────────────────────────────────────────────────────────
  // « Vider la session » entre dans l'historique commun (Ctrl+Z / Ctrl+Maj+Z) : annulable par le
  // bouton de la notification tant que rien d'autre n'a changé, puis par le raccourci.
  // Bloqué pendant un encodage / une extraction (même garde que le raccourci et le menu contextuel).
  const sessionBusy = $derived(encoder.encoding || encoder.extractingSubs);

  async function handleRefresh() {
    if (sessionBusy) return;
    // Sortie animée des lignes avant le vidage (sans effet si le tableau n'est pas affiché).
    await playClearAnimation();
    if (sessionBusy) return; // un encodage a démarré pendant l'animation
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
  let errorCount = $derived(encoder.logs.filter(e => e.level === "error").length);
  let warnCount  = $derived(encoder.logs.filter(e => e.level === "warn").length);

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
      <div class="logo-icon" aria-hidden="true" data-tauri-drag-region>
        <Cpu class="w-3.5 h-3.5" />
      </div>
      <span class="logo-name" data-tauri-drag-region>RenCodeX</span>
      {#if about.version}<span class="logo-version" title="Version installée" data-tauri-drag-region>v{about.version}</span>{/if}
    </div>

    <!-- Onglets : l'onglet actif libellé, les autres en icône seule -->
    <div class="tabs" role="tablist" aria-label="Navigation">
      {#each TABS.filter((t) => t.id !== "settings") as tab (tab.id)}
        {@const isActive = activeTab === tab.id}
        {@const badge = tab.badge?.()}
        <button type="button" role="tab" aria-selected={isActive}
          data-tour={tab.id === "home" ? undefined : `tab-${tab.id}`}
          aria-label={tab.label}
          title={!isActive ? tabTip(tab) : undefined}
          class="nav-tab" class:nav-tab--active={isActive}
          onclick={() => setTab(tab.id)}>
          <tab.icon class="nav-icon" aria-hidden="true" />
          {#if isActive}<span class="nav-label">{tab.label}</span>{/if}
          {#if badge}<span class="nav-badge" aria-label="{badge} alertes"><Num value={badge} /></span>{/if}
        </button>
      {/each}
    </div>

    <!-- Zone de drag + status -->
    <div class="status-zone" aria-live="polite" aria-atomic="true" data-tauri-drag-region>
      <!-- « Prêt » / « Inactif » sont déjà dits par la ligne « Fichiers N » et le filtre : la pastille ne s'affiche que
           pour un état actif (encodage, pause, erreur, terminé). La zone aria-live reste, donc le passage
           à un état actif est toujours annoncé. -->
      {#if pillVisible && running.tasks.length > 0}
        <TasksPopover tasks={running.tasks} label={statusLabel} placement="bottom-end" triggerClass="status-pill status-pill--btn status-pill--{statusKind}">
          <span class="status-dot {statusKind === 'encoding' ? 'dot-pulse' : ''}" aria-hidden="true"></span>
          {statusLabel}
        </TasksPopover>
      {:else if pillVisible}
        <span class="status-pill status-pill--{statusKind}" data-tauri-drag-region>
          <span class="status-dot {statusKind === 'encoding' ? 'dot-pulse' : ''}" aria-hidden="true"></span>
          {statusLabel}
        </span>
      {/if}
    </div>

    <!-- Paramètres (épinglé à droite) -->
    <div class="tabs tabs--end" role="tablist" aria-label="Paramètres">
      {#each TABS.filter((t) => t.id === "settings") as tab (tab.id)}
        {@const isActive = activeTab === tab.id}
        <button type="button" role="tab" aria-selected={isActive} data-tour="settings"
          aria-label={tab.label}
          title={!isActive ? tabTip(tab) : undefined}
          class="nav-tab" class:nav-tab--active={isActive}
          onclick={() => setTab(tab.id)}>
          <tab.icon class="nav-icon" aria-hidden="true" />
          {#if isActive}<span class="nav-label">{tab.label}</span>{/if}
        </button>
      {/each}
    </div>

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
    display: flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--color-accent) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 26%, var(--color-border));
    color: var(--color-accent);
    flex-shrink: 0;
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
  .status-zone :global(.status-pill--btn) { appearance: none; margin: 0; text-transform: none; cursor: pointer; }
  .status-zone :global(.status-pill--btn:hover), .status-zone :global(.status-pill--btn[data-state="open"]) { filter: brightness(1.15); }
  .status-zone :global(.status-pill--btn:focus-visible) { outline: 2px solid var(--color-accent); outline-offset: 2px; }
  .status-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: currentColor;
    flex-shrink: 0;
    opacity: 0.7;
  }
  .dot-pulse { animation: pulse 1.8s ease-in-out infinite; }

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
    cursor: pointer;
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

  /* ── Animations ──────────────────────────────────────────────────────────── */
  @keyframes pulse {
    0%, 100% { opacity: 0.7; }
    50%       { opacity: 0.2; }
  }

  /* ── Onglets (dans la barre de titre, façon Explorateur) ─────────────────── */
  /* Tous les éléments de la barre (logo, onglets, statut, utilitaires) partagent la même ligne centrale. */
  .tabs { display: flex; align-items: center; align-self: center; gap: 2px; }
  .tabs--end { margin-left: 4px; }
  .nav-tab {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    min-width: 34px;
    padding: 0 10px;
    justify-content: center;
    border: none;
    border-radius: var(--r-card);
    background: transparent;
    color: var(--color-subtext);
    font-family: inherit;
    font-size: var(--fs-sm);
    cursor: pointer;
    transition: background 100ms var(--ease), color 100ms var(--ease);
  }
  .nav-tab:hover { background: color-mix(in srgb, var(--color-text) 6%, transparent); color: var(--color-text); }
  /* L'onglet actif se fond avec la zone de contenu (#191919), comme l'Explorateur */
  .nav-tab--active,
  .nav-tab--active:hover { background: var(--color-content, var(--color-surface)); color: var(--color-text); }
  :global(.nav-icon) { width: 14px; height: 14px; flex-shrink: 0; }
  .nav-label { font-weight: 500; line-height: 1; white-space: nowrap; }
  .nav-badge {
    position: absolute;
    top: 3px;
    right: 2px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 14px;
    height: 14px;
    padding: 0 3px;
    border-radius: 999px;
    background: var(--color-danger);
    color: var(--color-on-danger);
    font-size: var(--fs-2xs);
    font-weight: 700;
    font-family: var(--font-mono), monospace;
    line-height: 1;
  }

  .nav-tab:focus-visible,
  .util-btn:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }

  @media (prefers-reduced-motion: reduce) {
    :global(html:not([data-motion-os="always"])) .dot-pulse { animation: none; }
  }
</style>