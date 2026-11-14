<!--
  StatsDashboard.svelte — tableau de bord de Statistiques › Encodage (espace Statistiques) : trois onglets (Vue d'ensemble · Qualité · Réglages et fichiers).

  Ce composant ne calcule rien d'autre que des choix d'affichage : tous les chiffres viennent de `dashboardModel.ts`
  (pur, testé). Période et codec sont ceux de `statsView` (partagés avec les autres fenêtres Statistiques) ; les écarts
  « vs période précédente » n'apparaissent que lorsqu'une période bornée est choisie ET que la précédente contient des
  fichiers : jamais de pourcentage inventé. Calendrier et courbe cumulée ont leur propre fenêtre de temps (18 semaines,
  90 jours) et ne suivent pas le filtre de période.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { Tabs } from "#components/base";
  import DashEmpty from "./parts/DashEmpty.svelte";
  import KpiCard from "./charts/KpiCard.svelte";
  import StatPanel from "./charts/StatPanel.svelte";
  import StackedBar from "./charts/StackedBar.svelte";
  import BarCell from "./charts/BarCell.svelte";
  import ActivityHeatmap from "./charts/ActivityHeatmap.svelte";
  import CumulativeChart from "./charts/CumulativeChart.svelte";
  import DayDetailPanel from "./charts/DayDetailPanel.svelte";
  import QualityScatter from "./charts/QualityScatter.svelte";
  import GainHistogram from "./charts/GainHistogram.svelte";
  import BoxPlots from "./charts/BoxPlots.svelte";
  import { stats } from "#lib/stores/app/stats.svelte";
  import { PERIODS, statsView as v } from "#lib/stores/app/statsView.svelte";
  import { STATS_TABS, statsModalUi, type StatsTab } from "#lib/stores/app/statsModalUi.svelte";
  import { filterByCodec } from "#lib/stores/files/encodedFiles";
  import {
    VMAF_THRESHOLD, codecSplit, cumulative, dayDetail, deltaPct, fitLine, gainHistogram, heatmap, isEncoded, lowGainFiles,
    meanGainAtCrf, predictScore, scatterPoints, savedOf, settingsGroups, splitPeriod, summarize, topSaved, vmafBoxes,
    vmafOf, weeklySeries, type Summary,
  } from "#lib/stores/app/dashboardModel";
  import { panelDomId, tabDomId } from "#lib/ui/tabsModel";
  import { formatSize, formatTime, formatVariation, frNum } from "#lib/utils";

  const PREFIX = "stats-dash";

  onMount(() => { stats.init(); });

  // Heure de référence : figée à l'ouverture (les graphiques ne « bougent » pas pendant la lecture).
  const now = Date.now();

  const all = $derived(filterByCodec(stats.encodedFiles, v.codec).filter((r) => r.original_mb > 0));
  const days = $derived(PERIODS.find((p) => p.id === v.period)?.days ?? null);
  const split = $derived(days ? splitPeriod(all, now, days) : { current: all, previous: [] });
  const cur = $derived(split.current);
  const s = $derived(summarize(cur));
  const prev = $derived(split.previous.length ? summarize(split.previous) : null);
  const compare = $derived(days !== null && prev !== null && prev.files > 0);

  // ── Cartes KPI ──
  type Good = "up" | "down" | "none";
  function delta(c: number | null, p: number | null, good: Good, unit: "pct" | "pt" = "pct") {
    if (!compare || c === null || p === null) return {};
    const d = unit === "pct" ? deltaPct(c, p) : c - p;
    if (d === null) return {};
    const flat = Math.abs(d) < (unit === "pct" ? 0.5 : 0.05);
    const sign = d >= 0 ? "▲ +" : "▼ −";
    const text = flat ? "= stable" : `${sign}${frNum(Math.abs(d), unit === "pct" ? 0 : 1)} ${unit === "pct" ? "%" : "pt"}`;
    const tone = flat || good === "none" ? "flat" : (d > 0) === (good === "up") ? "up" : "down";
    return { delta: text, tone: tone as "up" | "down" | "flat", deltaTitle: `Par rapport aux ${days} jours précédents` };
  }
  const week = (pick: (x: Summary) => number | null) => weeklySeries(all, now, 13, (w) => pick(summarize(w)));
  const pc = (c: Summary | null, f: (x: Summary) => number | null) => (c ? f(c) : null);
  const fmtPct = (x: number | null) => (x === null ? "—" : `${frNum(x, 1)} %`);
  const avgIn = (x: Summary) => (x.files ? x.originalMb / x.files : 0);
  const avgOut = (x: Summary) => (x.files ? x.encodedMb / x.files : 0);

  const kpis = $derived([
    { label: "Fichiers encodés", value: String(s.files), note: s.copies ? `${s.copies} copie${s.copies > 1 ? "s" : ""}` : undefined, ...delta(s.files, pc(prev, (x) => x.files), "up"), spark: week((x) => x.files) },
    { label: "Espace économisé", value: formatSize(s.savedMb, 0), note: `sur ${formatSize(s.originalMb, 0)}`, ...delta(s.savedMb, pc(prev, (x) => x.savedMb), "up"), spark: week((x) => x.savedMb) },
    { label: "Gain moyen", value: fmtPct(s.avgGain), note: s.medianGain !== null ? `méd. ${fmtPct(s.medianGain)}` : undefined, ...delta(s.avgGain, pc(prev, (x) => x.avgGain), "up", "pt"), spark: week((x) => x.avgGain) },
    { label: "Durée totale", value: s.totalSecs ? formatTime(s.totalSecs) : "—", ...delta(s.totalSecs, pc(prev, (x) => x.totalSecs), "none"), spark: week((x) => x.totalSecs) },
    { label: "Temps moyen / fichier", value: s.avgSecs !== null ? formatTime(s.avgSecs) : "—", ...delta(s.avgSecs, pc(prev, (x) => x.avgSecs), "down"), spark: week((x) => x.avgSecs) },
    { label: "Vitesse moyenne", value: s.avgSpeed !== null ? `×${frNum(s.avgSpeed, 1)}` : "—", ...delta(s.avgSpeed, pc(prev, (x) => x.avgSpeed), "up"), spark: week((x) => x.avgSpeed) },
    { label: "VMAF moyen", value: s.avgVmaf !== null ? frNum(s.avgVmaf, 1) : "—", note: s.minVmaf !== null ? `min ${frNum(s.minVmaf, 1)} · ${s.vmafCount} notés` : "aucun fichier noté", ...delta(s.avgVmaf, pc(prev, (x) => x.avgVmaf), "none", "pt"), spark: week((x) => x.avgVmaf) },
    { label: "Taille moyenne", value: s.files ? formatSize(avgIn(s), 0) : "—", note: s.files ? `→ ${formatSize(avgOut(s), 0)}` : undefined, ...delta(avgIn(s) || null, pc(prev, (x) => avgIn(x) || null), "none"), spark: week((x) => avgIn(x)) },
  ]);

  // ── Vue d'ensemble ──
  const heat = $derived(heatmap(all, now));
  const cum = $derived(cumulative(all, now));
  // Jour choisi dans le calendrier d'activité → détail sous le graphique cumulé + repère sur la courbe.
  let selDay = $state<string | null>(null);
  const dayInfo = $derived(selDay ? dayDetail(all, selDay, now) : null);
  const dayMarker = $derived(dayInfo && dayInfo.cumulativeGb !== null ? { day: dayInfo.day, gb: dayInfo.cumulativeGb } : null);
  const split2 = $derived(codecSplit(cur));
  const keptPct = $derived(s.originalMb ? ((s.originalMb - s.savedMb) / s.originalMb) * 100 : 0);
  const vmafs = $derived(cur.filter(isEncoded).map(vmafOf).filter((x): x is number => x !== null));
  const belowThreshold = $derived(vmafs.filter((x) => x < VMAF_THRESHOLD).length);
  const heaviest = $derived(cur.filter(isEncoded).reduce<(typeof cur)[number] | null>((a, r) => (!a || r.original_mb > a.original_mb ? r : a), null));
  const bestGain = $derived(cur.filter(isEncoded).reduce<(typeof cur)[number] | null>((a, r) => (!a || r.ratio_pct > a.ratio_pct ? r : a), null));
  const sessions = $derived(v.encodeSessions.slice(0, 6));
  const sessionDate = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
  const codecLabel = (c?: string) => (c === "mixed" ? "mixte" : c === "h264" ? "H.264" : "H.265");

  // ── Qualité ──
  const points = $derived(scatterPoints(cur));
  const fit = $derived(fitLine(points));
  const refCrf = $derived.by(() => {
    const n = new Map<number, number>();
    for (const p of points) n.set(p.crf, (n.get(p.crf) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
  });
  const note = $derived.by(() => {
    if (!fit || refCrf === null) return undefined;
    const g = meanGainAtCrf(cur, refCrf);
    return `CRF ${refCrf} → VMAF ${frNum(predictScore(fit, refCrf), 1)}${g !== null ? ` · gain ${frNum(g, 0)} %` : ""}`;
  });
  const hist = $derived(gainHistogram(cur));
  const boxes = $derived(vmafBoxes(cur));

  // ── Réglages et fichiers ──
  const groups = $derived(settingsGroups(cur, 8));
  const top = $derived(topSaved(cur, 6));
  const low = $derived(lowGainFiles(cur));
  const maxSaved = $derived(top.length ? savedOf(top[0]) : 1);
  const maxSpeed = $derived(Math.max(3.5, ...groups.map((g) => g.avgSpeed ?? 0)));

  const active = $derived(statsModalUi.tab);
  const tone = (i: number): "success" | "accent2" => (i === 0 ? "success" : "accent2");
</script>

<div class="sd">
  <Tabs
    label="Sections des statistiques"
    tabs={STATS_TABS}
    activeId={active}
    idPrefix={PREFIX}
    onChange={(id) => statsModalUi.setTab(id as StatsTab)}
    band
  />

  <div class="sd-body" role="tabpanel" id={panelDomId(PREFIX, active)} aria-labelledby={tabDomId(PREFIX, active)}>
    {#if !stats.loaded}
      <DashEmpty loading />
    {:else if s.files === 0 && all.length === 0}
      <DashEmpty label="Aucun encodage enregistré" sub="Les graphiques apparaissent après le premier lot encodé." />
    {:else if s.files === 0}
      <DashEmpty
        label="Aucune donnée pour ces filtres"
        sub="Rien n'a été enregistré {v.filterLabel}."
        action={{ label: "Afficher tout l'historique", onClick: () => { v.setPeriod("all"); v.setCodec("all"); } }}
      />
    {:else if active === "overview"}
      <div class="kpis">
        {#each kpis as k (k.label)}
          <KpiCard {...k} />
        {/each}
      </div>
      <div class="row row--activity">
        <StatPanel title="Activité" sub="Go économisés par jour">
          <ActivityHeatmap model={heat} selected={selDay} onselect={(d) => (selDay = d)} />
          <!-- width 0 + min-width 100 % : le détail prend la largeur du calendrier sans l'élargir (colonne « auto »). -->
          <div class="day-slot"><DayDetailPanel detail={dayInfo} onclose={() => (selDay = null)} /></div>
        </StatPanel>
        <StatPanel title="Go économisés cumulés" sub="projection au rythme des 30 derniers jours · ≈ +{frNum(cum.paceGbPerDay * cum.horizonDays, 0)} Go">
          <CumulativeChart model={cum} marker={dayMarker} />
        </StatPanel>
      </div>
      <div class="row row--vol">
        <StatPanel title="Volume et qualité" sub={days ? `${v.periodLabel.toLowerCase()}` : "tout l'historique"}>
          <div class="blocks">
            <div class="block">
              <div class="block-head"><b>Volume traité</b><span>{formatSize(s.originalMb, 0)} → {formatSize(s.encodedMb, 0)}</span></div>
              <StackedBar label="Volume conservé et économisé" segments={[{ pct: keptPct, tone: "muted" }, { pct: 100 - keptPct, tone: "accent" }]} />
              <div class="legend"><i class="dot dot--muted"></i>Conservé<i class="dot dot--accent"></i>Économisé {frNum(100 - keptPct, 1)} %</div>
            </div>
            <div class="block">
              <div class="block-head"><b>Répartition</b><span>{split2.total} fichiers</span></div>
              <StackedBar
                label="Répartition HEVC, H.264 et copies"
                segments={[
                  { pct: (split2.hevc / split2.total) * 100, tone: "accent2", label: "H.265" },
                  { pct: (split2.h264 / split2.total) * 100, tone: "warn", label: "H.264" },
                  { pct: (split2.copy / split2.total) * 100, tone: "muted", label: "Copie" },
                ]}
              />
              <div class="legend"><i class="dot dot--accent2"></i>H.265 {split2.hevc}<i class="dot dot--warn"></i>H.264 {split2.h264}<i class="dot dot--muted"></i>Copie {split2.copy}</div>
            </div>
            <div class="block">
              <div class="block-head"><b>Qualité VMAF</b><span>{vmafs.length ? `${belowThreshold} sous ${VMAF_THRESHOLD} sur ${vmafs.length}` : "aucun fichier noté"}</span></div>
              <StackedBar
                label="Bande de qualité VMAF"
                segments={[{ pct: (5 / 15) * 100, tone: "danger" }, { pct: (3 / 15) * 100, tone: "warn" }, { pct: (7 / 15) * 100, tone: "success" }]}
                marker={s.avgVmaf !== null ? ((Math.max(85, Math.min(100, s.avgVmaf)) - 85) / 15) * 100 : undefined}
              />
              <div class="legend"><span>85</span><span class="legend-gap">90 · {VMAF_THRESHOLD}</span><span>100</span></div>
            </div>
            <div class="block block--records">
              <div class="block-head"><b>Records</b></div>
              {#if heaviest}<div class="rec"><span>Plus lourd</span><span>{formatSize(heaviest.original_mb)} → {formatSize(heaviest.encoded_mb)}</span></div>{/if}
              {#if bestGain}<div class="rec"><span>Meilleur gain</span><span>−{frNum(bestGain.ratio_pct, 1)} %</span></div>{/if}
            </div>
          </div>
        </StatPanel>
        <StatPanel title="Dernières sessions" sub="les plus récentes">
          {#if sessions.length}
            <div class="dt-wrap">
              <table class="dt">
                <thead><tr><th>Jour</th><th class="dt-r">Fichiers</th><th class="dt-r">Gain</th><th class="dt-r">Durée</th><th class="dt-r">Économisé</th><th class="dt-r">VMAF</th><th class="dt-r">Codec</th></tr></thead>
                <tbody>
                  {#each sessions as x (x.date)}
                    <tr>
                      <td class="dt-text">{sessionDate(x.date)}</td>
                      <td class="dt-r">{x.files}</td>
                      <td class="dt-r">{formatVariation(x.ratio_pct)}</td>
                      <td class="dt-r">{formatTime(x.encode_secs)}</td>
                      <td class="dt-r">{formatSize(x.saved_mb, 0)}</td>
                      <td class="dt-r">{x.quality_metric === "vmaf" && x.quality_score !== undefined ? frNum(x.quality_score, 1) : "—"}</td>
                      <td class="dt-r">{codecLabel(x.video_codec)}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {:else}
            <p class="none">Aucune session sur cette période.</p>
          {/if}
        </StatPanel>
      </div>
    {:else if active === "quality"}
      <div class="row row--quality">
        <StatPanel title="CRF ↔ qualité (VMAF)" sub="{points.length} fichier{points.length > 1 ? 's' : ''} noté{points.length > 1 ? 's' : ''}">
          {#if points.length}
            <QualityScatter {points} {fit} {note} height={500} />
          {:else}
            <p class="none">Aucun fichier noté en VMAF. Activez le score de qualité dans Encodage › Vérification.</p>
          {/if}
        </StatPanel>
        <div class="col">
          <StatPanel title="Distribution des gains" sub={hist.mean !== null ? `moy. ${frNum(hist.mean, 1)} %` : undefined}>
            <GainHistogram model={hist} height={220} />
          </StatPanel>
          <StatPanel title="VMAF par préréglage et par codec" sub="boîte Q1–Q3 · médiane · nombre">
            <BoxPlots rows={[...boxes.byPreset, ...boxes.byCodec]} rowHeight={32} />
          </StatPanel>
        </div>
      </div>
    {:else}
      <div class="solo"><StatPanel title="Par réglages" sub="les {groups.length} plus utilisés">
        {#if groups.length}
          <div class="dt-wrap">
            <table class="dt">
              <thead>
                <tr><th>Réglage</th><th class="dt-r">Fichiers</th><th>Gain moyen</th><th>Vitesse</th><th class="dt-r">Source moy.</th><th class="dt-r">Sortie moy.</th><th class="dt-r">Économisé</th><th class="dt-r">VMAF</th><th class="dt-r">Durée moy.</th></tr>
              </thead>
              <tbody>
                {#each groups as g (g.key)}
                  <tr>
                    <td class="dt-text">{g.codec === "hevc" ? "H.265" : "H.264"} · CRF {g.crf} · {g.preset}</td>
                    <td class="dt-r">{g.files}</td>
                    <td><BarCell pct={(g.avgGain / 80) * 100} label="{frNum(g.avgGain, 1)} %" /></td>
                    <td>{#if g.avgSpeed !== null}<BarCell tone="accent2" pct={(g.avgSpeed / maxSpeed) * 100} label="×{frNum(g.avgSpeed, 1)}" />{:else}—{/if}</td>
                    <td class="dt-r">{formatSize(g.avgOriginalMb, 0)}</td>
                    <td class="dt-r">{formatSize(g.avgEncodedMb, 0)}</td>
                    <td class="dt-r">{formatSize(g.savedMb, 0)}</td>
                    <td class="dt-r">{g.avgVmaf !== null ? frNum(g.avgVmaf, 1) : "—"}</td>
                    <td class="dt-r">{g.avgSecs !== null ? `${Math.round(g.avgSecs / 60)} min` : "—"}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {:else}
          <p class="none">Pas encore de fichier avec CRF et préréglage enregistrés sur cette période.</p>
        {/if}
      </StatPanel></div>
      <div class="row row--lists">
        <StatPanel title="Top {top.length} des fichiers les plus économes" sub="espace économisé">
          <ol class="rank">
            {#each top as r, i (r.name + r.encoded_at)}
              <li>
                <span class="rank-n">{i + 1}</span>
                <span class="rank-name" title={r.name}>{r.name}</span>
                <span class="rank-bar"><BarCell tone={tone(i)} pct={(savedOf(r) / maxSaved) * 100} label={formatSize(savedOf(r))} /></span>
                <span class="rank-gain">−{frNum(r.ratio_pct, 0)} %</span>
              </li>
            {/each}
          </ol>
        </StatPanel>
        <StatPanel title="Fichiers à faible gain" sub="{low.count} sous 15 %">
          {#if low.count}
            <ul class="lowlist">
              {#each low.files.slice(0, 5) as r (r.name + r.encoded_at)}
                <li><span class="rank-name" title={r.name}>{r.name}</span><span>−{frNum(r.ratio_pct, 0)} %</span><span>{formatSize(r.original_mb)}</span></li>
              {/each}
            </ul>
            <p class="idea">
              <b>Piste :</b> copier au lieu d'encoder quand le gain estimé est sous 15 %.
              <span>{low.count} fichier{low.count > 1 ? "s" : ""} · ≈ {frNum(low.encodeHours, 1)} h d'encodage sur la période</span>
            </p>
          {:else}
            <p class="none">Aucun fichier sous 15 % de gain sur cette période.</p>
          {/if}
        </StatPanel>
      </div>
    {/if}
  </div>
</div>

<style>
  /* Direction Studio : pas de cartes. Bandeau de chiffres et blocs sont posés sur la page, séparés par des filets de
     1 px (grilles à écart de 1 px sur fond de bordure). */
  .sd { display: flex; flex-direction: column; min-width: 0; min-height: 0; flex: 1 1 auto; background: var(--color-layer-0); }
  .sd-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; }
  .kpis, .row, .col, .solo { gap: 1px; background: var(--color-border); border-bottom: 1px solid var(--color-border); }
  .kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .row { display: grid; min-width: 0; }
  .col { display: flex; flex-direction: column; min-width: 0; border-bottom: 0; }
  .col > :global(.sp:last-child) { flex: 1 1 auto; }
  .day-slot { width: 0; min-width: 100%; }
  .row--activity { grid-template-columns: auto minmax(0, 1fr); }
  .row--vol { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .row--quality { grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); }
  .row--lists { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .blocks { display: flex; flex-direction: column; gap: var(--sp-5); }
  .block-head { display: flex; justify-content: space-between; gap: var(--sp-4); font-size: var(--fs-xs); margin-bottom: var(--sp-2); color: var(--color-text); }
  .block-head b { font-weight: 600; }
  .block-head span { color: var(--color-subtext2); font-size: var(--fs-2xs); }
  .legend { display: flex; align-items: center; gap: var(--sp-3); margin-top: var(--sp-2); font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .legend-gap { flex: 1; text-align: center; }
  .dot { display: inline-block; width: var(--sp-4); height: var(--sp-4); border-radius: var(--sp-1); margin-left: var(--sp-3); }
  .dot:first-child { margin-left: 0; }
  .dot--muted { background: var(--color-muted); }
  .dot--accent { background: var(--color-accent); }
  .dot--accent2 { background: var(--color-accent2); }
  .dot--warn { background: var(--color-warning); }
  .block--records .rec { display: flex; justify-content: space-between; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .none { margin: 0; padding: var(--sp-4) 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .rank, .lowlist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-3); }
  .rank li { display: grid; grid-template-columns: var(--sp-6) minmax(0, 1fr) 150px 48px; align-items: center; gap: var(--sp-4); font-size: var(--fs-xs); }
  .rank-n { color: var(--color-subtext2); text-align: right; }
  .rank-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .rank-gain { text-align: right; color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .lowlist li { display: grid; grid-template-columns: minmax(0, 1fr) 52px 72px; gap: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .lowlist li > :nth-child(n + 2) { text-align: right; }
  /* Piste d'amélioration : simple note sous la liste, séparée par un filet (pas d'encadré). */
  .idea { margin: var(--sp-5) 0 0; padding-top: var(--sp-4); font-size: var(--fs-xs); color: var(--color-text); border-top: 1px solid var(--color-border); }
  .idea span { display: block; margin-top: var(--sp-1); font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .dt-wrap { max-height: none; }
</style>
