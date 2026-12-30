<!--
  StatsDashboard.svelte — tableau de bord de Statistiques › Encodage (espace Statistiques) : quatre onglets (Vue d'ensemble · Qualité · Réglages et fichiers · Machine).

  Ce composant ne calcule rien d'autre que des choix d'affichage : tous les chiffres viennent de `dashboardModel.ts`
  (pur, testé). Période et codec sont ceux de `statsView` (partagés avec les autres fenêtres Statistiques) ; les écarts
  « vs période précédente » n'apparaissent que lorsqu'une période bornée est choisie ET que la précédente contient des
  fichiers : jamais de pourcentage inventé. Calendrier et courbe cumulée ont leur propre fenêtre de temps (18 semaines,
  90 jours) et ne suivent pas le filtre de période.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { resetChartIntro } from "#lib/actions/chartIntro";
  import { Button, Menu, MenuItem, MenuSeparator, Switch, Tabs } from "#components/base";
  import { ChevronRight, Trash2 } from "@lucide/svelte";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import DeleteConfirm from "./parts/DeleteConfirm.svelte";
  import { deleteCopy } from "#lib/stores/app/historyDelete";
  import { windows } from "#lib/stores/app/windows.svelte";
  import DashEmpty from "./parts/DashEmpty.svelte";
  import MachineTab from "./MachineTab.svelte";
  import TempPanel from "./TempPanel.svelte";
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
  import { stats, type EncodeSession } from "#lib/stores/app/stats.svelte";
  import { PERIODS, statsView as v } from "#lib/stores/app/statsView.svelte";
  import { STATS_TABS, statsModalUi, type StatsTab } from "#lib/stores/app/statsModalUi.svelte";
  import { filterByCodec } from "#lib/stores/files/encodedFiles";
  import {
    VMAF_THRESHOLD, codecSplit, cumulative, dayDetail, dayKeyAt, deltaPct, fitLine, gainHistogram, heatmap, isEncoded, lowGainFiles,
    meanGainAtCrf, predictScore, scatterPoints, savedOf, settingsGroups, splitPeriod, summarize, topSaved, vmafBoxes,
    vmafOf, weeklySeries, type Summary,
  } from "#lib/stores/app/dashboardModel";
  import { panelDomId, tabDomId } from "#lib/ui/tabsModel";
  import { formatDateTimeFr, formatSize, formatTime, formatVariation, frNum, plural } from "#lib/utils";
  import { noGainSessions } from "#lib/stores/app/noGainSessions.svelte";

  // Ouverture de la page : les graphiques rejouent leur tracé d'entrée (une fois chacun, voir chartIntro).
  resetChartIntro();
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

  interface KpiItem { label: string; value: string; num?: { value: number; decimals?: number; suffix?: string }; note?: string; delta?: string; tone?: "up" | "down" | "flat"; deltaTitle?: string; spark: number[] }
  const kpis = $derived<KpiItem[]>([
    { label: "Fichiers encodés", value: String(s.files), num: { value: s.files }, note: s.copies ? `${s.copies} copie${s.copies > 1 ? "s" : ""}` : undefined, ...delta(s.files, pc(prev, (x) => x.files), "up"), spark: week((x) => x.files) },
    { label: "Espace économisé", value: formatSize(s.savedMb, 0), note: `sur ${formatSize(s.originalMb, 0)}`, ...delta(s.savedMb, pc(prev, (x) => x.savedMb), "up"), spark: week((x) => x.savedMb) },
    { label: "Gain moyen", value: fmtPct(s.avgGain), num: s.avgGain !== null ? { value: s.avgGain, decimals: 1, suffix: " %" } : undefined, note: s.medianGain !== null ? `méd. ${fmtPct(s.medianGain)}` : undefined, ...delta(s.avgGain, pc(prev, (x) => x.avgGain), "up", "pt"), spark: week((x) => x.avgGain) },
    { label: "Durée totale", value: s.totalSecs ? formatTime(s.totalSecs) : "—", ...delta(s.totalSecs, pc(prev, (x) => x.totalSecs), "none"), spark: week((x) => x.totalSecs) },
    { label: "Temps moyen / fichier", value: s.avgSecs !== null ? formatTime(s.avgSecs) : "—", ...delta(s.avgSecs, pc(prev, (x) => x.avgSecs), "down"), spark: week((x) => x.avgSecs) },
    { label: "Vitesse moyenne", value: s.avgSpeed !== null ? `${frNum(s.avgSpeed, 1)}×` : "—", ...delta(s.avgSpeed, pc(prev, (x) => x.avgSpeed), "up"), spark: week((x) => x.avgSpeed) },
    { label: "VMAF moyen", value: s.avgVmaf !== null ? frNum(s.avgVmaf, 1) : "non mesuré", note: s.minVmaf !== null ? `min ${frNum(s.minVmaf, 1)} · ${plural(s.vmafCount, "noté")}` : undefined, ...delta(s.avgVmaf, pc(prev, (x) => x.avgVmaf), "none", "pt"), spark: week((x) => x.avgVmaf) },
    { label: "Taille moyenne", value: s.files ? formatSize(avgIn(s), 0) : "—", note: s.files ? `→ ${formatSize(avgOut(s), 0)}` : undefined, ...delta(avgIn(s) || null, pc(prev, (x) => avgIn(x) || null), "none"), spark: week((x) => avgIn(x)) },
  ]);

  /** Bandeau : les 4 premiers chiffres en grand, les 4 autres sur une ligne compacte. */
  const heroKpis = $derived(kpis.slice(0, 4));
  const minorKpis = $derived(kpis.slice(4));

  // ── Vue d'ensemble ──
  const heat = $derived(heatmap(all, now));
  const cum = $derived(cumulative(all, now));
  // Jour choisi dans le calendrier d'activité → détail sous le graphique cumulé + repère sur la courbe.
  let selDay = $state<string | null>(null);
  /** Case du jour choisi : le détail s'ouvre en volet flottant à côté (rien ne bouge dans la page). */
  let dayAnchor = $state<DOMRect | null>(null);
  /** Hauteurs mesurées des zones `.fill` : les graphiques prennent la place disponible. */
  let cumH = $state(0);
  let scatterH = $state(0);
  let histH = $state(0);
  const dayInfo = $derived(selDay ? dayDetail(all, selDay, now) : null);
  const dayMarker = $derived(dayInfo && dayInfo.cumulativeGb !== null ? { day: dayInfo.day, gb: dayInfo.cumulativeGb } : null);
  const split2 = $derived(codecSplit(cur));
  const keptPct = $derived(s.originalMb ? ((s.originalMb - s.savedMb) / s.originalMb) * 100 : 0);
  const vmafs = $derived(cur.filter(isEncoded).map(vmafOf).filter((x): x is number => x !== null));
  const belowThreshold = $derived(vmafs.filter((x) => x < VMAF_THRESHOLD).length);
  const heaviest = $derived(cur.filter(isEncoded).reduce<(typeof cur)[number] | null>((a, r) => (!a || r.original_mb > a.original_mb ? r : a), null));
  const bestGain = $derived(cur.filter(isEncoded).reduce<(typeof cur)[number] | null>((a, r) => (!a || r.ratio_pct > a.ratio_pct ? r : a), null));
  /** Sessions sans gain (copies, remux) : grisées, ou masquées selon la préférence partagée avec l'historique. */
  const noGainCount = $derived(v.encodeSessions.filter((x) => x.saved_mb <= 0).length);
  const sessions = $derived(noGainSessions.hidden ? v.encodeSessions.filter((x) => x.saved_mb > 0) : v.encodeSessions);
  const sessionsMaxSaved = $derived(Math.max(1, ...sessions.map((x) => x.saved_mb)));

  // Clic droit sur une session récente → « Supprimer cette session… » : même confirmation et même suppression que
  // l'onglet Historique des encodages (sans passer par la fenêtre « Historique complet »).
  let sesMenu = $state<{ x: number; y: number; s: EncodeSession } | null>(null);
  let delTarget = $state<EncodeSession | null>(null);
  let deleting = $state(false);
  let deleteError = $state<string | null>(null);
  const sesFiles = (n: number) => `${n} fichier${n > 1 ? "s" : ""}`;
  const sesDay = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
  function openSesMenu(e: MouseEvent, s: EncodeSession) {
    e.preventDefault();
    sesMenu = { ...menuPoint(e), s };
  }
  function askDelete(s: EncodeSession) {
    sesMenu = null;
    deleteError = null;
    delTarget = s;
  }
  async function confirmDelete() {
    if (!delTarget) return;
    deleting = true;
    deleteError = null;
    const ok = await stats.deleteEncodeSessions([delTarget]);
    deleting = false;
    if (!ok) { deleteError = "La suppression a échoué : rien n'a été supprimé. Réessayez."; return; }
    delTarget = null;
  }
  /** Colonne VMAF seulement si au moins une session affichée est notée. */
  const sessionsVmaf = $derived(sessions.some((x) => x.quality_metric === "vmaf" && x.quality_score !== undefined));
  /** Segments de la répartition ; ceux à zéro passent en mention discrète (« aucun H.264 »). */
  const splitParts = $derived([
    { label: "H.265", n: split2.hevc, tone: "accent2" as const, none: "aucun H.265" },
    { label: "H.264", n: split2.h264, tone: "warn" as const, none: "aucun H.264" },
    { label: "Copies", n: split2.copy, tone: "muted" as const, none: "aucune copie" },
  ]);
  const sessionDate = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
  const codecLabel = (c?: string) => (c === "mixed" ? "H.265 + H.264" : c === "h264" ? "H.264" : "H.265");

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
    return `CQ ${refCrf} → VMAF ${frNum(predictScore(fit, refCrf), 1)}${g !== null ? ` · gain ${frNum(g, 0)} %` : ""}`;
  });
  const hist = $derived(gainHistogram(cur));
  const boxes = $derived(vmafBoxes(cur));

  // ── Réglages et fichiers ──
  const groups = $derived(settingsGroups(cur, 8));
  const top = $derived(topSaved(cur, 20));
  const low = $derived(lowGainFiles(cur));
  const maxSaved = $derived(top.length ? savedOf(top[0]) : 1);
  const groupsVmaf = $derived(groups.some((g) => g.avgVmaf !== null));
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
    {:else if active === "machine"}
      <MachineTab />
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
        {#each heroKpis as k (k.label)}
          <KpiCard {...k} hero />
        {/each}
      </div>
      <div class="minor">
        {#each minorKpis as k (k.label)}
          <span class="mi">
            <span class="mi-l">{k.label}</span>
            <span class="mi-v" class:mi-v--idle={k.value === "—" || k.value === "non mesuré"}>{k.value}</span>
            {#if k.note}<span class="mi-n">{k.note}</span>{/if}
            {#if k.delta}<span class={["mi-d", `mi-d--${k.tone}`]} title={k.deltaTitle}>{k.delta}</span>{/if}
          </span>
        {/each}
        <span class="mi-foot">{compare ? `écarts vs les ${days} jours précédents · ` : ""}courbes : 13 semaines</span>
      </div>
      <div class="act">
      <div class="row row--activity">
        <StatPanel title="Activité" sub="Go économisés par jour · cliquez un jour pour son détail">
          <ActivityHeatmap model={heat} selected={selDay} onselect={(d, a) => { selDay = d; dayAnchor = a; }} />
        </StatPanel>
        <StatPanel fill title="Go économisés cumulés" sub="projection au rythme des 30 derniers jours (≈ +{formatSize(cum.paceGbPerDay * cum.horizonDays * 1024)}) · cliquez un jour pour son détail">
          <div class="fill" bind:clientHeight={cumH}><div><CumulativeChart model={cum} marker={dayMarker} {now} height={Math.max(140, cumH)} onselect={(d, a) => { selDay = d === null ? null : dayKeyAt(now, d); dayAnchor = a; }} /></div></div>
        </StatPanel>
        <TempPanel />
      </div>
      </div>
      <DayDetailPanel detail={dayInfo} anchor={dayAnchor} onclose={() => { selDay = null; dayAnchor = null; }} />
      <div class="row row--vol">
        <StatPanel title="Volume et qualité" sub={days ? `${v.periodLabel.toLowerCase()}` : "tout l'historique"}>
          <div class="blocks">
            <div class="block">
              <div class="block-head"><b>Volume traité</b><span>{formatSize(s.originalMb, 0)} → {formatSize(s.encodedMb, 0)}</span></div>
              <StackedBar label="Volume conservé et économisé" segments={[{ pct: keptPct, tone: "muted" }, { pct: 100 - keptPct, tone: "accent" }]} />
              <div class="legend legend--split"><span>gardé {frNum(keptPct, 1)} %</span><span>économisé <b>{frNum(100 - keptPct, 1)} %</b></span></div>
            </div>
            <div class="block">
              <div class="block-head"><b>Répartition</b><span>{split2.total} fichiers</span></div>
              <StackedBar label="Répartition HEVC, H.264 et copies" segments={splitParts.map((p) => ({ pct: (p.n / split2.total) * 100, tone: p.tone, label: p.label }))} />
              <div class="legend">
                {#each splitParts.filter((p) => p.n > 0) as p (p.label)}<span class="lg-item"><i class="dot dot--{p.tone}"></i>{p.label} <b>{p.n}</b></span>{/each}
                {#each splitParts.filter((p) => p.n === 0) as p (p.label)}<span class="lg-none">{p.none}</span>{/each}
              </div>
            </div>
            <div class="block">
              <div class="block-head"><b>Qualité VMAF</b>{#if vmafs.length}<span>{belowThreshold === 0 ? "aucun" : belowThreshold} sous {VMAF_THRESHOLD} · {plural(vmafs.length, "noté")}</span>{/if}</div>
              {#if vmafs.length}
                <StackedBar
                  label="Bande de qualité VMAF"
                  segments={[{ pct: (5 / 15) * 100, tone: "danger" }, { pct: (3 / 15) * 100, tone: "warn" }, { pct: (7 / 15) * 100, tone: "success" }]}
                  marker={s.avgVmaf !== null ? ((Math.max(85, Math.min(100, s.avgVmaf)) - 85) / 15) * 100 : undefined}
                />
                <div class="legend"><span>85</span><span class="legend-gap">90 · {VMAF_THRESHOLD}</span><span>100</span></div>
              {:else}
                <p class="vq-none">Aucun fichier noté sur la période. <span>Le score se règle dans Encodage › Vérification des encodages.</span></p>
              {/if}
            </div>
            {#if heaviest || bestGain}
              <div class="records">
                {#if heaviest}<div class="rec"><span class="rec-l">Record · plus lourd</span><span class="rec-v">{formatSize(heaviest.original_mb)}</span><span class="rec-s">→ {formatSize(heaviest.encoded_mb)}</span></div>{/if}
                {#if bestGain}<div class="rec"><span class="rec-l">Record · meilleure compression</span><span class="rec-v">−{frNum(bestGain.ratio_pct, 1)} %</span><span class="rec-s" title={bestGain.name}>{bestGain.name}</span></div>{/if}
              </div>
            {/if}
          </div>
        </StatPanel>
        <StatPanel fill title="Dernières sessions">
          {#snippet actions()}
            {#if noGainCount > 0}
              <label class="ses-hide" title="Copies et remux : la taille ne change pas">
                <span>Masquer les sessions sans gain ({noGainCount})</span>
                <Switch checked={noGainSessions.hidden} onchange={(on) => noGainSessions.setHidden(on)} label="Masquer les sessions sans gain" />
              </label>
            {:else}
              <span class="ses-sub">les plus récentes</span>
            {/if}
          {/snippet}
          {#if sessions.length}
            <div class="dt-wrap fill-scroll">
              <table class="dt dt--ses">
                <thead><tr><th>Jour</th><th class="dt-r">Fichiers</th><th class="ses-bar">Économisé</th><th class="dt-r">Variation</th><th class="dt-r">Durée</th>{#if sessionsVmaf}<th class="dt-r">VMAF</th>{/if}<th class="dt-r">Codec</th></tr></thead>
                <tbody>
                  {#each sessions as x, i (x.date + i)}
                    <tr class:ses-idle={x.saved_mb <= 0} oncontextmenu={(e) => openSesMenu(e, x)}>
                      <td class="dt-text">{sessionDate(x.date)}</td>
                      <td class="dt-r">{x.files}</td>
                      <td class="ses-bar"><BarCell pct={(Math.max(0, x.saved_mb) / sessionsMaxSaved) * 100} label={formatSize(x.saved_mb, 0)} /></td>
                      <td class="dt-r">{formatVariation(x.ratio_pct)}</td>
                      <td class="dt-r">{formatTime(x.encode_secs)}</td>
                      {#if sessionsVmaf}<td class="dt-r">{x.quality_metric === "vmaf" && x.quality_score !== undefined ? frNum(x.quality_score, 1) : "—"}</td>{/if}
                      <td class="dt-r">{codecLabel(x.video_codec)}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
            <div class="ses-foot">
              <Button variant="ghost" size="sm" onclick={() => windows.open({ id: "stats-history" })}>Historique complet <ChevronRight class="ico-sm" aria-hidden="true" /></Button>
            </div>
          {:else}
            <p class="none">{noGainCount > 0 ? "Aucune session avec gain sur cette période." : "Aucune session sur cette période."}</p>
          {/if}
        </StatPanel>
      </div>
    {:else if active === "quality"}
      <div class="minor">
        {#if vmafs.length}
          <span class="mi"><span class="mi-l">Fichiers notés</span><span class="mi-v">{vmafs.length}</span><span class="mi-n">sur {s.files}</span></span>
          <span class="mi"><span class="mi-l">VMAF moyen</span><span class="mi-v">{s.avgVmaf !== null ? frNum(s.avgVmaf, 1) : "—"}</span></span>
          <span class="mi"><span class="mi-l">Minimum</span><span class="mi-v">{s.minVmaf !== null ? frNum(s.minVmaf, 1) : "—"}</span></span>
          <span class="mi"><span class="mi-l">Sous {VMAF_THRESHOLD}</span><span class="mi-v">{belowThreshold}</span></span>
        {:else}
          <span class="mi"><span class="mi-l">Qualité VMAF</span><span class="mi-v mi-v--idle">aucun fichier noté</span></span>
        {/if}
        <span class="mi"><span class="mi-l">Gain moyen</span><span class="mi-v">{fmtPct(s.avgGain)}</span>{#if s.medianGain !== null}<span class="mi-n">méd. {fmtPct(s.medianGain)}</span>{/if}</span>
        <span class="mi-foot">{days ? v.periodLabel.toLowerCase() : "tout l'historique"}</span>
      </div>
      {#if !points.length}
        <!-- Sans fichier noté : la distribution des gains (indépendante du VMAF) prend la grande colonne. -->
        <div class="row row--quality grow">
          <StatPanel fill title="Distribution des gains" sub={hist.mean !== null ? `moy. ${frNum(hist.mean, 1)} %` : undefined}>
            <div class="fill" bind:clientHeight={histH}><div><GainHistogram model={hist} height={Math.max(160, histH)} /></div></div>
          </StatPanel>
          <StatPanel fill title="CQ ↔ qualité (VMAF)">
            <div class="q-empty">
              <b>Aucun fichier noté en VMAF</b>
              <span>Activez le score de qualité pour comparer CQ et qualité perçue, et voir le VMAF par préréglage et par codec.</span>
              <Button variant="secondary" size="sm" onclick={() => windows.open({ id: "encoding-verify" })}>Ouvrir la vérification des encodages</Button>
            </div>
          </StatPanel>
        </div>
      {:else}
      <div class="row row--quality grow">
        <StatPanel fill title="CQ ↔ qualité (VMAF)" sub="{points.length} fichier{points.length > 1 ? 's' : ''} noté{points.length > 1 ? 's' : ''}">
          <div class="fill" bind:clientHeight={scatterH}><div><QualityScatter {points} {fit} {note} height={Math.max(240, scatterH)} /></div></div>
        </StatPanel>
        <div class="col">
          <StatPanel fill title="Distribution des gains" sub={hist.mean !== null ? `moy. ${frNum(hist.mean, 1)} %` : undefined}>
            <div class="fill" bind:clientHeight={histH}><div><GainHistogram model={hist} height={Math.max(160, histH)} /></div></div>
          </StatPanel>
          <StatPanel title="VMAF par préréglage et par codec" sub="boîte Q1–Q3 · médiane · nombre">
            {#if boxes.byPreset.length + boxes.byCodec.length}
              <BoxPlots rows={[...boxes.byPreset, ...boxes.byCodec]} rowHeight={32} />
            {:else}
              <p class="none">Apparaît dès que des fichiers sont notés.</p>
            {/if}
          </StatPanel>
        </div>
      </div>
      {/if}
    {:else}
      <div class="row row--settings grow">
        <StatPanel fill title="Par réglages" sub="les {groups.length} plus utilisés">
          {#if groups.length}
            <div class="dt-wrap fill-scroll">
              <table class="dt dt--set">
                <thead>
                  <tr><th>Réglage</th><th class="dt-r">Fichiers</th><th class="ses-bar">Gain moyen</th><th class="ses-bar">Vitesse</th><th class="dt-r">Source moy.</th><th class="dt-r">Sortie moy.</th><th class="dt-r">Économisé</th>{#if groupsVmaf}<th class="dt-r">VMAF</th>{/if}<th class="dt-r">Durée moy.</th></tr>
                </thead>
                <tbody>
                  {#each groups as g (g.key)}
                    <tr>
                      <td class="dt-text">{g.codec === "hevc" ? "H.265" : "H.264"} · CQ {g.crf} · {g.preset}</td>
                      <td class="dt-r">{g.files}</td>
                      <td><BarCell pct={(g.avgGain / 80) * 100} label="{frNum(g.avgGain, 1)} %" /></td>
                      <td>{#if g.avgSpeed !== null}<BarCell tone="accent2" pct={(g.avgSpeed / maxSpeed) * 100} label="{frNum(g.avgSpeed, 1)}×" />{:else}—{/if}</td>
                      <td class="dt-r">{formatSize(g.avgOriginalMb, 0)}</td>
                      <td class="dt-r">{formatSize(g.avgEncodedMb, 0)}</td>
                      <td class="dt-r">{formatSize(g.savedMb, 0)}</td>
                      {#if groupsVmaf}<td class="dt-r">{g.avgVmaf !== null ? frNum(g.avgVmaf, 1) : "—"}</td>{/if}
                      <td class="dt-r">{g.avgSecs !== null ? g.avgSecs < 60 ? `${Math.max(1, Math.round(g.avgSecs))} s` : `${Math.round(g.avgSecs / 60)} min` : "—"}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {:else}
            <p class="none">Pas encore de fichier avec CQ et préréglage enregistrés sur cette période.</p>
          {/if}
        </StatPanel>
      </div>
      <div class="row row--lists grow">
        <StatPanel fill title="Les plus économes" sub="espace économisé · top {top.length}">
          <ol class="rank fill-scroll">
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
        <StatPanel fill title="Fichiers à faible gain" sub="{low.count} sous 15 %">
          {#if low.count}
            <ul class="lowlist fill-scroll">
              {#each low.files as r (r.name + r.encoded_at)}
                <li><span class="rank-name" title={r.name}>{r.name}</span><span>−{frNum(r.ratio_pct, 0)} %</span><span>{formatSize(r.original_mb)}</span></li>
              {/each}
            </ul>
            <p class="idea">
              Piste : copier au lieu d'encoder quand le gain estimé est sous 15 %.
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


{#if sesMenu}
  {@const m = sesMenu}
  <Menu x={m.x} y={m.y} onclose={() => (sesMenu = null)} label="Session du {formatDateTimeFr(m.s.date)}" class="ctx-menu">
    <div class="ctx-filename"><span class="truncate">Session du {formatDateTimeFr(m.s.date)}</span></div>
    <div class="ctx-detect-info">{sesFiles(m.s.files)} · {formatSize(m.s.saved_mb)} économisés</div>
    <MenuSeparator />
    <MenuItem danger title="Suppression définitive, après confirmation" onclick={() => askDelete(m.s)}>
      <Trash2 class="ico-sm shrink-0" /> Supprimer cette session…
    </MenuItem>
  </Menu>
{/if}
{#if delTarget}
  {@const t = delTarget}
  <DeleteConfirm
    copy={deleteCopy("encode", 1, { files: t.files, range: [sesDay(t.date), sesDay(t.date)] })}
    items={[`${formatDateTimeFr(t.date)} · ${sesFiles(t.files)} · ${formatSize(t.saved_mb)}`]}
    busy={deleting}
    error={deleteError}
    onconfirm={confirmDelete}
    oncancel={() => { if (!deleting) delTarget = null; }}
  />
{/if}
<style>
  /* Maquette L5-10 : chiffres et blocs en cartes (couche 1, filet, rayon) séparées par un écart de 12 px. */
  .sd { display: flex; flex-direction: column; min-width: 0; min-height: 0; flex: 1 1 auto; background: var(--color-layer-0); }
  /* Base 0 : une page longue défile, au lieu d'écraser la barre d'onglets. */
  .sd-body { container-type: inline-size; flex: 1 1 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--sp-5); padding: var(--sp-5) var(--sp-7) var(--sp-6); box-sizing: border-box; }
  .kpis, .row, .col, .solo { gap: var(--sp-5); }
  .kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .row { display: grid; min-width: 0; }
  .col { display: flex; flex-direction: column; min-width: 0; }
  /* Colonne de droite (Qualité) : le premier bloc (histogramme) prend la hauteur, le second garde la sienne. */
  .col > :global(.sp:first-child) { flex: 1 1 0; }
  .row--settings { grid-template-columns: minmax(0, 1fr); }
  /* Activité · cumul · températures, à largeur égale ; sous 1440 px, les températures passent dessous, sur toute la
     largeur ; sous 960 px (le calendrier ne tient plus dans une moitié), un bloc par ligne. */
  .row--activity { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  @container (max-width: 1440px) {
    .row--activity { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .row--activity > :global(.sp:last-child) { grid-column: 1 / -1; --tp-dir: row; }
  }
  .row--vol { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .row--quality { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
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
  .dot--accent { background: var(--color-accent-fill); }
  .dot--accent2 { background: var(--color-accent2); }
  .dot--warn { background: var(--color-warning); }
  /* Vue d'ensemble : les bandeaux gardent leur hauteur, la dernière rangée prend le reste de la fenêtre. */
  .kpis, .minor, .act { flex: none; }
  /* Rangées qui se partagent la hauteur restante ; sous leur minimum, la page défile (petite fenêtre). */
  .row--vol, .grow { flex: 1 1 0; min-height: calc(var(--ctl-h-md) * 9); grid-template-rows: minmax(0, 1fr); }
  /* « Volume et qualité » n'est jamais coupé : il fixe la hauteur minimale de la rangée. Le tableau des sessions n'y
     compte pas (`contain`), il défile dans la hauteur obtenue. */
  .row--vol { grid-template-rows: minmax(auto, 1fr); flex-shrink: 0; }
  .row--vol .fill-scroll { contain: size; }
  /* Réglages : le tableau (8 lignes au plus) est affiché en entier ; les listes prennent le reste, et la page défile
     quand il n'en reste pas assez. */
  .row--settings.grow { flex: none; min-height: 0; grid-template-rows: auto; }
  .row--settings .fill-scroll { flex: none; }
  .row--lists.grow { min-height: calc(var(--ctl-h-md) * 10); }

  /* Zone qui prend le reste d'un bloc `fill` : sa hauteur vient de la mise en page (enfant en absolu), jamais du
     graphique qu'elle contient — d'où une mesure stable, passée au graphique. */
  .fill { position: relative; flex: 1 1 0; min-height: calc(var(--ctl-h-md) * 4); }
  .fill > div { position: absolute; inset: 0; }
  /* Liste ou tableau qui défile dans son bloc au lieu d'allonger la page. */
  .fill-scroll { flex: 1 1 0; min-height: 0; overflow-y: auto; }
  .dt-wrap.fill-scroll { max-height: none; }
  .q-empty {
    flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--sp-3);
    text-align: center; font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .q-empty b { font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .q-empty :global(.btn) { margin-top: var(--sp-3); }

  /* Chiffres secondaires : une ligne compacte sous les 4 chiffres principaux. */
  .minor {
    display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-3) var(--sp-7);
    padding: var(--sp-3) var(--sp-5); background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
    font-size: var(--fs-xs); font-variant-numeric: tabular-nums;
  }
  .mi { display: inline-flex; align-items: baseline; gap: var(--sp-3); white-space: nowrap; }
  .mi-l { color: var(--color-subtext); }
  .mi-v { font-weight: 600; color: var(--color-text); }
  .mi-v--idle { font-weight: 400; color: var(--color-subtext2); }
  .mi-n, .mi-d, .mi-foot { color: var(--color-subtext2); }
  .mi-d--up { color: var(--color-success); }
  .mi-d--down { color: var(--color-danger); }
  .mi-foot { margin-left: auto; font-size: var(--fs-2xs); }

  .legend b { font-weight: 600; color: var(--color-text); }
  .legend--split { justify-content: space-between; font-size: var(--fs-xs); }
  .legend--split span:first-child { color: var(--color-subtext); }
  .lg-item { display: inline-flex; align-items: center; gap: var(--sp-2); margin-right: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
  .lg-item .dot { margin-left: 0; }
  .lg-none { font-size: var(--fs-xs); color: var(--color-subtext2); margin-right: var(--sp-4); }
  .vq-none { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .vq-none span { color: var(--color-subtext2); }
  .records { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-6); padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }
  .rec { display: flex; flex-direction: column; gap: 1px; min-width: 0; font-variant-numeric: tabular-nums; }
  .rec-l { font-size: var(--fs-2xs); color: var(--color-subtext); }
  .rec-v { font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .rec-s { font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  /* Dernières sessions : économisé en barre, sessions sans gain (copies) en retrait. */
  .ses-hide { display: flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-2xs); color: var(--color-subtext); white-space: nowrap; }
  .ses-sub { font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; }
  .ses-bar { width: 32%; min-width: calc(var(--ctl-h-md) * 4); }
  /* Sept colonnes dans une moitié de page : marges resserrées, pour que la dernière reste visible. */
  .dt--ses :is(th, td) { padding-inline: var(--sp-3); }
  .dt--ses .ses-bar { width: 26%; min-width: calc(var(--ctl-h-md) * 3); }
  .ses-idle td { color: var(--color-subtext2); }
  .ses-foot { display: flex; justify-content: flex-end; margin-top: var(--sp-3); }
  .ses-foot :global(.btn) { gap: var(--sp-2); }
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

  /* Petite fenêtre : un bloc par ligne, la page défile ; le tableau des réglages garde ses neuf colonnes visibles. */
  @container (max-width: 960px) {
    .row--activity, .row--vol, .row--quality, .row--lists { grid-template-columns: minmax(0, 1fr); }
    .row--vol, .row--quality.grow, .row--lists.grow { flex: none; }
    .row--vol { grid-template-rows: auto calc(var(--ctl-h-md) * 10); }
    .row--quality { grid-template-rows: calc(var(--ctl-h-md) * 10) auto; }
    .row--lists { grid-template-rows: calc(var(--ctl-h-md) * 10) auto; }
    .col > :global(.sp:first-child) { flex: none; }
    .row--quality .fill { min-height: calc(var(--ctl-h-md) * 5); }
    .dt--set :is(th, td) { padding-inline: var(--sp-1) var(--sp-2); }
    .dt--set .ses-bar { width: 14%; min-width: calc(var(--ctl-h-md) * 2); }
  }
</style>
