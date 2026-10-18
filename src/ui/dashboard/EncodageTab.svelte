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
  import { Button, SettingGroup } from "$components/base";
  import { invoke } from "@tauri-apps/api/core";
  import { save } from "@tauri-apps/plugin-dialog";
  import { writeTextFile } from "@tauri-apps/plugin-fs";
  import CompressionChart from "./CompressionChart.svelte";
  import DashPage from "./parts/DashPage.svelte";
  import DashEmpty from "./parts/DashEmpty.svelte";
  import StatCard from "./parts/StatCard.svelte";
  import StatGrid from "./parts/StatGrid.svelte";

  // Type local aligné sur EncodeSession de models.rs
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

<DashPage
  title="Statistiques d'encodage"
  description="Résultats cumulés de tous les encodages réussis. Les fichiers en erreur ou annulés sont exclus des métriques de taille."
>
  {#snippet actions()}
    {#if hasData}
      <Button size="sm" variant="secondary" onclick={() => exportData("csv")}>
        <Download class="ico-sm" /> CSV
      </Button>
      <Button size="sm" variant="secondary" onclick={() => exportData("json")}>
        <Download class="ico-sm" /> JSON
      </Button>
    {/if}
  {/snippet}

  {#if exportSuccess}
    <div class="toast toast--success" role="status">{exportSuccess}</div>
  {/if}
  {#if exportError}
    <div class="toast toast--error" role="alert">Erreur export : {exportError}</div>
  {/if}

  {#if !loaded}
    <DashEmpty sub="Chargement…" />
  {:else if !hasData}
    <DashEmpty
      icon={HardDrive}
      label="Aucun encodage enregistré"
      sub="Lance un premier encodage pour voir apparaître les statistiques."
    />
  {:else}
    <StatGrid min={240}>
      <StatCard
        size="lg"
        tone="success"
        icon={TrendingDown}
        label="Espace économisé total"
        sub="{formatSize(totalOriginalMb)} → {formatSize(totalEncodedMb)}"
      >
        {formatSize(totalSavedMb)}
      </StatCard>
      <StatCard
        size="lg"
        tone="accent"
        icon={TrendingDown}
        label="Compression moyenne"
        sub="{totalFiles} fichier{totalFiles > 1 ? 's' : ''} encodé{totalFiles > 1 ? 's' : ''}"
      >
        −{avgRatioPct.toFixed(1)}%
      </StatCard>
    </StatGrid>

    <StatGrid>
      <StatCard icon={Clock} label="Durée totale">{formatDuration(totalSecs)}</StatCard>
      <StatCard icon={Timer} label="Temps moyen / fichier">{formatDuration(avgSecs)}</StatCard>
      <StatCard icon={FileCheck2} label="Fichiers encodés">
        <Num value={totalFiles} countUp grouping />
        {#snippet unit()}
          {#if showSuccess && totalLaunched > totalFiles}/ <Num value={totalLaunched} countUp grouping />{/if}
        {/snippet}
      </StatCard>
      {#if showSuccess}
        <StatCard icon={FileCheck2} label="Taux de succès" tone={successRate < 80 ? "warn" : "success"}>
          <Num value={successRate} suffix="%" countUp />
        </StatCard>
      {/if}
      <StatCard icon={TrendingDown} label="Taille moy. entrée">{formatSize(avgInputMb)}</StatCard>
      <StatCard icon={TrendingDown} tone="accent" label="Taille moy. sortie">{formatSize(avgOutputMb)}</StatCard>
    </StatGrid>

    <CompressionChart sessions={encodeSessions} />

    <SettingGroup title="Taille moyenne par fichier — Entrée vs Sortie" padded>
      <div class="bar-chart">
        <div class="bar-y-axis">
          <span class="bar-y-label">{formatSize(barMaxVal)}</span>
          <span class="bar-y-label">{formatSize(barMaxVal * 0.5)}</span>
          <span class="bar-y-label">0</span>
        </div>
        <div class="bar-columns">
          <div class="bar-col">
            <span class="bar-val">{formatSize(avgInputMb)}</span>
            <div class="bar-track">
              <div class="size-bar size-bar--input" style="height:{barInH}px;"></div>
            </div>
            <span class="bar-col-label">Entrée</span>
          </div>
          <div class="bar-col">
            <span class="bar-val bar-val--accent">{formatSize(avgOutputMb)}</span>
            <div class="bar-track">
              <div class="size-bar size-bar--output" style="height:{barOutH}px;"></div>
            </div>
            <span class="bar-col-label">Sortie</span>
          </div>
        </div>
      </div>
    </SettingGroup>
  {/if}
</DashPage>

<style>
  /* Notifications d'export */
  .toast {
    padding: 8px 12px;
    border-radius: var(--r-ctl);
    font-size: var(--fs-sm);
  }
  .toast--success {
    background: color-mix(in srgb, var(--color-success) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-success) 30%, transparent);
    color: var(--color-success);
  }
  .toast--error {
    background: color-mix(in srgb, var(--color-danger) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-danger) 30%, transparent);
    color: var(--color-danger);
  }

  /* Barres entrée / sortie */
  .bar-chart {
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
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    white-space: nowrap;
  }
  .bar-val--accent { color: var(--color-accent); }
  .bar-track {
    width: 100%;
    height: 120px;
    display: flex;
    align-items: flex-end;
    border-bottom: 1px solid var(--color-border);
  }
  /* Pas de « .bar-fill » : cette classe est celle des barres de progression (app.css). */
  .size-bar {
    width: 100%;
    min-height: 2px;
    border-radius: var(--r-ctl) var(--r-ctl) 0 0;
  }
  .size-bar--input { background: var(--color-subtext); opacity: 0.45; }
  .size-bar--output { background: var(--color-accent); opacity: 0.85; }
  .bar-col-label {
    padding-top: 4px;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
  }
</style>
