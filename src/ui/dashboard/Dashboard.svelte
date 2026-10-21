<script lang="ts">
  import { sidebarCollapsed } from "$lib/stores/app/sidebar.svelte";
  import SidebarToggle from "$components/SidebarToggle.svelte";
  import { stats, type FileRecord } from "$lib/stores/app/stats.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { navMemory } from "$lib/stores/app/nav.svelte";
  import { BarChart3, Subtitles, History, FileVideo } from "@lucide/svelte";
  import { Popover, Portal } from "@skeletonlabs/skeleton-svelte";
  import { Segmented } from "$components/base";
  import { filterByCodec, type CodecFilter } from "$lib/stores/files/encodedFiles";
  import { onMount } from "svelte";

  import EncodageTab from "./EncodageTab.svelte";
  import HistoryTab from "./HistoryTab.svelte";
  import FilesTab from "./FilesTab.svelte";
  import ExtractionTab from "./ExtractionTab.svelte";
  import DashEmpty from "./parts/DashEmpty.svelte";

  onMount(() => {
    stats.init();
  });

  let { onClose }: { onClose?: () => void } = $props();

  // ── Période ─────────────────────────────────────────────────────────────
  // « Tout » = compteurs cumulés exacts du store. 7 j / 30 j = recalcul à partir
  // des sessions (datées) et de l'historique par fichier (`encoded_files`),
  // car les compteurs cumulés n'ont pas de date.
  type Period = "7d" | "30d" | "all";
  const PERIODS: { id: Period; label: string; days: number | null }[] = [
    { id: "7d",  label: "7 jours",  days: 7 },
    { id: "30d", label: "30 jours", days: 30 },
    { id: "all", label: "Tout",     days: null },
  ];
  let period = $state<Period>(navMemory.dashboardPeriod as Period);
  $effect(() => { navMemory.dashboardPeriod = period; });

  // ── Codec ───────────────────────────────────────────────────────────────
  // Les cumuls (gain moyen, records) mélangent H.265 et H.264 : leur gain n'est pas comparable.
  // Choisir un codec recalcule tout à partir de l'historique par fichier (`encoded_files`) et des
  // sessions de ce codec ; les fichiers en copie n'appartiennent à aucun codec et sont exclus.
  let codec = $state<CodecFilter>("all");
  const CODECS: { id: CodecFilter; label: string }[] = [
    { id: "all",  label: "Tous" },
    { id: "hevc", label: "H.265" },
    { id: "h264", label: "H.264" },
  ];
  let codecFiltered = $derived(codec !== "all");

  // `periodFiltered` : seule la période concerne l'extraction (le codec ne s'applique qu'à l'encodage).
  let periodFiltered = $derived(period !== "all");
  let isFiltered = $derived(periodFiltered || codecFiltered);
  let periodLabel = $derived(PERIODS.find((p) => p.id === period)?.label ?? "");
  let codecLabel  = $derived(CODECS.find((c) => c.id === codec)?.label ?? "");
  /** Libellé du filtre actif pour les messages « aucune donnée ». */
  let filterLabel = $derived(
    [period !== "all" ? `les ${periodLabel.toLowerCase()} écoulés` : "", codecFiltered ? `en ${codecLabel}` : ""]
      .filter(Boolean).join(" · "),
  );
  let cutoff = $derived.by(() => {
    const days = PERIODS.find((p) => p.id === period)?.days;
    return days ? Date.now() - days * 86_400_000 : null;
  });
  const inPeriod = (iso: string) => cutoff === null || new Date(iso).getTime() >= cutoff;

  // Données filtrées
  let encodeSessions  = $derived(
    stats.encodeSessions.filter(
      (s) => inPeriod(s.date) && (!codecFiltered || (s.video_codec ?? "hevc") === codec),
    ),
  );
  let extractSessions = $derived(stats.extractSessions.filter((s) => inPeriod(s.date)));
  let periodRows = $derived(
    isFiltered
      ? filterByCodec(stats.encodedFiles, codec).filter((r) => r.original_mb > 0 && inPeriod(r.encoded_at))
      : stats.encodedFiles,
  );

  // Agrégats d'encodage de la période (uniquement utilisés si isFiltered)
  let agg = $derived.by(() => {
    const rows = periodRows.filter((r) => r.original_mb > 0);
    const n = rows.length;
    let orig = 0, enc = 0, ratioSum = 0;
    let heaviest: FileRecord | null = null;
    let best: FileRecord | null = null;
    for (const r of rows) {
      orig += r.original_mb;
      enc += r.encoded_mb;
      ratioSum += r.ratio_pct;
      const rec: FileRecord = {
        name: r.name, original_mb: r.original_mb, encoded_mb: r.encoded_mb, ratio_pct: r.ratio_pct,
      };
      if (!heaviest || r.original_mb > heaviest.original_mb) heaviest = rec;
      if (!best || r.ratio_pct > best.ratio_pct) best = rec;
    }
    const secs = encodeSessions.reduce((a, s) => a + s.encode_secs, 0);
    return { n, orig, enc, ratioSum, secs, heaviest, best };
  });

  let totalFiles      = $derived(isFiltered ? agg.n : stats.totalFiles);
  let totalLaunched   = $derived(isFiltered ? agg.n : stats.totalLaunched);
  let totalOriginalMb = $derived(isFiltered ? agg.orig : stats.totalOriginalMb);
  let totalEncodedMb  = $derived(isFiltered ? agg.enc : stats.totalEncodedMb);
  let totalSavedMb    = $derived(Math.max(0, totalOriginalMb - totalEncodedMb));
  let avgInputMb      = $derived(isFiltered ? (agg.n ? agg.orig / agg.n : 0) : stats.avgInputMb);
  let avgOutputMb     = $derived(isFiltered ? (agg.n ? agg.enc / agg.n : 0) : stats.avgOutputMb);
  let avgRatioPct     = $derived(isFiltered ? (agg.n ? agg.ratioSum / agg.n : 0) : stats.avgRatioPct);
  let totalSecs       = $derived(isFiltered ? agg.secs : stats.totalSecs);
  let avgSecs         = $derived(isFiltered ? (agg.n ? agg.secs / agg.n : 0) : stats.avgSecs);
  let recordHeaviest  = $derived(isFiltered ? agg.heaviest : stats.recordHeaviest);
  let recordBestRatio = $derived(isFiltered ? agg.best : stats.recordBestRatio);

  // Extraction
  let totalExtractedFiles  = $derived(
    periodFiltered ? extractSessions.reduce((a, s) => a + s.files, 0) : stats.totalExtractedFiles,
  );
  let totalTracksExtracted = $derived(
    periodFiltered ? extractSessions.reduce((a, s) => a + s.tracks, 0) : stats.totalTracksExtracted,
  );
  let totalExtractLaunched = $derived(periodFiltered ? totalExtractedFiles : stats.totalExtractLaunched);
  let avgTracksPerFile = $derived(
    totalExtractedFiles > 0 ? totalTracksExtracted / totalExtractedFiles : 0,
  );

  let hasData = $derived(totalFiles > 0);
  let lastSession = $derived(encodeSessions.length > 0 ? encodeSessions[0] : null);
  let hasExtractData = $derived(periodFiltered ? extractSessions.length > 0 : totalExtractLaunched > 0);

  // ── Navigation ──────────────────────────────────────────────────────────
  type SectionId = "encodage" | "historique" | "fichiers" | "extraction";
  let activeSection = $state<SectionId>(navMemory.dashboard as SectionId);
  $effect(() => { navMemory.dashboard = activeSection; });

  type SectionDef = { id: SectionId; label: string; icon: any; desc: string };
  type GroupDef   = { label: string; tabs: SectionDef[] };

  const GROUPS: GroupDef[] = [
    {
      label: "Statistiques",
      tabs: [
        { id: "encodage",   label: "Encodage",   icon: BarChart3, desc: "Compression · succès"   },
        { id: "extraction", label: "Extraction", icon: Subtitles, desc: "Sous-titres extraits"   },
      ],
    },
    {
      label: "Sessions",
      tabs: [
        { id: "historique", label: "Historique", icon: History,   desc: "Sessions · records"     },
        { id: "fichiers",   label: "Fichiers",   icon: FileVideo, desc: "Détail · réglages"      },
      ],
    },
  ];
</script>

<div
  class="page-root"
  class:page-root--horizontal={encoder.innerNavLayout === "horizontal"}
>
  <!-- ── Sidebar ──────────────────────────────────────────────────────────── -->
  <aside class="sidebar" class:sidebar--collapsed={sidebarCollapsed(encoder.innerNavLayout)}>
    <div class="sidebar-header">
      <span class="sidebar-title">Dashboard</span>
      <span class="sidebar-sub">Statistiques cumulées</span>
      <SidebarToggle />
    </div>

    <nav class="sidebar-nav" aria-label="Sections">
      {#each GROUPS as group, gi}
        {#if gi > 0}
          <div class="nav-sep" aria-hidden="true"></div>
        {/if}
        <div class="nav-group-label">{group.label}</div>
        {#each group.tabs as sec}
          <button
            type="button"
            class="nav-item {activeSection === sec.id ? 'nav-item--active' : ''}"
            onclick={() => (activeSection = sec.id)}
            aria-label={sec.label}
            title={sidebarCollapsed(encoder.innerNavLayout) ? sec.label : undefined}
            aria-current={activeSection === sec.id ? "page" : undefined}
          >
            <div class="nav-item-icon">
              <sec.icon class="w-3.5 h-3.5" />
            </div>
            <div class="nav-item-text">
              <span class="nav-item-label">{sec.label}</span>
              <span class="nav-item-desc">{sec.desc}</span>
            </div>
            {#if activeSection === sec.id}
              <div class="nav-item-indicator" aria-hidden="true"></div>
            {/if}
          </button>
        {/each}
      {/each}
    </nav>

    <div class="sidebar-footer"></div>
  </aside>

  <!-- ── Content ─────────────────────────────────────────────────────────── -->
  <div class="content-panel">
    <div class="period-bar">
      <span class="period-label">Période</span>
      <Segmented
        label="Période des statistiques"
        options={PERIODS}
        value={period}
        onchange={(id) => (period = id)}
      />
      <span class="period-label">Codec</span>
      <Segmented
        label="Codec des statistiques"
        options={CODECS}
        value={codec}
        onchange={(id) => (codec = id)}
      />
    </div>

    {#if stats.loaded && isFiltered && (
      (activeSection === "extraction" && periodFiltered && !hasExtractData) ||
      (activeSection === "fichiers" && periodRows.length === 0) ||
      ((activeSection === "encodage" || activeSection === "historique") && !hasData)
    )}
      <DashEmpty
        label="Aucune donnée sur cette période"
        sub="Rien n'a été enregistré {filterLabel}. Choisis « Tout » / « Tous » pour voir l'historique complet."
      />
    {:else if activeSection === "encodage"}
      <EncodageTab
        loaded={stats.loaded}
        {hasData}
        {totalSavedMb}
        {totalOriginalMb}
        {totalEncodedMb}
        {avgInputMb}
        {avgOutputMb}
        {avgRatioPct}
        {totalSecs}
        {avgSecs}
        {totalFiles}
        {totalLaunched}
        {encodeSessions}
        showSuccess={!isFiltered}
      />
    {:else if activeSection === "historique"}
      <HistoryTab
        {hasData}
        {lastSession}
        {recordHeaviest}
        {recordBestRatio}
        {encodeSessions}
      />
    {:else if activeSection === "fichiers"}
      <FilesTab loaded={stats.loaded} rows={periodRows} />
    {:else if activeSection === "extraction"}
      <ExtractionTab
        {hasExtractData}
        {totalTracksExtracted}
        {totalExtractedFiles}
        {totalExtractLaunched}
        {avgTracksPerFile}
        {extractSessions}
        showSuccess={!periodFiltered}
      />
    {/if}

    <!-- Réinitialiser les stats -->
    <div class="content-reset-bar">
      <Popover positioning={{ placement: "top-start" }}>
        <Popover.Trigger class="btn btn-secondary btn-sm">
          Réinitialiser les statistiques
        </Popover.Trigger>
        <Portal>
          <Popover.Positioner>
            <Popover.Content
              class="w-56 p-3 rounded-md shadow-menu bg-panel border border-border"
            >
              <Popover.Description
                class="text-meta leading-snug text-text"
              >
                Réinitialiser toutes les statistiques cumulées ?
              </Popover.Description>
              <div class="flex gap-2 mt-3">
                <Popover.CloseTrigger
                  onclick={() => stats.reset()}
                  class="btn btn-danger btn-sm flex-1"
                  >Confirmer</Popover.CloseTrigger
                >
                <Popover.CloseTrigger
                  class="btn btn-secondary btn-sm flex-1"
                  >Annuler</Popover.CloseTrigger
                >
              </div>
            </Popover.Content>
          </Popover.Positioner>
        </Portal>
      </Popover>
    </div>
  </div>
</div>

<style>
  .page-root {
    display: flex;
    height: 100%;
    overflow: hidden;
    background: var(--color-surface);
    container-type: inline-size;
  }

  /* ── Sidebar ── */
  .sidebar {
    width: 200px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    background: var(--color-panel);
    border-right: 1px solid var(--color-border);
    overflow: hidden;
  }
  .sidebar-header {
    padding: 20px 16px 14px;
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
  }
  .sidebar-title {
    display: block;
    font-size: var(--fs-md);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
  }
  .sidebar-sub {
    display: block;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    margin-top: 2px;
  }
  .sidebar-nav {
    flex: 1;
    display: flex;
    flex-direction: column;
    padding: 8px 0;
    gap: 1px;
    overflow-y: auto;
  }
  .nav-item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 14px;
    min-height: 48px;
    width: 100%;
    background: transparent;
    border: none;
    border-left: 2px solid transparent;
    cursor: pointer;
    text-align: left;
    transition:
      background calc(0.12s * var(--motion-scale, 1)),
      border-color calc(0.12s * var(--motion-scale, 1));
  }
  .nav-item:hover {
    background: color-mix(in srgb, var(--color-accent) 6%, transparent);
  }
  .nav-item--active {
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    border-left-color: var(--color-accent);
  }
  .nav-item-icon {
    color: var(--color-subtext);
    flex-shrink: 0;
    display: flex;
    align-items: center;
  }
  .nav-item--active .nav-item-icon {
    color: var(--color-accent);
  }
  .nav-item-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .nav-item-label {
    font-size: var(--fs-xs);
    font-weight: 500;
    color: var(--color-subtext);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .nav-item--active .nav-item-label {
    color: var(--color-text);
  }
  .nav-item-desc {
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .nav-item-indicator {
    position: absolute;
    right: 0;
    top: 50%;
    transform: translateY(-50%);
    width: 3px;
    height: 16px;
    border-radius: 2px 0 0 2px;
    background: var(--color-accent);
  }
  .nav-sep {
    height: 1px;
    background: var(--color-border);
    margin: 6px 14px;
    opacity: 0.6;
  }
  .nav-group-label {
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-subtext2);
    padding: 8px 14px 3px;
  }

  .sidebar-footer {
    padding: 12px 16px;
    border-top: 1px solid var(--color-border);
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  /* ── Content ── */
  .content-panel {
    flex: 1;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
  }
  /* ── Filtre de période ── */
  .period-bar {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    padding: 10px 32px;
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
  }
  .period-label {
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .content-reset-bar {
    margin-top: auto;
    padding: 14px 32px;
    border-top: 1px solid var(--color-border);
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }
  /* ── Layout narrow (petite fenêtre) ── */
  @container (max-width: 380px) {
    .page-root:not(.page-root--horizontal) {
      flex-direction: column-reverse;
    }
    .page-root:not(.page-root--horizontal) .sidebar {
      width: 100%;
      height: auto;
      flex-direction: row;
      align-items: center;
      border-right: none;
      border-top: 1px solid var(--color-border);
      padding: 0 8px;
      flex-shrink: 0;
      overflow-x: auto;
    }
    .page-root:not(.page-root--horizontal) .sidebar-header,
    .page-root:not(.page-root--horizontal) .sidebar-footer {
      display: none;
    }
    .page-root:not(.page-root--horizontal) .sidebar-nav {
      flex-direction: row;
      padding: 0;
      gap: 2px;
      overflow: visible;
      flex: 1;
      justify-content: space-around;
    }
    .page-root:not(.page-root--horizontal) .nav-item {
      flex-direction: column;
      min-height: 44px;
      width: auto;
      flex: 1;
      padding: 6px 4px;
      gap: 3px;
      border-left: none;
      border-top: 2px solid transparent;
      border-radius: 0;
      justify-content: center;
      align-items: center;
    }
    .page-root:not(.page-root--horizontal) .nav-item--active {
      border-left-color: transparent;
      border-top-color: var(--color-accent);
    }
    .page-root:not(.page-root--horizontal) .nav-item-indicator {
      display: none;
    }
    .page-root:not(.page-root--horizontal) .nav-item-text {
      align-items: center;
    }
    .page-root:not(.page-root--horizontal) .nav-item-desc {
      display: none;
    }
    .page-root:not(.page-root--horizontal) .nav-item-label {
      font-size: var(--fs-2xs);
    }
    .page-root:not(.page-root--horizontal) .content-panel {
      flex: 1 1 0;
      min-height: 0;
      overflow-y: auto;
    }
  }

  /* ── Layout horizontal ── */
  .page-root--horizontal {
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }
  .page-root--horizontal .sidebar {
    width: 100%;
    height: auto;
    flex-direction: row;
    align-items: center;
    border-right: none;
    border-bottom: 1px solid var(--color-border);
    padding: 0 12px;
    gap: 0;
    overflow-x: auto;
    overflow-y: visible;
    flex-shrink: 0;
  }
  .page-root--horizontal .sidebar-header {
    display: none;
  }
  .page-root--horizontal .sidebar-nav {
    flex-direction: row;
    padding: 0;
    gap: 2px;
    overflow: visible;
    flex: 1;
    justify-content: center;
  }
  .page-root--horizontal .sidebar-footer {
    display: none;
  }
  .page-root--horizontal .nav-item {
    flex-direction: row;
    min-height: 36px;
    width: auto;
    padding: 6px 14px;
    gap: 6px;
    border-left: none;
    border-bottom: none;
    border-radius: var(--radius-sm);
    white-space: nowrap;
  }
  .page-root--horizontal .nav-item--active {
    border-left-color: transparent;
  }
  .page-root--horizontal .nav-item-indicator {
    display: none;
  }
  .page-root--horizontal .nav-item-text {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 6px;
  }
  .page-root--horizontal .nav-item-desc {
    display: none;
  }
  .page-root--horizontal .content-panel {
    flex: 1 1 0;
    min-height: 0;
    min-width: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
</style>