<script lang="ts">
  import { History } from "@lucide/svelte";
  import { Chart, Svg, Spline } from "layerchart";
  import { formatSize } from "$lib/utils";
  import { Badge, SettingGroup, SettingRow } from "$components/base";
  import DashPage from "./parts/DashPage.svelte";
  import DashEmpty from "./parts/DashEmpty.svelte";
  import SortButton from "./parts/SortButton.svelte";

  let {
    hasData,
    lastSession,
    recordHeaviest,
    recordBestRatio,
    encodeSessions,
  }: {
    hasData: boolean;
    lastSession: any | null;
    recordHeaviest: any | null;
    recordBestRatio: any | null;
    encodeSessions: any[];
  } = $props();

  function formattedDate(iso: string | null): string {
    if (!iso) return "--";
    const d = new Date(iso);
    return (
      d.toLocaleDateString("fr-FR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }) +
      " " +
      d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
    );
  }

  function shortDate(iso: string): string {
    const d = new Date(iso);
    return (
      d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }) +
      " " +
      d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
    );
  }

  let encodeSparkData = $derived(
    [...encodeSessions].reverse().map((s, i) => ({ x: i, y: s.ratio_pct })),
  );

  function formatDuration(secs: number): string {
    if (!secs || secs <= 0) return "--";
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = Math.floor(secs % 60);
    if (h > 0) return `${h}h ${m.toString().padStart(2, "0")}m`;
    if (m > 0) return `${m}m ${s.toString().padStart(2, "0")}s`;
    return `${s}s`;
  }

  // Sorting
  type SortCol = "date" | "files" | "saved_mb" | "ratio_pct" | "encode_secs";
  type SortDir = "asc" | "desc";

  let sortCol = $state<SortCol>("date");
  let sortDir = $state<SortDir>("desc");

  function toggleSort(col: SortCol) {
    if (sortCol === col) {
      sortDir = sortDir === "asc" ? "desc" : "asc";
    } else {
      sortCol = col;
      sortDir = "desc";
    }
  }

  let sortedSessions = $derived(
    [...encodeSessions].sort((a, b) => {
      let av: any, bv: any;
      if (sortCol === "date") {
        av = new Date(a.date).getTime();
        bv = new Date(b.date).getTime();
      } else {
        av = a[sortCol];
        bv = b[sortCol];
      }
      return sortDir === "asc" ? av - bv : bv - av;
    }),
  );

  let totalSessions = $derived(encodeSessions.length);
</script>

<DashPage title="Historique" description="Sessions d'encodage et records personnels.">
  {#if !hasData}
    <DashEmpty
      icon={History}
      label="Aucun historique disponible"
      sub="Lancez un premier encodage pour voir apparaître l'historique."
    />
  {:else}
    <div class="row-top">
      {#if lastSession}
        <SettingGroup title="Dernière session" padded>
          <div class="ls-date">{formattedDate(lastSession.date)}</div>
          <div class="ls-stats">
            <div class="ls-stat">
              <span class="ls-label">Fichiers</span>
              <span class="ls-value">{lastSession.files}</span>
            </div>
            <div class="ls-divider"></div>
            <div class="ls-stat">
              <span class="ls-label">Économisé</span>
              <span class="ls-value ls-value--success">{formatSize(lastSession.saved_mb)}</span>
            </div>
            <div class="ls-divider"></div>
            <div class="ls-stat">
              <span class="ls-label">Compression</span>
              <span class="ls-value ls-value--accent">−{lastSession.ratio_pct.toFixed(1)}%</span>
            </div>
            <div class="ls-divider"></div>
            <div class="ls-stat">
              <span class="ls-label">Durée</span>
              <span class="ls-value ls-value--muted">{formatDuration(lastSession.encode_secs)}</span>
            </div>
          </div>
        </SettingGroup>
      {/if}

      <SettingGroup title="Total sessions" padded>
        <div class="total-number">{totalSessions}</div>
        <div class="total-sub">
          session{totalSessions > 1 ? "s" : ""} enregistrée{totalSessions > 1 ? "s" : ""}
        </div>
        {#if encodeSessions.length >= 2}
          <div class="spark">
            <div class="spark-chart">
              <Chart
                data={encodeSparkData}
                x="x"
                y="y"
                yDomain={[0, null]}
                padding={{ top: 4, bottom: 4, left: 0, right: 0 }}
              >
                <Svg>
                  <Spline stroke="var(--color-accent)" strokeWidth={1.5} />
                </Svg>
              </Chart>
            </div>
            <span class="spark-label">Compression % / session</span>
          </div>
        {/if}
      </SettingGroup>
    </div>

    {#if recordHeaviest || recordBestRatio}
      <SettingGroup title="Records">
        {#if recordHeaviest}
          <SettingRow title="Fichier le plus lourd" description={recordHeaviest.name}>
            <span class="rec-size">{formatSize(recordHeaviest.original_mb)}</span>
            <span class="rec-arrow">→</span>
            <span class="rec-size rec-size--accent">{formatSize(recordHeaviest.encoded_mb)}</span>
            <Badge tone="success">−{recordHeaviest.ratio_pct.toFixed(1)}%</Badge>
          </SettingRow>
        {/if}
        {#if recordBestRatio}
          <SettingRow title="Meilleure compression" description={recordBestRatio.name}>
            <span class="rec-size">{formatSize(recordBestRatio.original_mb)}</span>
            <span class="rec-arrow">→</span>
            <span class="rec-size rec-size--accent">{formatSize(recordBestRatio.encoded_mb)}</span>
            <Badge tone="warn">−{recordBestRatio.ratio_pct.toFixed(1)}%</Badge>
          </SettingRow>
        {/if}
      </SettingGroup>
    {/if}

    {#if encodeSessions.length > 0}
      <SettingGroup title="Toutes les sessions">
        <div class="dt-wrap">
          <table class="dt sess">
            <thead>
              <tr>
                <th aria-sort={sortCol === "date" ? (sortDir === "asc" ? "ascending" : "descending") : undefined}>
                  <SortButton label="Date" active={sortCol === "date"} dir={sortDir} onsort={() => toggleSort("date")} />
                </th>
                <th class="dt-r" aria-sort={sortCol === "files" ? (sortDir === "asc" ? "ascending" : "descending") : undefined}>
                  <SortButton label="Fichiers" active={sortCol === "files"} dir={sortDir} onsort={() => toggleSort("files")} />
                </th>
                <th class="dt-r" aria-sort={sortCol === "saved_mb" ? (sortDir === "asc" ? "ascending" : "descending") : undefined}>
                  <SortButton label="Économisé" active={sortCol === "saved_mb"} dir={sortDir} onsort={() => toggleSort("saved_mb")} />
                </th>
                <th class="dt-r" aria-sort={sortCol === "ratio_pct" ? (sortDir === "asc" ? "ascending" : "descending") : undefined}>
                  <SortButton label="Compression" active={sortCol === "ratio_pct"} dir={sortDir} onsort={() => toggleSort("ratio_pct")} />
                </th>
                <th class="dt-r" aria-sort={sortCol === "encode_secs" ? (sortDir === "asc" ? "ascending" : "descending") : undefined}>
                  <SortButton label="Durée" active={sortCol === "encode_secs"} dir={sortDir} onsort={() => toggleSort("encode_secs")} />
                </th>
              </tr>
            </thead>
            <tbody>
              {#each sortedSessions as s}
                <tr class:dt-hl={s === encodeSessions[0]}>
                  <td class="dt-muted">{shortDate(s.date)}</td>
                  <td class="dt-r">{s.files} fichier{s.files > 1 ? "s" : ""}</td>
                  <td class="dt-r dt-ok">{formatSize(s.saved_mb)}</td>
                  <td class="dt-r dt-strong">−{s.ratio_pct.toFixed(1)}%</td>
                  <td class="dt-r dt-muted">{formatDuration(s.encode_secs)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </SettingGroup>
    {/if}
  {/if}
</DashPage>

<style>
  /* ── Dernière session + total ── */
  .row-top {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--sp-6);
    min-width: 0;
  }
  @container (min-width: 480px) {
    .row-top { grid-template-columns: minmax(0, 1fr) 200px; }
  }

  .ls-date { margin-bottom: var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext2); }
  .ls-stats { display: flex; align-items: center; }
  .ls-stat { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 5px; min-width: 0; }
  .ls-divider { width: 1px; height: 36px; flex-shrink: 0; background: var(--color-border); }
  .ls-label { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .ls-value {
    font-size: clamp(14px, 3.5cqi, 20px);
    font-weight: 600;
    line-height: 1;
    color: var(--color-text);
    font-variant-numeric: tabular-nums;
  }
  .ls-value--success { color: var(--color-success); }
  .ls-value--accent { color: var(--color-accent); }
  .ls-value--muted { color: var(--color-subtext); }

  .total-number {
    font-size: clamp(24px, 5cqi, 32px);
    font-weight: 600;
    line-height: 1;
    color: var(--color-text);
    font-variant-numeric: tabular-nums;
  }
  .total-sub { margin-top: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext2); }
  .spark { display: flex; flex-direction: column; gap: 5px; margin-top: var(--sp-5); }
  .spark-chart { height: 44px; width: 100%; }
  .spark-label { font-size: var(--fs-2xs); color: var(--color-subtext2); }

  /* ── Records ── */
  .rec-size { font-size: var(--fs-sm); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .rec-size--accent { font-weight: 600; color: var(--color-accent); }
  .rec-arrow { font-size: var(--fs-xs); color: var(--color-subtext2); }

  /* ── Tableau des sessions ── */
  .sess { min-width: 420px; }
</style>
