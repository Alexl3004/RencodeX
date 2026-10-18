<script lang="ts">
  import Num from "$components/Num.svelte";
  import { SettingGroup } from "$components/base";
  import { Subtitles, FileCheck2 } from "@lucide/svelte";
  import { Chart, Svg, Spline } from "layerchart";
  import DashPage from "./parts/DashPage.svelte";
  import DashEmpty from "./parts/DashEmpty.svelte";
  import StatCard from "./parts/StatCard.svelte";
  import StatGrid from "./parts/StatGrid.svelte";
  import SortButton from "./parts/SortButton.svelte";

  let {
    hasExtractData,
    totalTracksExtracted,
    totalExtractedFiles,
    totalExtractLaunched,
    avgTracksPerFile,
    extractSessions,
    showSuccess = true,
  }: {
    hasExtractData: boolean;
    totalTracksExtracted: number;
    totalExtractedFiles: number;
    totalExtractLaunched: number;
    avgTracksPerFile: number;
    extractSessions: any[];
    /** false quand un filtre de période est actif : « lancés » n'est pas daté. */
    showSuccess?: boolean;
  } = $props();

  function shortDate(iso: string): string {
    const d = new Date(iso);
    return (
      d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }) +
      " " +
      d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
    );
  }

  let extractSparkData = $derived(
    [...extractSessions].reverse().map((s, i) => ({ x: i, y: s.tracks })),
  );

  let successRate = $derived(
    totalExtractLaunched > 0
      ? Math.round((totalExtractedFiles / totalExtractLaunched) * 100)
      : 0
  );

  type SortCol = "date" | "files" | "tracks";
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
    [...extractSessions].sort((a, b) => {
      let av: any, bv: any;
      if (sortCol === "date") {
        av = new Date(a.date).getTime();
        bv = new Date(b.date).getTime();
      } else {
        av = a[sortCol];
        bv = b[sortCol];
      }
      return sortDir === "asc" ? av - bv : bv - av;
    })
  );
</script>

<DashPage
  title="Statistiques d'extraction"
  description="Résultats cumulés des extractions de pistes de sous-titres."
>
  {#if !hasExtractData}
    <DashEmpty
      icon={Subtitles}
      label="Aucune extraction enregistrée"
      sub={'Utilise le bouton "Extraire" pour lancer une extraction de sous-titres.'}
    />
  {:else}
    <StatGrid min={240}>
      <StatCard
        size="lg"
        tone="accent"
        icon={Subtitles}
        label="Pistes extraites au total"
        sub="{totalExtractedFiles} fichier{totalExtractedFiles > 1 ? 's' : ''} traité{totalExtractedFiles > 1 ? 's' : ''} avec succès"
      >
        {totalTracksExtracted}
      </StatCard>
      {#if showSuccess}
        <StatCard
          size="lg"
          icon={FileCheck2}
          label="Taux de succès"
          sub="{totalExtractedFiles} / {totalExtractLaunched} fichiers"
        >
          {successRate}%
        </StatCard>
      {/if}
    </StatGrid>

    <StatGrid>
      <StatCard icon={FileCheck2} label="Fichiers traités">
        <Num value={totalExtractedFiles} countUp grouping />
        {#snippet unit()}
          {#if showSuccess}/ <Num value={totalExtractLaunched} countUp grouping />{/if}
        {/snippet}
      </StatCard>
      <StatCard icon={Subtitles} tone="accent" label="Moy. pistes / fichier">
        <Num value={avgTracksPerFile} decimals={1} countUp />
      </StatCard>
      <StatCard icon={Subtitles} label="Total pistes extraites">
        <Num value={totalTracksExtracted} countUp grouping />
      </StatCard>
    </StatGrid>

    {#if extractSessions.length > 0}
      <SettingGroup title="Dernières sessions">
        {#if extractSessions.length >= 2}
          <div class="spark">
            <div class="spark-chart">
              <Chart
                data={extractSparkData}
                x="x"
                y="y"
                yDomain={[0, null]}
                padding={{ top: 6, bottom: 6, left: 0, right: 0 }}
              >
                <Svg>
                  <Spline stroke="var(--color-accent)" strokeWidth={2} />
                </Svg>
              </Chart>
            </div>
            <span class="spark-label">Pistes extraites par session</span>
          </div>
        {/if}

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
                <th class="dt-r" aria-sort={sortCol === "tracks" ? (sortDir === "asc" ? "ascending" : "descending") : undefined}>
                  <SortButton label="Pistes extraites" active={sortCol === "tracks"} dir={sortDir} onsort={() => toggleSort("tracks")} />
                </th>
              </tr>
            </thead>
            <tbody>
              {#each sortedSessions as s, i}
                <tr class:dt-hl={i === 0 && sortCol === "date" && sortDir === "desc"}>
                  <td class="dt-muted">{shortDate(s.date)}</td>
                  <td class="dt-r">{s.files} fichier{s.files > 1 ? "s" : ""}</td>
                  <td class="dt-r dt-strong">{s.tracks} piste{s.tracks > 1 ? "s" : ""}</td>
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
  .spark {
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
    padding: 14px 18px 10px;
    border-bottom: 1px solid var(--color-border);
  }
  .spark-chart { height: 56px; }
  .spark-label { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .sess { min-width: 320px; }
</style>
