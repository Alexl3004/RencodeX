<script lang="ts">
  import { onMount } from "svelte";
  import { encoder } from "#lib/stores/encoder.svelte";

  // ── Étape 2 : import ShortcutManager ─────────────────────────────────────
  import ShortcutManager from "#components/ShortcutManager.svelte";

  import TopBar from "#components/TopBar.svelte";
  import AppRail from "#components/AppRail.svelte";
  import SpaceView from "#components/SpaceView.svelte";
  import SyncHost from "#components/sync/SyncHost.svelte";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import FicheView from "#components/fiche/FicheView.svelte";
  import { ficheView } from "#lib/stores/app/ficheView.svelte";
  import { spaceOf } from "#lib/stores/app/spacesModel";
  import QueueViews from "#components/QueueViews.svelte";
  import { queueViews } from "#lib/stores/app/queueViews.svelte";
  import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
  import QuickLook from "#components/QuickLook.svelte";
  import FileTable from "#components/FileTable.svelte";
  import InspectorPanel from "#components/inspector/InspectorPanel.svelte";
  import { Splitter } from "#components/base";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { inspectorWidthBounds } from "#lib/inspector/inspectorPrefs";
  import ProgressStrip from "#components/ProgressStrip.svelte";
  import NoticeBar from "#components/NoticeBar.svelte";
  import AppWindow from "#components/AppWindow.svelte";
  import ExtractionDrawer from "#components/extraction/ExtractionDrawer.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { stats } from "#lib/stores/app/stats.svelte";
  import { saveNavMemory } from "#lib/stores/app/nav.svelte";
  import { showMainWindow } from "#lib/window";
  import { startTaskbarSync } from "#lib/taskbar.svelte";
  import { startBackupScheduler } from "#lib/stores/prefs/backup";
  import { ffmpegSetup } from "#lib/stores/app/ffmpegSetup.svelte";
  import { ffmpegAutoUpdate } from "#lib/stores/app/ffmpegAutoUpdate.svelte";
  import FfmpegSetupModal from "#components/modals/FfmpegSetupModal.svelte";
  import OnboardingModal from "#components/modals/OnboardingModal.svelte";
  import ConfigTransferModal from "#components/modals/ConfigTransferModal.svelte";
  import PresetImportModal from "#components/modals/PresetImportModal.svelte";
  import FileSettingsModal from "#components/modals/FileSettingsModal.svelte";
  import LibraryReviewModal from "#components/modals/LibraryReviewModal.svelte";
  import StartReview from "#components/review/StartReview.svelte";
  import EndReview from "#components/review/EndReview.svelte";
  import RunReview from "#components/review/RunReview.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { startRecapUi } from "#lib/stores/encoding/startRecapUi.svelte";
  import ClearConfirmModal from "#components/modals/ClearConfirmModal.svelte";
  import RenameOnlyModal from "#components/modals/RenameOnlyModal.svelte";
  import WorkChooserModal from "#components/modals/WorkChooserModal.svelte";
  import SubtitleFinderModal from "#components/modals/SubtitleFinderModal.svelte";
  import EndActionCountdownModal from "#components/modals/EndActionCountdownModal.svelte";
  import { endAction } from "#lib/stores/encoding/endAction.svelte";
  import { batchSummaryUi } from "#lib/stores/encoding/batchSummaryUi.svelte";
  import TourOverlay from "#components/TourOverlay.svelte";
  import TipCard from "#components/TipCard.svelte";
  import type { TipView } from "#lib/stores/app/tipsModel";
  import { onboarding } from "#lib/stores/app/onboarding.svelte";
  import { createWavePrefetch } from "#lib/sync/wavePrefetch";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import { isEditableTarget, nextZone, type ZoneId } from "#lib/ui/focusZones";
  import { startCalendarSync } from "#lib/stores/app/calendarSync.svelte";
  import { checkForUpdateAtStartup } from "#lib/stores/app/updater.svelte";
  import { getBotConnection } from "#components/setting/bot/botConnection.svelte";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";
  import { openSubtitlesSettings } from "#lib/stores/prefs/opensubtitlesSettings.svelte";

  // Largeur de fenêtre → bornes de l'inspecteur (420 px → 50 % de la fenêtre, défaut 540).
  let viewportWidth = $state(0);
  $effect(() => { inspector.setViewportWidth(viewportWidth); });
  $effect(() => { if (viewportWidth > 0) { queueViews.viewportWidth = viewportWidth; inspectorPanel.viewportWidth = viewportWidth; } });
  let inspectorBounds = $derived(inspectorWidthBounds(inspector.viewportWidth));
  // Fiche détaillée affichée (un calage, le lecteur agrandi ou la revue avant encodage passent devant).
  let ficheShown = $derived(!!ficheView.current && !syncView.current && !startRecapUi.current);
  // Lot en cours : à la place de la file pendant un encodage, comme la revue avant encodage (qui passe devant) ;
  // jamais par-dessus le Studio ou la fiche.
  // Revue de fin de lot : à la place de la file, comme la revue avant encodage (qui passe devant).
  let endShown = $derived(batchSummaryUi.opened && !!encoder.summary && !encoder.encoding && !startRecapUi.current && !syncView.current && !ficheShown);
  let runShown = $derived(renderView.shown && renderView.available && !startRecapUi.current && !syncView.current && !ficheShown);
  /** Un des trois écrans du lot : tête sur toute la largeur, fichiers, puis un panneau à deux onglets (celui de l'écran et l'inspecteur). */
  let lotShown = $derived(!!startRecapUi.current || runShown || endShown);
  let lotInspector = $derived(inspectorPanel.lotTab === "file" && encoder.files.length > 0);
  /** Écran affiché, pour les conseils : un par écran, la première fois qu'il s'ouvre. */
  let tipView = $derived<TipView>(
    startRecapUi.current ? "review"
      : spaceOf(windows.current?.id) || syncView.current || ficheShown ? "other"
      : runShown ? "run"
      : endShown ? "end"
      : "queue",
  );
  /** Nom du repère principal pour les lecteurs d'écran : ce qui occupe vraiment la zone (et non « Accueil » en toutes circonstances). */
  let mainLabel = $derived(
    startRecapUi.current ? "Revue avant encodage"
      : runShown ? (encoder.paused ? "Lot en pause" : "Lot en cours")
      : endShown ? "Synthèse du lot"
      : syncView.current ? "Studio"
      : ficheShown ? "Fiche du fichier"
      : "File d'attente",
  );

  // ── Focus clavier : F6 cycle les zones de l'Accueil ; Échap (hors éditeur / menu / drawer) ramène à la table ──
  const ZONE_SELECTOR: Record<ZoneId, string> = {
    table: ".filetable-slot, .lot-body",
    inspector: 'aside[aria-label="Inspecteur"], .lot-side',
    toolbar: ".sb-run",
  };
  const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';
  /** Zone visible : sur un écran du lot, sa liste et son panneau tiennent la place de la table et de l'inspecteur. */
  const zoneEl = (z: ZoneId) => [...document.querySelectorAll<HTMLElement>(ZONE_SELECTOR[z])].find((el) => el.checkVisibility()) ?? null;
  function zoneOf(t: EventTarget | null): ZoneId | null {
    for (const z of ["table", "inspector", "toolbar"] as const) if (zoneEl(z)?.contains(t as Node)) return z;
    return null;
  }
  function focusZone(z: ZoneId) {
    const root = zoneEl(z);
    const target = z === "inspector"
      ? (root?.querySelector<HTMLElement>('.detail-back, [data-summary-row]') ?? root?.querySelector<HTMLElement>(FOCUSABLE))
      : root?.querySelector<HTMLElement>(FOCUSABLE);
    target?.focus();
  }
  function onZoneKeys(e: KeyboardEvent) {
    // Ces zones sont celles de l'Accueil : suspendues tant qu'une fenêtre d'outil est ouverte (comme les
    // raccourcis de fichier de ShortcutManager). Échap n'agit que depuis l'inspecteur.
    if (windows.anyOpen || e.defaultPrevented) return;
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

  onMount(async () => {
  try {
    await encoder.init();
  } finally {
    showMainWindow(); // fenêtre créée cachée : on l'affiche une fois l'interface prête
  }
  // État du bot Discord suivi dès le démarrage (menu Paramètres › Bot Discord ▸), fenêtre fermée.
  void getBotConnection().init().catch((e) => console.warn("[bot] suivi de l'état impossible :", e));
  // Détection par base distante : lit les réglages et branche la sonde « active ? » avant le premier lot analysé.
  void detectionSettings.init();
  // OpenSubtitles : réglages lus au démarrage (le menu contextuel sait si la recherche est active, fenêtre fermée).
  void openSubtitlesSettings.init();
  void endAction.init(); // action de fin de file : choix du lot et compte à rebours (veille, arrêt)
  checkForUpdateAtStartup(); // propose seulement, n'installe jamais automatiquement
  startBackupScheduler();    // sauvegarde périodique de la configuration (backups/)
  // Installation vierge : l'assistant de premier lancement gère FFmpeg, le dossier de sortie et
  // le préréglage. Sinon, FFmpeg absent ? propose de le localiser ou de le télécharger.
  void onboarding.maybeStart().then((shown) => { if (!shown) ffmpegSetup.check(); });
  setTimeout(() => void ffmpegAutoUpdate.checkAtStartup(), 20_000); // mise à jour FFmpeg ? (log discret ; installe si le réglage l'autorise)
});

  // Au calme (ni encodage, ni extraction, ni analyse, ni Studio) : prépare l'onde des fichiers prêts, pour que le Studio l'affiche aussitôt.
  const wavePrefetch = createWavePrefetch();
  $effect(() => {
    const idle = !encoder.encoding && !syncView.current && !extraction.running && !encoder.extractingSubs && !encoder.analysis.active
      && !encoder.files.some((f) => f.status === "analysing" || f.status === "pending");
    const files = idle
      ? encoder.files.filter((f) => f.status === "ready").map((f) => ({ path: f.path, audioCount: f.streams.filter((s) => s.codec_type === "audio").length }))
      : [];
    wavePrefetch.update({ files, focused: inspector.focusedPath, idle });
  });
  onMount(() => () => wavePrefetch.stop());

  onMount(() => { stats.init(); });
  onMount(() => startCalendarSync()); // animes du calendrier → bot Discord, si ce PC est relié
  onMount(() => startTaskbarSync()); // barre de progression + flash dans la barre des tâches Windows
  // Sous-onglets mémorisés entre deux lancements (relit toutes les clés → suit chaque changement).
  $effect(() => { saveNavMemory(); });
  // Le listener drag & drop tauri://file-drop est géré exclusivement dans
  // FileTable.svelte (qui pilote aussi l'overlay visuel) — pas de double écoute.
</script>

<svelte:window ondragover={(e) => e.preventDefault()} onkeydown={onZoneKeys} bind:innerWidth={viewportWidth} />

<div class="app-shell">
  <!-- TopBar : barre de titre + onglets + status + utils + contrôles fenêtre (une seule ligne) -->
  <TopBar />

  <!--
    ── ShortcutManager ────────────────────────────────────────────────────
    Composant invisible : raccourcis globaux, lit `windows` (ouvrir une fenêtre, suspendre les raccourcis de fichier).
  -->
  <ShortcutManager />

  <!-- Corps : contenu -->
  <div class="body-row">
    <!-- Rail d'icônes (espaces de travail), sur le fond Mica comme la barre de titre. -->
    <AppRail />

    <!-- ── Contenu principal ──────────────────────────────────────────────── -->
    <div class="view-area">
      <!-- Ligne : Accueil | drawer d'extraction (4e colonne, pousse le contenu). Le bandeau de
           progression reste dessous, sur toute la largeur. -->
      <div class="view-row">
      <div class="view-main">

      <!-- Accueil : toujours monté (table, défilement et inspecteur conservés). Les outils s'ouvrent en fenêtres. -->
      <!-- Espace de travail (Studio) : une section ouverte s'affiche ici, à la place de l'Accueil. -->
      <!-- Revue avant encodage : elle remplace la file, donc l'Accueil repasse devant un espace ouvert le temps de la revue. -->
      {#if !startRecapUi.current}<SpaceView />{/if}
      <main class="main-content" class:main-content--hidden={!!spaceOf(windows.current?.id) && !startRecapUi.current} aria-label={mainLabel}>
        <!-- Table (batch) | séparateur | inspecteur (fichier actif). Inspecteur repliable (inspectorPanel). -->
        <div class="workspace" class:workspace--queue={!syncView.current && !lotShown && !ficheShown} class:workspace--lot={lotShown} class:workspace--lot-file={lotShown && lotInspector}>
          <!-- Calage d'une piste (audio, sous-titre) : remplace la colonne centrale (vues + liste, restées montées) ;
               l'inspecteur reste visible à droite, sur le fichier calé. -->
          <!-- Revue en cours : le calage reste monté (réglages non perdus) mais passe derrière la revue. -->
          {#if syncView.current}<div class="sync-slot" class:center--hidden={!!startRecapUi.current}><SyncHost /></div>{/if}
          <!-- Revue avant encodage : remplace la colonne centrale (vues + liste, restées montées), comme le calage. -->
          {#if startRecapUi.current}<StartReview />{/if}
          <!-- Lot en cours : remplace la colonne centrale pendant l'encodage (file restée montée). -->
          {#if runShown}<RunReview />{/if}
          {#if endShown}<EndReview />{/if}
          <!-- Fiche détaillée : remplace la file ET l'inspecteur (restés montés). Un calage ou le lecteur agrandi passent devant. -->
          {#if ficheShown}<div class="sync-slot"><FicheView /></div>{/if}
          <div class="center" class:center--hidden={!!syncView.current || !!startRecapUi.current || runShown || endShown || ficheShown}>
            <!-- Colonne des œuvres : repliable, masquée sur une fenêtre étroite ou file vide. -->
            {#if queueViews.shown && encoder.files.length > 0}<QueueViews />{/if}
            <FileTable />
          </div>
          <!-- Studio (calage, ajout) : il prend toute la zone, l'inspecteur est masqué (resté monté) ; pas avec le lecteur agrandi. -->
          <!-- Inspecteur replié (bouton, Ctrl+I, fenêtre étroite) : masqué mais monté ; la file prend toute la largeur. -->
          <!-- File vide : inspecteur masqué, ses réglages sont dans l'état vide de la liste (EmptyState). -->
          <div class="sync-slot" class:center--hidden={lotShown ? inspectorPanel.collapsed : ficheShown || !inspectorPanel.shown || encoder.files.length === 0 || (!!syncView.current && syncView.current.kind !== "player" && !startRecapUi.current)}>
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
      </main>
      <!-- Aperçu rapide (double-clic sur un fichier) : popover posé sur le fichier. -->
      <QuickLook />
      <TipCard view={tipView} />
      </div>

      <!-- Drawer d'extraction de sous-titres (non modal, colonne du layout) -->
      <ExtractionDrawer />
      </div>

      <!-- Barre d'état du bas (40 px) : toujours visible, texte cliquable + filet de progression de 2 px ;
           les alertes (DockAlerts) et le bouton Logs sont rendus dans sa partie droite. Les commandes
           (Lancer, Pause, Annuler…) sont dans la barre d'état. -->
      <NoticeBar />
      <div class="progress-dock">
        <ProgressStrip onOpenEncoding={() => windows.open({ id: "encoding-presets" })} />
      </div>
    </div>
  </div>
</div>

<!-- Fenêtre d'outil (non modale) : avant les vraies modales, qui restent au-dessus (--z-window < --z-modal). -->
<AppWindow />
<FfmpegSetupModal />
<OnboardingModal />
<ConfigTransferModal />
<PresetImportModal />
<LibraryReviewModal />
<FileSettingsModal />
<ClearConfirmModal />
<RenameOnlyModal />
<WorkChooserModal />
<SubtitleFinderModal />
<EndActionCountdownModal />
<TourOverlay closeAllWindows={() => windows.closeAllWindows()} />

<style>
  .app-shell {
    display: flex;
    flex-direction: column;
    height: 100vh;
    overflow: hidden;
    background: transparent;
  }

  /* ── Corps principal ────────────────────────────────────────────────────── */
  /* Fond Mica (--chrome-bg) posé ici plutôt que sur le rail : il couvre aussi le coin arrondi de .view-area,
     qui sinon restait non peint (transparent) entre le rail et la barre de titre. */
  .body-row {
    display: flex;
    flex: 1 1 0;
    min-height: 0;
    overflow: hidden;
    background: var(--chrome-bg);
  }

  /* ── Zone de contenu ────────────────────────────────────────────────────── */
  /* UN seul plan de contenu (style Explorateur) : fond `content`, filet de 1 px en haut et à gauche,
     seul le coin haut-gauche est arrondi. Barre d'outils, tableau et inspecteur y sont posés sans carte ni gouttière. */
  .view-area {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--color-layer-0, var(--color-surface));
    border-top: 1px solid var(--color-border);
    border-left: 1px solid var(--color-border);
    border-top-left-radius: var(--r-card);
  }

  .view-row { flex: 1 1 0; min-height: 0; min-width: 0; display: flex; flex-direction: row; }
  .view-main { position: relative; flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }

  /* ── Accueil ────────────────────────────────────────────────────────────── */
  /* Accueil masqué pendant qu'un espace est affiché : il reste monté (défilement, sélection, inspecteur conservés). */
  .main-content--hidden { display: none !important; }
  .main-content {
    flex: 1 1 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  /* Ligne table | filet | inspecteur : la table prend le reste, l'inspecteur sa largeur (store).
     Le filet de 1 px est celui du séparateur (voir Splitter) ; l'inspecteur n'a plus de cadre. */
  .workspace {
    flex: 1 1 0;
    min-height: 0;
    min-width: 0;
    display: flex;
    flex-direction: row;
    align-items: stretch;
  }
  .progress-dock {
    display: flex;
    align-items: center;
    box-sizing: border-box;
    height: var(--statusbar-h, 56px); /* barre de rendu : commandes du lot + ligne de texte + barre segmentée */
    flex-shrink: 0;
    border-top: 1px solid var(--color-border);
    background: var(--bar-bg);
  }
  /* Colonne centrale (vues + liste) : transparente pour la mise en page ; masquée (mais montée) pendant un calage. */
  .center { display: contents; }
  .sync-slot { display: contents; }
  .center--hidden { display: none; }
  /* File d'attente : tête sur toute la largeur, puis œuvres | liste | inspecteur en panneaux. Les revues, le calage et la
     fiche gardent la ligne simple ci-dessus. */
  .workspace--queue { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; grid-template-rows: auto minmax(0, 1fr); }
  .workspace--queue :global(.q-head) { grid-column: 1 / -1; grid-row: 1; }
  .workspace--queue :global(.views) { grid-column: 1; grid-row: 2; margin: var(--sp-5) 0 var(--sp-5) var(--sp-5); }
  .workspace--queue :global(.filetable-slot) { grid-column: 2; grid-row: 2; }
  .workspace--queue > .sync-slot > :global(.splitter) { grid-column: 3; grid-row: 2; margin: var(--sp-5) 0 var(--sp-5) calc(-1 * var(--sp-4) - var(--sp-1)); }
  .workspace--queue > .sync-slot > :global(.splitter:not(:hover, :focus-visible, .splitter--drag) .splitter-line) { background: transparent; }
  .workspace--queue > .sync-slot > :global(.inspector-aside) {
    --inspector-bg: var(--color-layer-2); --bar-bg: var(--color-layer-2);
    grid-column: 4; grid-row: 2; height: auto; box-sizing: border-box; margin: var(--sp-5) var(--sp-5) var(--sp-5) 0;
    border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  /* Écrans du lot : tête sur toute la largeur, fichiers, séparateur, panneau. L'inspecteur se pose sous les onglets de LotSide. */
  .workspace--lot { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; grid-template-rows: auto auto minmax(0, 1fr); }
  .workspace--lot > .sync-slot > :global(.splitter) { grid-column: 2; grid-row: 2 / -1; margin: var(--sp-5) 0 var(--sp-5) calc(-1 * var(--sp-4) - var(--sp-1)); }
  .workspace--lot > .sync-slot > :global(.splitter:not(:hover, :focus-visible, .splitter--drag) .splitter-line) { background: transparent; }
  .workspace--lot:not(.workspace--lot-file) > .sync-slot > :global(.inspector-aside) { display: none; }
  .workspace--lot > .sync-slot > :global(.inspector-aside) {
    --inspector-bg: var(--color-layer-2); --bar-bg: var(--color-layer-2);
    grid-column: 3; grid-row: 3; height: auto; box-sizing: border-box; margin: 0 var(--sp-5) var(--sp-5) 0;
    border: 1px solid var(--color-border); border-top: 0; border-radius: 0 0 var(--r-card) var(--r-card);
  }
  /* Le repli est déjà sur la ligne d'onglets. */
  .workspace--lot :global(.ih-collapse) { display: none; }
</style>