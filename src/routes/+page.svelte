<script lang="ts">
  import { withShortcut, type ShortcutId } from "$lib/stores/prefs/shortcuts.store.svelte";
  import { onMount } from "svelte";
  import { encoder } from "$lib/stores/encoder.svelte";

  // ── Étape 2 : import ShortcutManager ─────────────────────────────────────
  import ShortcutManager from "$components/ShortcutManager.svelte";

  import ToastNotif from "$components/ToastNotif.svelte";
  import Num from "$components/Num.svelte";
  import TopBar from "$components/TopBar.svelte";
  import FileToolbar from "$components/FileToolbar.svelte";
  import FileTable from "$components/FileTable.svelte";
  import StatusBar from "$components/StatusBar.svelte";
  import ProgressStrip from "$components/ProgressStrip.svelte";
  import EncodingSettings from "$components/encoding/EncodingSettings.svelte"
  import RenamingSettings from "$components/renaming/RenamingSettings.svelte";
  import Dashboard from "$components/dashboard/Dashboard.svelte";
  import LogConsole from "$components/Log/LogConsole.svelte";
  import ExtractionDrawer from "$components/extraction/ExtractionDrawer.svelte";
  import Settings from "$components/setting/Settings.svelte";
  import { stats } from "$lib/stores/app/stats.svelte";
  import { saveNavMemory } from "$lib/stores/app/nav.svelte";
  import { showMainWindow } from "$lib/window";
  import { startBackupScheduler } from "$lib/stores/prefs/backup";
  import { ffmpegSetup } from "$lib/stores/app/ffmpegSetup.svelte";
  import FfmpegSetupModal from "$components/modals/FfmpegSetupModal.svelte";
  import OnboardingModal from "$components/modals/OnboardingModal.svelte";
  import VerifyReportModal from "$components/modals/VerifyReportModal.svelte";
  import { verifyReportUi } from "$lib/stores/encoding/verifyReportUi.svelte";
  import BatchSummaryModal from "$components/modals/BatchSummaryModal.svelte";
  import { batchSummaryUi } from "$lib/stores/encoding/batchSummaryUi.svelte";
  import TourOverlay from "$components/TourOverlay.svelte";
  import { onboarding } from "$lib/stores/app/onboarding.svelte";
  import { checkForUpdateAtStartup } from "$lib/stores/app/updater.svelte";

  let topbar = $state<{ activeTab: string; TABS: any[] } | null>(null);
  let activeTab = $derived(topbar?.activeTab ?? "home");
  let TABS      = $derived(topbar?.TABS ?? []);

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

  onMount(async () => {
  try {
    await encoder.init();
  } finally {
    showMainWindow(); // fenêtre créée cachée : on l'affiche une fois l'interface prête
  }
  checkForUpdateAtStartup(); // propose seulement, n'installe jamais automatiquement
  startBackupScheduler();    // sauvegarde périodique de la configuration (backups/)
  // Installation vierge : l'assistant de premier lancement gère FFmpeg, le dossier de sortie et
  // le préréglage. Sinon, FFmpeg absent ? propose de le localiser ou de le télécharger.
  void onboarding.maybeStart().then((shown) => { if (!shown) ffmpegSetup.check(); });
  setTimeout(() => void ffmpegSetup.checkUpdate(true), 20_000); // mise à jour FFmpeg ? (log discret)
});

  onMount(() => { stats.init(); });
  // Sous-onglets mémorisés entre deux lancements (relit toutes les clés → suit chaque changement).
  $effect(() => { saveNavMemory(); });
  // Le listener drag & drop tauri://file-drop est géré exclusivement dans
  // FileTable.svelte (qui pilote aussi l'overlay visuel) — pas de double écoute.
</script>

<svelte:window ondragover={(e) => e.preventDefault()} />

<div class="app-shell">
  <!-- TopBar : ligne unique logo + status + utils -->
  <TopBar bind:this={topbar} />

  <!--
    ── Étape 2 : ShortcutManager ──────────────────────────────────────────
    Composant invisible. Reçoit la référence topbar pour changer d'onglet.
    Doit être placé APRÈS <TopBar bind:this={topbar} /> pour que topbar
    soit défini dès le premier render.
  -->
  <ShortcutManager {topbar} />

  <!-- Navbar horizontale (conditionnelle) -->
  {#if encoder.navLayout === "horizontal"}
  <div class="topnav" role="tablist" aria-label="Navigation">

    <!-- Accueil — épinglé à gauche -->
    {#each TABS.filter(t => t.id === "home") as tab}
      {@const isActive = activeTab === tab.id}
      <button type="button" role="tab" aria-selected={isActive}
        aria-label={tab.label}
        title={!isActive ? tabTip(tab) : undefined}
        class="side-tab" class:side-tab--active={isActive}
        onclick={() => { if (topbar) topbar.activeTab = tab.id; }}>
        <div style="position:relative;display:flex;">
          <tab.icon class="side-icon" aria-hidden="true" />
        </div>
        {#if isActive}<span class="top-label">{tab.label}</span>{/if}
      </button>
    {/each}

    <!-- Séparateur vertical -->
    <div class="top-sep" aria-hidden="true"></div>

    <!-- Onglets centraux -->
    <div class="topnav-middle">
      {#each TABS.filter(t => t.id !== "home" && t.id !== "settings") as tab}
        {@const isActive = activeTab === tab.id}
        {@const badge = tab.badge?.()}
        <button type="button" role="tab" aria-selected={isActive} data-tour={`tab-${tab.id}`}
          aria-label={tab.label}
          title={!isActive ? tabTip(tab) : undefined}
          class="side-tab" class:side-tab--active={isActive}
          onclick={() => { if (topbar) topbar.activeTab = tab.id; }}>
          <div style="position:relative;display:flex;">
            <tab.icon class="side-icon" aria-hidden="true" />
            {#if badge}<span class="side-badge" aria-label="{badge} alertes"><Num value={badge} /></span>{/if}
          </div>
          {#if isActive}<span class="top-label">{tab.label}</span>{/if}
        </button>
      {/each}
    </div>

    <!-- Séparateur vertical -->
    <div class="top-sep" aria-hidden="true"></div>

    <!-- Settings — épinglé à droite -->
    {#each TABS.filter(t => t.id === "settings") as tab}
      {@const isActive = activeTab === tab.id}
      <button type="button" role="tab" aria-selected={isActive} data-tour="settings"
        aria-label={tab.label}
        title={!isActive ? tabTip(tab) : undefined}
        class="side-tab" class:side-tab--active={isActive}
        onclick={() => { if (topbar) topbar.activeTab = tab.id; }}>
        <div style="position:relative;display:flex;">
          <tab.icon class="side-icon" aria-hidden="true" />
        </div>
        {#if isActive}<span class="top-label">{tab.label}</span>{/if}
      </button>
    {/each}

  </div>
  {/if}

  <!-- Corps : sidebar + contenu -->
  <div class="body-row">

    <!-- ── Sidebar verticale ──────────────────────────────────────────────── -->
    {#if encoder.navLayout === "vertical"}
    <div class="sidebar" role="tablist" aria-label="Navigation">

      <!-- Accueil — épinglé en haut -->
      {#each TABS.filter(t => t.id === "home") as tab}
        {@const isActive = activeTab === tab.id}
        <button type="button" role="tab" aria-selected={isActive}
          aria-label={tab.label} title={!isActive ? tabTip(tab) : undefined}
          class="side-tab" class:side-tab--active={isActive}
          onclick={() => { if (topbar) topbar.activeTab = tab.id; }}>
          <tab.icon class="side-icon" aria-hidden="true" />
          {#if isActive}<span class="side-label">{tab.label}</span>{/if}
        </button>
      {/each}

      <!-- Séparateur -->
      <div class="side-sep"></div>

      <!-- Onglets centraux — poussés vers le centre -->
      <div class="side-middle">
        {#each TABS.filter(t => t.id !== "home" && t.id !== "settings") as tab}
          {@const isActive = activeTab === tab.id}
          {@const badge = tab.badge?.()}
          <button type="button" role="tab" aria-selected={isActive} data-tour={`tab-${tab.id}`}
            aria-label={tab.label} title={!isActive ? tabTip(tab) : undefined}
            class="side-tab" class:side-tab--active={isActive}
            onclick={() => { if (topbar) topbar.activeTab = tab.id; }}>
            <tab.icon class="side-icon" aria-hidden="true" />
            {#if isActive}<span class="side-label">{tab.label}</span>{/if}
            {#if badge}<span class="side-badge" aria-label="{badge} alertes"><Num value={badge} /></span>{/if}
          </button>
        {/each}
      </div>

      <!-- Séparateur -->
      <div class="side-sep"></div>

      <!-- Settings — épinglé en bas -->
      {#each TABS.filter(t => t.id === "settings") as tab}
        {@const isActive = activeTab === tab.id}
        <button type="button" role="tab" aria-selected={isActive} data-tour="settings"
          aria-label={tab.label} title={!isActive ? tabTip(tab) : undefined}
          class="side-tab" class:side-tab--active={isActive}
          onclick={() => { if (topbar) topbar.activeTab = tab.id; }}>
          <tab.icon class="side-icon" aria-hidden="true" />
          {#if isActive}<span class="side-label">{tab.label}</span>{/if}
        </button>
      {/each}

    </div>
    {/if}

    <!-- ── Contenu principal ──────────────────────────────────────────────── -->
    <div class="view-area">

      {#if activeTab === "home"}
        <div class="main-content" role="tabpanel" aria-label="Accueil">
          <div class="fileToolbar-slot"><FileToolbar /></div>
          <section class="filetable-slot">
            <div class="section-label mb-1">
              Fichiers
              {#if encoder.files.length > 0}
                <span class="text-[var(--color-accent)] ml-1"><Num value={encoder.files.length} /></span>
              {/if}
            </div>
            <div class="filetable-wrap"><FileTable /></div>
            <div class="status-pack">
              <StatusBar {activeTab} onOpenEncoding={() => { if (topbar) topbar.activeTab = "encoding"; }} />
            </div>
          </section>
        </div>

      {:else if activeTab === "encoding"}
        <div class="tab-page" role="tabpanel" aria-label="Encodage">
          <EncodingSettings />
        </div>

      {:else if activeTab === "renaming"}
        <div class="tab-page" role="tabpanel" aria-label="Nommage">
          <RenamingSettings onClose={() => {}} />
        </div>

      {:else if activeTab === "stats"}
        <div class="tab-page" role="tabpanel" aria-label="Statistiques">
          <Dashboard />
        </div>

      {:else if activeTab === "logs"}
        <div class="tab-page" role="tabpanel" aria-label="Logs">
          <LogConsole />
        </div>

      {:else if activeTab === "settings"}
        <div class="tab-page" role="tabpanel" aria-label="Paramètres">
          <Settings />
        </div>
      {/if}

      <!-- Bandeau de progression : visible sur tous les onglets. Les commandes
           (Encoder, Pause, Annuler…) sont dans la FileToolbar de l'Accueil. -->
      <div class="progress-dock"><ProgressStrip /></div>

      <!-- Drawer d'extraction de sous-titres (non modal, superposé au contenu) -->
      <ExtractionDrawer />
    </div>
  </div>
</div>

<ToastNotif />
<FfmpegSetupModal />
<OnboardingModal />
{#if batchSummaryUi.opened && encoder.summary && !encoder.encoding}
  <BatchSummaryModal onclose={() => batchSummaryUi.close()} />
{/if}
{#if verifyReportUi.path && encoder.files.find((f) => f.path === verifyReportUi.path)?.result?.verify}
  <VerifyReportModal path={verifyReportUi.path} onclose={() => verifyReportUi.close()} />
{/if}
<TourOverlay goHome={() => { if (topbar) topbar.activeTab = "home"; }} />

<style>
  .app-shell {
    display: flex;
    flex-direction: column;
    height: 100vh;
    overflow: hidden;
    background: transparent;
  }

  /* ── Corps principal ────────────────────────────────────────────────────── */
  .body-row {
    display: flex;
    flex: 1 1 0;
    min-height: 0;
    overflow: hidden;
  }

  /* ── Sidebar ────────────────────────────────────────────────────────────── */
  .sidebar {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 8px 4px;
    width: 56px;
    flex-shrink: 0;
    background: var(--chrome-bg);
  }

  /* Zone centrale qui absorbe l'espace restant et centre ses enfants */
  .side-middle {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    width: 100%;
  }

  .side-sep {
    width: 24px;
    height: 1px;
    background: var(--color-border);
    margin: 4px 0;
    flex-shrink: 0;
    opacity: 0.5;
  }

  .side-tab {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    width: 48px;
    min-height: 44px;
    padding: 8px 4px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    overflow: hidden;
    transition: opacity calc(0.15s * var(--motion-scale, 1)), background calc(0.15s * var(--motion-scale, 1)), color calc(0.15s * var(--motion-scale, 1));
    flex-shrink: 0;
  }
  .side-tab:hover {
    opacity: 0.7;
    background: color-mix(in srgb, var(--color-muted) 12%, transparent);
    color: var(--color-subtext);
  }
  .side-tab--active {
    opacity: 1;
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
  }
  .side-tab--active:hover {
    opacity: 1;
    background: color-mix(in srgb, var(--color-accent) 14%, transparent);
  }

  :global(.side-icon) {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
  }

  .side-label {
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-2xs);
    font-weight: 500;
    line-height: 1;
    text-align: center;
    max-width: 48px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    opacity: 0;
    animation: label-in calc(0.18s * var(--motion-scale, 1)) ease forwards;
  }
  @keyframes badge-pop {
    from { opacity: 0; transform: scale(0.4); }
    to   { opacity: 1; transform: scale(1); }
  }
  @keyframes label-in {
    from { opacity: 0; transform: translateY(3px); }
    to   { opacity: 1; transform: translateY(0); }
  }

  .side-badge {
    animation: badge-pop calc(0.28s * var(--motion-scale, 1)) cubic-bezier(0.34, 1.56, 0.64, 1) backwards;
    position: absolute;
    top: 5px;
    right: 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 14px;
    height: 14px;
    padding: 0 3px;
    border-radius: 999px;
    background: var(--color-danger);
    color: #fff;
    font-size: var(--fs-2xs);
    font-weight: 700;
    font-family: var(--font-mono), monospace;
    line-height: 1;
  }

  /* ── Zone de contenu ────────────────────────────────────────────────────── */
  .view-area {
    position: relative; /* ancre du drawer d'extraction */
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--color-content, var(--color-surface));
    border-top: 1px solid var(--color-border);
    border-left: 1px solid var(--color-border);
    border-top-left-radius: var(--r-card);
  }

  /* ── Onglet Accueil ─────────────────────────────────────────────────────── */
  .main-content {
    flex: 1 1 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px;
    overflow: hidden;
  }
  .fileToolbar-slot  { flex: 0 0 auto; }
  /* Barre d'état sous la FileToolbar */
  .status-pack {
    flex: 0 0 auto;
    display: flex;
    flex-direction: column;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    margin: 6px 0 0 0;
  }
  .progress-dock {
    display: flex;
    align-items: stretch;
    box-sizing: border-box;
    height: 30px;
    flex-shrink: 0;
    border-top: 1px solid var(--color-border);
    background: var(--color-panel);
  }
  .filetable-slot {
    flex: 1 1 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .filetable-wrap {
    flex: 1 1 0;
    min-height: 0;
    overflow: hidden;
  }

  /* ── Pages génériques ───────────────────────────────────────────────────── */
  .tab-page {
    flex: 1 1 0;
    min-height: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    animation: tab-in calc(0.15s * var(--motion-scale, 1)) cubic-bezier(0.22, 1, 0.36, 1);
  }
  @keyframes tab-in {
    from { opacity: 0; transform: translateX(-6px); }
    to   { opacity: 1; transform: translateX(0); }
  }
  @media (prefers-reduced-motion: reduce) {
    :global(html:not([data-motion-os="always"])) .tab-page { animation: none; }
  }
  /* ── Navbar horizontale ─────────────────────────────────────────────────── */
  .topnav {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 4px 8px;
    background: var(--color-panel);
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
    height: 44px;
  }

  /* side-tab en horizontal : icone + label en dessous (comme sidebar) */
  .topnav .side-tab {
    flex-direction: column;
    gap: 3px;
    min-height: 36px;
    width: auto;
    min-width: 44px;
    padding: 4px 10px;
  }

  /* Separateur vertical — miroir du side-sep */
  .top-sep {
    width: 1px;
    height: 20px;
    background: var(--color-border);
    margin: 0 4px;
    flex-shrink: 0;
    opacity: 0.5;
  }

  /* Zone centrale qui pousse settings a droite */
  .topnav-middle {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
  }

  /* Label visible uniquement sur l'onglet actif, animé comme side-label */
  .top-label {
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-2xs);
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    opacity: 0;
    animation: label-in calc(0.18s * var(--motion-scale, 1)) ease forwards;
  }
</style>