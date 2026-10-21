<script lang="ts">
  import { onMount } from "svelte";
  import { encoder } from "$lib/stores/encoder.svelte";

  // ── Étape 2 : import ShortcutManager ─────────────────────────────────────
  import ShortcutManager from "$components/ShortcutManager.svelte";

  import Num from "$components/Num.svelte";
  import TopBar from "$components/TopBar.svelte";
  import FileToolbar from "$components/FileToolbar.svelte";
  import FileTable from "$components/FileTable.svelte";
  import InspectorPanel from "$components/inspector/InspectorPanel.svelte";
  import { Splitter } from "$components/base";
  import { inspector } from "$lib/stores/app/inspector.store.svelte";
  import { inspectorWidthBounds } from "$lib/inspector/inspectorPrefs";
  import FilesSummary from "$components/FilesSummary.svelte";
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
  import { extraction } from "$lib/stores/extraction/extraction.store.svelte";
  import { isEditableTarget, nextZone, type ZoneId } from "$lib/ui/focusZones";
  import { checkForUpdateAtStartup } from "$lib/stores/app/updater.svelte";

  // Largeur de fenêtre → seuils de l'inspecteur (≥ 1200 px : 320–480, défaut 380 ; sinon 280–400, défaut 320).
  let viewportWidth = $state(0);
  $effect(() => { inspector.setViewportWidth(viewportWidth); });
  let inspectorBounds = $derived(inspectorWidthBounds(inspector.viewportWidth));

  // ── Focus clavier : F6 cycle les zones de l'Accueil ; Échap (hors éditeur / menu / drawer) ramène à la table ──
  const ZONE_SELECTOR: Record<ZoneId, string> = {
    table: ".filetable-slot",
    inspector: 'aside[aria-label="Inspecteur"]',
    toolbar: ".fileToolbar-slot",
  };
  const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';
  const zoneEl = (z: ZoneId) => document.querySelector<HTMLElement>(ZONE_SELECTOR[z]);
  function zoneOf(t: EventTarget | null): ZoneId | null {
    for (const z of ["table", "inspector", "toolbar"] as const) if (zoneEl(z)?.contains(t as Node)) return z;
    return null;
  }
  function focusZone(z: ZoneId) {
    const root = zoneEl(z);
    const target = z === "inspector"
      ? (root?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? root?.querySelector<HTMLElement>(FOCUSABLE))
      : root?.querySelector<HTMLElement>(FOCUSABLE);
    target?.focus();
  }
  function onZoneKeys(e: KeyboardEvent) {
    if (activeTab !== "home" || e.defaultPrevented) return;
    if (e.key === "F6" && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      focusZone(nextZone(zoneOf(document.activeElement), e.shiftKey));
    } else if (
      e.key === "Escape" && zoneOf(e.target) === "inspector" && !isEditableTarget(e.target)
      && !extraction.open && !document.querySelector('[role="menu"], [aria-modal="true"]')
    ) {
      focusZone("table"); // sans toucher à la sélection
    }
  }

  let topbar = $state<{ activeTab: string; TABS: any[] } | null>(null);
  let activeTab = $derived(topbar?.activeTab ?? "home");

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

<svelte:window ondragover={(e) => e.preventDefault()} onkeydown={onZoneKeys} bind:innerWidth={viewportWidth} />

<div class="app-shell">
  <!-- TopBar : barre de titre + onglets + status + utils + contrôles fenêtre (une seule ligne) -->
  <TopBar bind:this={topbar} />

  <!--
    ── Étape 2 : ShortcutManager ──────────────────────────────────────────
    Composant invisible. Reçoit la référence topbar pour changer d'onglet.
    Doit être placé APRÈS <TopBar bind:this={topbar} /> pour que topbar
    soit défini dès le premier render.
  -->
  <ShortcutManager {topbar} />

  <!-- Corps : contenu -->
  <div class="body-row">

    <!-- ── Contenu principal ──────────────────────────────────────────────── -->
    <div class="view-area">
      <!-- Ligne : contenu de l'onglet | drawer d'extraction (4e colonne, pousse le contenu). Le bandeau de
           progression reste dessous, sur toute la largeur. -->
      <div class="view-row">
      <div class="view-main">

      {#if activeTab === "home"}
        <div class="main-content" role="tabpanel" aria-label="Accueil">
          <div class="fileToolbar-slot"><FileToolbar /></div>
          <!-- Table (batch) | séparateur | inspecteur (fichier actif). Inspecteur non repliable en v1. -->
          <div class="workspace">
            <section class="filetable-slot">
              <div class="files-head mb-1">
                <span class="section-label">
                  Fichiers
                  {#if encoder.files.length > 0}
                    <span class="text-accent ml-1"><Num value={encoder.files.length} /></span>
                  {/if}
                </span>
                <FilesSummary {activeTab} />
              </div>
              <div class="filetable-wrap"><FileTable /></div>
            </section>
            <Splitter
              bind:value={() => inspector.width, (v) => inspector.setWidth(v)}
              min={inspectorBounds.min}
              max={inspectorBounds.max}
              invert
              label="Largeur de l'inspecteur"
              ondblclick={() => inspector.resetWidth()}
            />
            <InspectorPanel />
          </div>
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
      </div>

      <!-- Drawer d'extraction de sous-titres (non modal, colonne du layout) -->
      <ExtractionDrawer />
      </div>

      <!-- Bandeau de progression : visible sur tous les onglets. Les commandes
           (Encoder, Pause, Annuler…) sont dans la FileToolbar de l'Accueil. -->
      <div class="progress-dock"><ProgressStrip onOpenEncoding={() => { if (topbar) topbar.activeTab = "encoding"; }} /></div>
    </div>
  </div>
</div>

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

  /* ── Zone de contenu ────────────────────────────────────────────────────── */
  .view-area {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--color-content, var(--color-surface));
  }

  .view-row { flex: 1 1 0; min-height: 0; min-width: 0; display: flex; flex-direction: row; }
  .view-main { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }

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
  /* Ligne table | séparateur | inspecteur : la table prend le reste, l'inspecteur sa largeur (store). */
  .workspace {
    flex: 1 1 0;
    min-height: 0;
    min-width: 0;
    display: flex;
    flex-direction: row;
    align-items: stretch;
  }
  /* Ligne « Fichiers N » + résumé de la liste (ex-barre d'état) */
  .files-head {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
    padding: 0 2px;
  }
  .files-head .section-label { flex-shrink: 0; }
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
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    padding-right: 8px; /* respiration avant le séparateur */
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
</style>