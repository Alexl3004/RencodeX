<script lang="ts">
  import {
    TrendingDown,
    HardDrive,
    Clock,
    FileCheck2,
    Timer,
    Download,
  } from "@lucide/svelte";
  import { formatSize } from "$lib/utils";
  import Num from "$components/Num.svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { save } from "@tauri-apps/plugin-dialog";
  import { writeTextFile } from "@tauri-apps/plugin-fs";
  // ── AJOUT ────────────────────────────────────────────────────────────────────
  import CompressionChart from "./CompressionChart.svelte";

  // ── AJOUT : type local aligné sur EncodeSession de models.rs ─────────────────
  type EncodeSession = {
    date: string;
    files: number;
    ratio_pct: number;
    saved_mb: number;
    encode_secs: number;
  };

  let {
    loaded,
    hasData,
    totalSavedMb,
    totalOriginalMb,
    totalEncodedMb,
    avgInputMb,
    avgOutputMb,
    avgRatioPct,
    totalSecs,
    avgSecs,
    totalFiles,
    totalLaunched,
    // ── AJOUT ─────────────────────────────────────────────────────────────────
    encodeSessions,
    showSuccess = true,
  }: {
    loaded: boolean;
    hasData: boolean;
    totalSavedMb: number;
    totalOriginalMb: number;
    totalEncodedMb: number;
    avgInputMb: number;
    avgOutputMb: number;
    avgRatioPct: number;
    totalSecs: number;
    avgSecs: number;
    totalFiles: number;
    totalLaunched: number;
    // ── AJOUT ─────────────────────────────────────────────────────────────────
    encodeSessions: EncodeSession[];
    /** false quand un filtre de période est actif : « lancés » n'est pas daté. */
    showSuccess?: boolean;
  } = $props();

  let successRate = $derived(
    totalLaunched > 0 ? Math.round((totalFiles / totalLaunched) * 100) : 100
  );

  let exportError = $state<string | null>(null);
  let exportSuccess = $state<string | null>(null);

  function formatDuration(secs: number): string {
    if (secs <= 0) return "--";
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = Math.floor(secs % 60);
    if (h > 0) return `${h}h ${m.toString().padStart(2, "0")}m`;
    if (m > 0) return `${m}m ${s.toString().padStart(2, "0")}s`;
    return `${s}s`;
  }

  let barMaxVal = $derived(Math.max(avgInputMb, 0.001));
  let barInH = $derived(Math.round((avgInputMb / barMaxVal) * 120));
  let barOutH = $derived(Math.round((avgOutputMb / barMaxVal) * 120));

  async function exportData(format: "csv" | "json") {
    exportError = null;
    exportSuccess = null;
    try {
      const content = await invoke<string>("export_sessions", { format });
      const today = new Date().toISOString().slice(0, 10);
      const path = await save({
        defaultPath: `rencodeX_sessions_${today}.${format}`,
        filters: [{ name: format.toUpperCase(), extensions: [format] }],
      });
      if (path) {
        await writeTextFile(path, content);
        exportSuccess = `Export ${format.toUpperCase()} enregistré.`;
        setTimeout(() => (exportSuccess = null), 3000);
      }
    } catch (e: unknown) {
      exportError = e instanceof Error ? e.message : String(e);
      setTimeout(() => (exportError = null), 5000);
    }
  }
</script>

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Statistiques d'encodage</h2>
      <p class="section-desc">
        Résultats cumulés de tous les encodages réussis. Les fichiers en erreur
        ou annulés sont exclus des métriques de taille.
      </p>
    </div>

    {#if hasData}
      <div class="export-toolbar">
        <button class="export-btn" onclick={() => exportData("csv")}>
          <Download class="w-3.5 h-3.5" />
          CSV
        </button>
        <button class="export-btn" onclick={() => exportData("json")}>
          <Download class="w-3.5 h-3.5" />
          JSON
        </button>
      </div>
    {/if}
  </header>

  {#if exportSuccess}
    <div class="toast toast--success">{exportSuccess}</div>
  {/if}
  {#if exportError}
    <div class="toast toast--error">Erreur export : {exportError}</div>
  {/if}

  {#if !loaded}
    <div class="empty-state">
      <span class="empty-sub">Chargement…</span>
    </div>
  {:else if !hasData}
    <div class="empty-state">
      <HardDrive class="w-10 h-10" style="color:var(--color-subtext2);" />
      <span class="empty-label">Aucun encodage enregistré</span>
      <span class="empty-sub"
        >Lance un premier encodage pour voir apparaître les statistiques.</span
      >
    </div>
  {:else}
    <!-- Hero row : espace économisé + compression -->
    <div class="hero-row">
      <div class="hero-card hero-card--success">
        <div class="hero-label">
          <TrendingDown class="w-3.5 h-3.5" />
          Espace économisé total
        </div>
        <div class="hero-value">{formatSize(totalSavedMb)}</div>
        <div class="hero-sub">
          {formatSize(totalOriginalMb)} → {formatSize(totalEncodedMb)}
        </div>
      </div>
      <div class="hero-card hero-card--accent">
        <div class="hero-label hero-label--accent">
          <TrendingDown class="w-3.5 h-3.5" />
          Compression moyenne
        </div>
        <div class="hero-value hero-value--accent">
          −{avgRatioPct.toFixed(1)}%
        </div>
        <div class="hero-sub hero-sub--accent">
          {totalFiles} fichier{totalFiles > 1 ? "s" : ""} encodé{totalFiles > 1
            ? "s"
            : ""}
        </div>
      </div>
    </div>

    <!-- Stats grid 6 colonnes -->
    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-icon-row">
          <Clock class="w-4 h-4 stat-icon" />
          <span class="stat-label">Durée totale</span>
        </div>
        <div class="stat-value">{formatDuration(totalSecs)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-icon-row">
          <Timer class="w-4 h-4 stat-icon" />
          <span class="stat-label">Temps moyen / fichier</span>
        </div>
        <div class="stat-value">{formatDuration(avgSecs)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-icon-row">
          <FileCheck2 class="w-4 h-4 stat-icon" />
          <span class="stat-label">Fichiers encodés</span>
        </div>
        <div class="stat-value">
          <Num value={totalFiles} countUp grouping />
          {#if showSuccess && totalLaunched > totalFiles}
            <span class="stat-value-sub">/ <Num value={totalLaunched} countUp grouping /></span>
          {/if}
        </div>
      </div>
      {#if showSuccess}
      <div class="stat-card {successRate < 80 ? 'stat-card--warn' : successRate === 100 ? 'stat-card--ok' : ''}">
        <div class="stat-icon-row">
          <FileCheck2 class="w-4 h-4 stat-icon" />
          <span class="stat-label">Taux de succès</span>
        </div>
        <div class="stat-value {successRate < 80 ? 'stat-value--warn' : 'stat-value--ok'}"><Num value={successRate} suffix="%" countUp /></div>
      </div>
      {/if}
      <div class="stat-card">
        <div class="stat-icon-row">
          <TrendingDown class="w-4 h-4 stat-icon" />
          <span class="stat-label">Taille moy. entrée</span>
        </div>
        <div class="stat-value">{formatSize(avgInputMb)}</div>
      </div>
      <div class="stat-card stat-card--accent">
        <div class="stat-icon-row">
          <TrendingDown class="w-4 h-4" style="color:var(--color-accent);" />
          <span class="stat-label">Taille moy. sortie</span>
        </div>
        <div class="stat-value" style="color:var(--color-accent);">{formatSize(avgOutputMb)}</div>
      </div>
    </div>

    <!-- ── AJOUT : graphique compression 30 jours ─────────────────────────── -->
    <div class="chart-section">
      <CompressionChart sessions={encodeSessions} />
    </div>

    <!-- Bar chart large (entrée vs sortie) -->
    <div class="chart-section">
      <div class="chart-label">
        Taille moyenne par fichier — Entrée vs Sortie
      </div>
      <div class="bar-card">
        <div class="bar-chart-custom">
          <div class="bar-y-axis">
            <span class="bar-y-label">{formatSize(barMaxVal)}</span>
            <span class="bar-y-label">{formatSize(barMaxVal * 0.5)}</span>
            <span class="bar-y-label">0</span>
          </div>
          <div class="bar-columns">
            <div class="bar-col">
              <span class="bar-val">{formatSize(avgInputMb)}</span>
              <div class="bar-track">
                <div
                  class="bar-fill bar-fill--input"
                  style="height:{barInH}px;"
                ></div>
              </div>
              <span class="bar-col-label">Entrée</span>
            </div>
            <div class="bar-col">
              <span class="bar-val bar-val--accent"
                >{formatSize(avgOutputMb)}</span
              >
              <div class="bar-track">
                <div
                  class="bar-fill bar-fill--output"
                  style="height:{barOutH}px;"
                ></div>
              </div>
              <span class="bar-col-label">Sortie</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  {/if}
</section>

<style>
  .content-section {
    padding: 20px 16px;
    width: 100%;
    box-sizing: border-box;
    container-type: inline-size;
  }
  .section-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 28px;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--color-border);
  }
  .section-title {
    font-size: 18px;
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
    margin: 0 0 4px;
  }
  .section-desc {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    line-height: 1.6;
    margin: 0;
  }

  /* Export toolbar */
  .export-toolbar {
    display: flex;
    gap: 6px;
    flex-shrink: 0;
    align-self: center;
  }
  .export-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 10px;
    font-size: var(--fs-xs);
    font-family: var(--font-mono), monospace;
    font-weight: 500;
    color: var(--color-subtext);
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: color calc(0.15s * var(--motion-scale, 1)), border-color calc(0.15s * var(--motion-scale, 1)), background calc(0.15s * var(--motion-scale, 1));
  }
  .export-btn:hover {
    color: var(--color-text);
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 8%, var(--color-panel));
  }

  /* Toast */
  .toast {
    padding: 8px 12px;
    border-radius: var(--radius-sm);
    font-size: var(--fs-sm);
    margin-bottom: 12px;
  }
  .toast--success {
    background: color-mix(in srgb, var(--color-success) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-success) 30%, transparent);
    color: var(--color-success);
  }
  .toast--error {
    background: color-mix(in srgb, var(--color-error) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-error) 30%, transparent);
    color: var(--color-error);
  }

  /* Empty */
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 80px 24px;
    gap: 10px;
    text-align: center;
  }
  .empty-label {
    font-size: var(--fs-lg);
    font-weight: 500;
    color: var(--color-subtext);
    margin-top: 6px;
  }
  .empty-sub {
    font-size: var(--fs-sm);
    color: var(--color-subtext2);
    max-width: 320px;
    line-height: 1.6;
  }

  /* Hero row */
  .hero-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
    margin-bottom: 14px;
  }
  .hero-card {
    padding: 12px;
    border-radius: var(--radius-sm);
    border: 1px solid;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .hero-card--success {
    background: color-mix(in srgb, var(--color-success) 8%, transparent);
    border-color: color-mix(in srgb, var(--color-success) 25%, transparent);
  }
  .hero-card--accent {
    background: color-mix(in srgb, var(--color-accent) 8%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 25%, transparent);
  }
  .hero-label {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--fs-xs);
    font-family: var(--font-mono), monospace;
    color: color-mix(in srgb, var(--color-success) 80%, var(--color-text));
    margin-bottom: 12px;
  }
  .hero-label--accent {
    color: color-mix(in srgb, var(--color-accent) 80%, var(--color-text));
  }
  .hero-value {
    font-family: var(--font-mono), monospace;
    font-size: clamp(22px, 5cqi, 36px);
    font-weight: 700;
    line-height: 1;
    color: var(--color-success);
    margin-bottom: 8px;
  }
  .hero-value--accent {
    color: var(--color-accent);
  }
  .hero-sub {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    color: color-mix(in srgb, var(--color-success) 55%, var(--color-subtext2));
  }
  .hero-sub--accent {
    color: color-mix(in srgb, var(--color-accent) 55%, var(--color-subtext2));
  }

  /* Stats grid */
  .stats-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 8px;
    margin-bottom: 14px;
  }
  @container (min-width: 340px) {
    .stats-grid {
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
    }
  }
  .stat-card {
    padding: 6px 10px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    border-radius: var(--radius-sm);
    background: var(--color-panel);
    border: 1px solid var(--color-border);
  }

  /* Ouverture de l'onglet : les cartes montent en cascade (un seul moment orchestré). */
  .stats-grid > .stat-card {
    animation: stat-in calc(0.3s * var(--motion-scale, 1)) cubic-bezier(0.22, 1, 0.36, 1) backwards;
  }
  .stats-grid > .stat-card:nth-child(2) { animation-delay: calc(45ms * var(--motion-scale, 1)); }
  .stats-grid > .stat-card:nth-child(3) { animation-delay: calc(90ms * var(--motion-scale, 1)); }
  .stats-grid > .stat-card:nth-child(4) { animation-delay: calc(135ms * var(--motion-scale, 1)); }
  .stats-grid > .stat-card:nth-child(5) { animation-delay: calc(180ms * var(--motion-scale, 1)); }
  .stats-grid > .stat-card:nth-child(n + 6) { animation-delay: calc(225ms * var(--motion-scale, 1)); }
  @keyframes stat-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
  .stat-card { transition: border-color calc(0.25s * var(--motion-scale, 1)), background calc(0.25s * var(--motion-scale, 1)); }
  .stat-value { transition: color calc(0.25s * var(--motion-scale, 1)); }
  .stat-card--accent {
    border-color: color-mix(in srgb, var(--color-accent) 30%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 5%, var(--color-panel));
  }
  .stat-card--ok {
    border-color: color-mix(in srgb, var(--color-success) 30%, var(--color-border));
    background: color-mix(in srgb, var(--color-success) 5%, var(--color-panel));
  }
  .stat-card--warn {
    border-color: color-mix(in srgb, var(--color-warning) 30%, var(--color-border));
    background: color-mix(in srgb, var(--color-warning) 5%, var(--color-panel));
  }
  .stat-value--ok  { color: var(--color-success); }
  .stat-value--warn { color: var(--color-warning); }
  .stat-value-sub {
    font-size: var(--fs-sm);
    font-weight: 400;
    color: var(--color-subtext2);
    margin-left: 3px;
  }
  .stat-icon-row {
    display: flex;
    align-items: center;
    gap: 7px;
    margin-bottom: 12px;
  }
  .stat-value {
    font-family: var(--font-mono), monospace;
    font-size: 20px;
    font-weight: 700;
    line-height: 1;
    color: var(--color-text);
  }

  /* Chart sections */
  .chart-section {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-bottom: 14px; /* ← espace entre les deux chart-section */
  }
  .chart-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
  }

  /* Bar chart */
  .bar-card {
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    padding: 16px 16px 14px;
  }
  .bar-chart-custom {
    display: flex;
    align-items: stretch;
    gap: 16px;
  }
  .bar-y-axis {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: flex-end;
    padding-bottom: 24px;
  }
  .bar-y-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
    white-space: nowrap;
  }
  .bar-columns {
    display: flex;
    gap: 32px;
    align-items: flex-end;
    flex: 1;
  }
  .bar-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    flex: 1 1 0;
    min-width: 0;
  }
  .bar-val {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    white-space: nowrap;
  }
  .bar-val--accent {
    color: var(--color-accent);
  }
  .bar-track {
    width: 100%;
    height: 120px;
    display: flex;
    align-items: flex-end;
    border-bottom: 1px solid var(--color-border);
  }
  .bar-fill {
    width: 100%;
    border-radius: 4px 4px 0 0;
    min-height: 2px;
  }
  .bar-fill--input {
    background: var(--color-subtext);
    opacity: 0.45;
  }
  .bar-fill--output {
    background: var(--color-accent);
    opacity: 0.85;
  }
  .bar-col-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
    padding-top: 4px;
  }
</style>