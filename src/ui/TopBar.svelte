<script lang="ts">
  import { onMount } from "svelte";
  import { withShortcut } from "$lib/stores/prefs/shortcuts.store.svelte";
  import { theme } from "$lib/stores/appearance/theme.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { restoreTab, readSavedTab, saveTab } from "$lib/stores/app/activeTab";
  import { toasts } from "$lib/stores/app/toasts.svelte";
  import { about } from "$lib/stores/app/about.svelte";
  import { summarizeGlobalStatus } from "$lib/stores/encoding/globalStatus";
  import {
    Sun, Moon, SlidersHorizontal, Tags,
    Terminal , RefreshCw, Cpu, ChartColumnDecreasing, Home, Settings, Keyboard,
  } from "@lucide/svelte";

  let showShortcuts = $state(false);
  export { activeTab, TABS, showShortcuts };
  // ── Onglets ───────────────────────────────────────────────────────────────
  type TabId = "home" | "encoding" | "renaming" | "stats" | "logs" | "settings";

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

  // Expose activeTab et TABS pour que +page.svelte pilote la sidebar
  export { activeTab, TABS };

  // ── Refresh ───────────────────────────────────────────────────────────────
  // Dernier « Vider la session » annulable : bouton « Annuler » du toast OU raccourci (Ctrl+Z).
  // Gardé tant que la liste reste vide : dès qu'un fichier est ajouté, il n'est plus restaurable.
  type ClearedSession = { snap: ReturnType<typeof encoder.snapshotSession>; prevDir: string };
  let lastCleared: ClearedSession | null = null;

  function undoClear() {
    const c = lastCleared;
    if (!c) return;
    lastCleared = null;
    encoder.restoreSnapshot(c.snap);
    encoder.outputDir = c.prevDir;
  }

  $effect(() => {
    if (encoder.files.length > 0) lastCleared = null;
  });

  async function handleRefresh() {
    const count = encoder.files.length;
    // Pas d'annulation possible en plein encodage : les fichiers en cours ne se « restaurent » pas.
    const snap = count > 0 && !encoder.encoding ? encoder.snapshotSession() : null;
    const prevDir = encoder.outputDir;
    encoder.clearSession();
    try {
      await encoder.resetOutputDirToDefault();
    } catch { /* silently ignore */ }
    if (snap) {
      lastCleared = { snap, prevDir };
      toasts.info(
        `Session vidée — ${count} fichier${count > 1 ? "s" : ""} retiré${count > 1 ? "s" : ""}`,
        {
          duration: 8000,
          action: { label: "Annuler", onClick: undoClear },
        },
      );
    }
  }

  // Raccourcis « Vider la session » / « Annuler » (configurables) : dispatchés par ShortcutManager.
  onMount(() => {
    const onClear = () => { handleRefresh(); };
    const onUndo = (e: Event) => {
      const detail = (e as CustomEvent<{ handled: boolean }>).detail;
      if (!lastCleared || encoder.files.length > 0) return;
      undoClear();
      if (detail) detail.handled = true;
    };
    window.addEventListener("shortcut:clear-session", onClear);
    window.addEventListener("shortcut:undo-clear-session", onUndo);
    return () => {
      window.removeEventListener("shortcut:clear-session", onClear);
      window.removeEventListener("shortcut:undo-clear-session", onUndo);
    };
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

  onMount(() => { void about.init(); });
</script>

<!-- ═══════════════════════════════════════════════════════════════════════ -->
<div class="topbar-root">
  <!-- ── Rangée 1 : identité + status + utilitaires ──────────────────────── -->
  <header class="row-top">
    <!-- Logo -->
    <div class="logo-zone">
      <div class="logo-icon" aria-hidden="true">
        <Cpu class="w-[14px] h-[14px]" />
      </div>
      <span class="logo-name">RenCodeX</span>
      {#if about.version}<span class="logo-version" title="Version installée">v{about.version}</span>{/if}
      <span class="logo-badge">H.265 · NVENC</span>
    </div>

    <!-- Status -->
    <div class="status-zone" aria-live="polite" aria-atomic="true">
      <span class="status-pill status-pill--{statusKind}">
        <span class="status-dot {statusKind === 'encoding' ? 'dot-pulse' : ''}" aria-hidden="true"></span>
        {statusLabel}
      </span>
    </div>

    <!-- Utilitaires -->
    <div class="utils-zone">
      <div class="v-sep" aria-hidden="true"></div>
      <button
        type="button"
        onclick={handleRefresh}
        class="util-btn"
        title={withShortcut("Vider la session", "clear-session")}
        aria-label="Vider la session"
      >
        <RefreshCw class="w-[14px] h-[14px]" aria-hidden="true" />
      </button>
      <button
        type="button"
        onclick={() => window.dispatchEvent(new CustomEvent("shortcut:toggle-modal"))}
        class="util-btn"
        title={withShortcut("Raccourcis clavier", "toggle-modal")}
        aria-label="Raccourcis clavier"
      >
        <Keyboard class="w-[14px] h-[14px]" aria-hidden="true" />
      </button>
      <div class="v-sep" aria-hidden="true"></div>
      <div class="v-sep" aria-hidden="true"></div>
      <button
        type="button"
        onclick={() => theme.toggle()}
        class="util-btn"
        aria-label={theme.dark ? "Mode clair" : "Mode sombre"}
        title={theme.dark ? "Passer en mode clair" : "Passer en mode sombre"}
      >
        {#if theme.dark}
          <Sun  class="w-[14px] h-[14px]" aria-hidden="true" />
        {:else}
          <Moon class="w-[14px] h-[14px]" aria-hidden="true" />
        {/if}
      </button>
    </div>
  </header>
</div>

<style>
  /* ── Conteneur global ────────────────────────────────────────────────────── */
  .topbar-root {
    flex-shrink: 0;
    background: var(--color-panel);
    border-bottom: 1px solid var(--color-border);
    user-select: none;
  }

  /* ── Rangée 1 ────────────────────────────────────────────────────────────── */
  .row-top {
    display: flex;
    align-items: center;
    height: 40px;
    padding: 0 12px;
    gap: 10px;
    border-bottom: 1px solid var(--color-border);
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
  .logo-badge {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    letter-spacing: 0.06em;
    padding: 2px 7px;
    border-radius: var(--radius-full);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    color: var(--color-subtext2);
    line-height: 1.6;
    white-space: nowrap;
  }

  /* Status */
  .status-zone {
    flex: 1;
    display: flex;
    justify-content: center;
  }
  .status-pill {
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
  .status-pill--encoding {
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 28%, var(--color-border));
    color: var(--color-accent);
  }
  .status-pill--done {
    background: color-mix(in srgb, var(--color-success) 10%, transparent);
    border-color: color-mix(in srgb, var(--color-success) 28%, var(--color-border));
    color: var(--color-success);
  }
  .status-pill--ready {
    background: var(--color-surface);
    border-color: var(--color-border);
    color: var(--color-subtext);
  }
  .status-pill--paused {
    background: color-mix(in srgb, var(--color-warning) 10%, transparent);
    border-color: color-mix(in srgb, var(--color-warning) 30%, var(--color-border));
    color: var(--color-warning);
  }
  .status-pill--error {
    background: color-mix(in srgb, var(--color-danger) 10%, transparent);
    border-color: color-mix(in srgb, var(--color-danger) 28%, var(--color-border));
    color: var(--color-danger);
  }
  .status-pill--idle {
    color: var(--color-subtext2);
  }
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

  .nav-tab:focus-visible,
  .util-btn:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }

  @media (prefers-reduced-motion: reduce) {
    :global(html:not([data-motion-os="always"])) .dot-pulse { animation: none; }
  }
</style>