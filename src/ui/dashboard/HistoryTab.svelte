<!--
  HistoryTab.svelte — Statistiques › Historique des encodages (direction Studio, comme Statistiques › Encodage) :
  bandeau des chiffres principaux (sessions, dernière session, les deux records), ligne compacte des cumuls, puis le
  tableau de toutes les sessions, qui prend toute la hauteur restante et défile dans son bloc (tri par colonne conservé).
-->
<script lang="ts">
  import type { EncodeSession, FileRecord } from "#lib/stores/app/stats.svelte";
  import { statsView as v } from "#lib/stores/app/statsView.svelte";
  import { formatDateTimeFr, formatSize, formatTime, formatVariation, frNum, frPct } from "#lib/utils";
  import DashEmpty from "./parts/DashEmpty.svelte";
  import SortButton from "./parts/SortButton.svelte";
  import StatsPage from "./parts/StatsPage.svelte";
  import KpiCard from "./charts/KpiCard.svelte";
  import StatPanel from "./charts/StatPanel.svelte";
  import BarCell from "./charts/BarCell.svelte";

  let {
    hasData,
    lastSession,
    recordHeaviest,
    recordBestRatio,
    encodeSessions,
  }: {
    hasData: boolean;
    lastSession: EncodeSession | null;
    recordHeaviest: FileRecord | null;
    recordBestRatio: FileRecord | null;
    encodeSessions: EncodeSession[];
  } = $props();

  const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
  const shortDay = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  const codecLabel = (c?: string) => (c === "mixed" ? "mixte" : c === "h264" ? "H.264" : "H.265");
  const hasVmaf = (s: EncodeSession) => s.quality_metric === "vmaf" && s.quality_score !== undefined;

  let chrono = $derived([...encodeSessions].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()));
  let totals = $derived({
    files: encodeSessions.reduce((n, s) => n + s.files, 0),
    saved: encodeSessions.reduce((n, s) => n + Math.max(0, s.saved_mb), 0),
    secs: encodeSessions.reduce((n, s) => n + Math.max(0, s.encode_secs || 0), 0),
  });
  let maxSaved = $derived(Math.max(1, ...encodeSessions.map((s) => s.saved_mb)));
  let anyVmaf = $derived(encodeSessions.some(hasVmaf));

  type SortCol = "date" | "files" | "saved_mb" | "ratio_pct" | "encode_secs";
  type SortDir = "asc" | "desc";
  let sortCol = $state<SortCol>("date");
  let sortDir = $state<SortDir>("desc");

  function toggleSort(col: SortCol) {
    if (sortCol === col) sortDir = sortDir === "asc" ? "desc" : "asc";
    else { sortCol = col; sortDir = "desc"; }
  }
  const ariaSort = (col: SortCol) => (sortCol === col ? (sortDir === "asc" ? "ascending" : "descending") : undefined);

  let sortedSessions = $derived(
    [...encodeSessions].sort((a, b) => {
      const av = sortCol === "date" ? new Date(a.date).getTime() : a[sortCol];
      const bv = sortCol === "date" ? new Date(b.date).getTime() : b[sortCol];
      return sortDir === "asc" ? av - bv : bv - av;
    }),
  );
</script>

{#if !hasData}
  <DashEmpty label="Aucun historique disponible" sub="L'historique se remplit à chaque encodage terminé." />
{:else}
  <StatsPage label="Historique des encodages">
    <div class="spg-kpis">
      <KpiCard hero label="Sessions" value={String(encodeSessions.length)} note={plural(totals.files, "fichier")} spark={chrono.slice(-30).map((s) => s.ratio_pct)} />
      <KpiCard
        hero
        label="Dernière session"
        value={lastSession ? formatSize(lastSession.saved_mb) : "—"}
        delta={lastSession ? formatVariation(lastSession.ratio_pct) : undefined}
        note={lastSession ? `${shortDay(lastSession.date)} · ${plural(lastSession.files, "fichier")}` : undefined}
      />
      <KpiCard
        hero
        label="Fichier le plus lourd"
        value={recordHeaviest ? formatSize(recordHeaviest.original_mb) : "—"}
        delta={recordHeaviest ? `→ ${formatSize(recordHeaviest.encoded_mb)}` : undefined}
        note={recordHeaviest?.name}
      />
      <KpiCard
        hero
        label="Meilleure compression"
        value={recordBestRatio ? `−${frPct(recordBestRatio.ratio_pct)}` : "—"}
        delta={recordBestRatio ? `${formatSize(recordBestRatio.original_mb)} → ${formatSize(recordBestRatio.encoded_mb)}` : undefined}
        note={recordBestRatio?.name}
      />
    </div>

    <div class="spg-minor">
      <span class="mi"><span class="mi-l">Fichiers encodés</span><span class="mi-v">{totals.files}</span></span>
      <span class="mi"><span class="mi-l">Économisé</span><span class="mi-v">{formatSize(totals.saved)}</span></span>
      <span class="mi"><span class="mi-l">Temps d'encodage</span><span class="mi-v">{totals.secs > 0 ? formatTime(totals.secs) : "—"}</span></span>
      <span class="mi-foot">{v.isFiltered ? v.filterLabel : "tout l'historique"} · courbe : compression des 30 dernières sessions</span>
    </div>

    <div class="spg-row spg-grow">
      <StatPanel fill title="Toutes les sessions" sub="la plus récente surlignée · sans gain : grisées">
        {#if encodeSessions.length}
          <div class="dt-wrap spg-scroll">
            <table class="dt">
              <thead>
                <tr>
                  <th aria-sort={ariaSort("date")}><SortButton label="Date" active={sortCol === "date"} dir={sortDir} onsort={() => toggleSort("date")} /></th>
                  <th class="dt-r" aria-sort={ariaSort("files")}><SortButton label="Fichiers" active={sortCol === "files"} dir={sortDir} onsort={() => toggleSort("files")} /></th>
                  <th class="spg-bar" aria-sort={ariaSort("saved_mb")}><SortButton label="Économisé" active={sortCol === "saved_mb"} dir={sortDir} onsort={() => toggleSort("saved_mb")} /></th>
                  <th class="dt-r" aria-sort={ariaSort("ratio_pct")}><SortButton label="Variation" active={sortCol === "ratio_pct"} dir={sortDir} onsort={() => toggleSort("ratio_pct")} /></th>
                  <th class="dt-r" aria-sort={ariaSort("encode_secs")}><SortButton label="Durée" active={sortCol === "encode_secs"} dir={sortDir} onsort={() => toggleSort("encode_secs")} /></th>
                  {#if anyVmaf}<th class="dt-r">VMAF</th>{/if}
                  <th class="dt-r">Codec</th>
                </tr>
              </thead>
              <tbody>
                {#each sortedSessions as s, i (s.date + i)}
                  <tr class:dt-hl={s === lastSession} class:spg-idle={s.saved_mb <= 0}>
                    <td class="dt-text">{formatDateTimeFr(s.date)}</td>
                    <td class="dt-r">{s.files}</td>
                    <td class="spg-bar"><BarCell pct={(Math.max(0, s.saved_mb) / maxSaved) * 100} label={formatSize(s.saved_mb)} /></td>
                    <td class="dt-r">{formatVariation(s.ratio_pct)}</td>
                    <td class="dt-r">{s.encode_secs > 0 ? formatTime(s.encode_secs) : "—"}</td>
                    {#if anyVmaf}<td class="dt-r">{hasVmaf(s) ? frNum(s.quality_score ?? 0, 1) : "—"}</td>{/if}
                    <td class="dt-r">{codecLabel(s.video_codec)}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {:else}
          <p class="spg-none">Aucune session sur cette période.</p>
        {/if}
      </StatPanel>
    </div>
  </StatsPage>
{/if}
