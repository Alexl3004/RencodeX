<!--
  StatsDashboard.svelte — Statistiques › Encodage, dans le cadre commun (StatsFrame) : quatre onglets (Vue d'ensemble · Qualité · Réglages et fichiers · Machine).

  Ce composant ne calcule rien d'autre que des choix d'affichage : tous les chiffres viennent de `dashboardModel.ts`
  (pur, testé). Période et codec sont ceux de `statsView` (partagés avec les autres pages Statistiques) ; les écarts
  « vs période précédente » n'apparaissent que lorsqu'une période bornée est choisie ET que la précédente contient des
  fichiers : jamais de pourcentage inventé. Calendrier et courbe cumulée ont leur propre fenêtre de temps (18 semaines,
  90 jours) et ne suivent pas le filtre de période.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { resetChartIntro } from "#lib/actions/chartIntro";
  import { Button, Menu, MenuItem, MenuSeparator, Switch } from "#components/base";
  import { ChevronRight, Trash2 } from "@lucide/svelte";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import DeleteConfirm from "./parts/DeleteConfirm.svelte";
  import { deleteCopy } from "#lib/stores/app/historyDelete";
  import { windows } from "#lib/stores/app/windows.svelte";
  import DashEmpty from "./parts/DashEmpty.svelte";
  import MachineTab from "./MachineTab.svelte";
  import StatsFrame from "./parts/StatsFrame.svelte";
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
  import { formatDateTimeFr, formatSize, formatTime, formatVariation, frNum, plural } from "#lib/utils";
  import { noGainSessions } from "#lib/stores/app/noGainSessions.svelte";

  // Ouverture de la page : les graphiques rejouent leur tracé d'entrée (une fois chacun, voir chartIntro).
  resetChartIntro();

  let { actions }: { actions?: Snippet } = $props();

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

  /** Les 4 premiers chiffres en grand, l'espace économisé d'abord ; les 4 autres dans le panneau Activité. */
  const heroKpis = $derived([kpis[1]!, kpis[0]!, kpis[2]!, kpis[3]!]);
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

<StatsFrame section="encodage" label="Encodage" {actions} tabs={STATS_TABS} tab={active} ontab={(id) => statsModalUi.setTab(id)}
  title={!stats.loaded ? "Lecture des statistiques…" : s.files ? `${formatSize(s.savedMb, 0)} économisés` : all.length ? "Aucun encodage pour ces filtres" : "Aucun encodage enregistré"}
  detail={s.files ? [`${s.files} ${s.files > 1 ? "fichiers encodés" : "fichier encodé"}`, s.avgGain !== null ? `${fmtPct(s.avgGain)} plus ${s.files > 1 ? "légers" : "léger"} en moyenne` : ""].filter(Boolean).join(", ") : ""}>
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
      <div class="spg-kpis">
        {#each heroKpis as k (k.label)}
          <KpiCard {...k} hero />
        {/each}
      </div>
      <div class="spg-row" style:--cols="repeat(3, minmax(0, 1fr))">
        <StatPanel title="Activité" sub="Go économisés par jour. Cliquez un jour pour son détail.">
          <ActivityHeatmap model={heat} selected={selDay} onselect={(d, a) => { selDay = d; dayAnchor = a; }} />
          <div class="blocks">
            <div>
              <div class="block-head"><span>Volume traité</span><span>{formatSize(s.originalMb, 0)} → {formatSize(s.encodedMb, 0)}</span></div>
              <StackedBar label="Volume conservé et économisé" segments={[{ pct: keptPct, tone: "muted" }, { pct: 100 - keptPct, tone: "accent" }]} />
              <div class="legend"><span>gardé {frNum(keptPct, 1)} %</span><span>économisé {frNum(100 - keptPct, 1)} %</span></div>
            </div>
            <div>
              <div class="block-head"><span>Répartition</span><span>{plural(split2.total, "fichier")}</span></div>
              <StackedBar label="Répartition HEVC, H.264 et copies" segments={splitParts.map((p) => ({ pct: (p.n / split2.total) * 100, tone: p.tone, label: p.label }))} />
              <div class="legend">{#each splitParts as p (p.label)}<span class="lg-item"><i class="dot dot--{p.tone}"></i>{p.label} {p.n}</span>{/each}</div>
            </div>
          </div>
          <dl class="facts">
            {#each minorKpis as k (k.label)}
              <div><dt>{k.label}</dt><dd>{k.value}{#if k.note}<span>{k.note}</span>{/if}{#if k.delta}<span class={`d--${k.tone}`} title={k.deltaTitle}>{k.delta}</span>{/if}</dd></div>
            {/each}
            {#if heaviest}<div><dt>Plus lourd</dt><dd title={heaviest.name}>{formatSize(heaviest.original_mb)}<span>→ {formatSize(heaviest.encoded_mb)}</span></dd></div>{/if}
            {#if bestGain}<div><dt>Meilleure compression</dt><dd title={bestGain.name}>−{frNum(bestGain.ratio_pct, 1)} %<span>{bestGain.name}</span></dd></div>{/if}
          </dl>
        </StatPanel>
        <StatPanel title="Go économisés cumulés" sub="Au rythme des 30 derniers jours : ≈ +{formatSize(cum.paceGbPerDay * cum.horizonDays * 1024)}">
          <div class="spg-fill" bind:clientHeight={cumH}><div><CumulativeChart model={cum} marker={dayMarker} {now} height={Math.max(140, cumH)} onselect={(d, a) => { selDay = d === null ? null : dayKeyAt(now, d); dayAnchor = a; }} /></div></div>
        </StatPanel>
        <div class="spg-wide spg-col">
        <StatPanel title="Dernières sessions">
          {#snippet actions()}
            <Button variant="ghost" size="sm" onclick={() => windows.open({ id: "stats-history" })}>Tout l'historique</Button>
          {/snippet}
          {#if sessions.length}
            <div class="dt-wrap spg-scroll ses">
              <table class="dt dt--ses">
                <thead><tr><th>Jour</th><th class="dt-r w1">Fichiers</th><th class="spg-bar">Économisé</th><th class="dt-r">Variation</th><th class="dt-r w2">Durée</th>{#if sessionsVmaf}<th class="dt-r w2">VMAF</th>{/if}<th class="dt-r w2">Codec</th></tr></thead>
                <tbody>
                  {#each sessions as x, i (x.date + i)}
                    <tr class:spg-idle={x.saved_mb <= 0} oncontextmenu={(e) => openSesMenu(e, x)}>
                      <td class="dt-text">{sessionDate(x.date)}</td>
                      <td class="dt-r w1">{x.files}</td>
                      <td class="spg-bar"><BarCell pct={(Math.max(0, x.saved_mb) / sessionsMaxSaved) * 100} label={formatSize(x.saved_mb, 0)} /></td>
                      <td class="dt-r">{formatVariation(x.ratio_pct)}</td>
                      <td class="dt-r w2">{formatTime(x.encode_secs)}</td>
                      {#if sessionsVmaf}<td class="dt-r w2">{x.quality_metric === "vmaf" && x.quality_score !== undefined ? frNum(x.quality_score, 1) : "—"}</td>{/if}
                      <td class="dt-r w2">{codecLabel(x.video_codec)}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {:else}
            <p class="spg-none">{noGainCount > 0 ? "Aucune session avec gain sur cette période." : "Aucune session sur cette période."}</p>
          {/if}
          {#if noGainCount > 0}
            <label class="spg-foot ses-hide" title="Copies et remux : la taille ne change pas">
              <span>Masquer les sessions sans gain ({noGainCount})</span>
              <Switch checked={noGainSessions.hidden} onchange={(on) => noGainSessions.setHidden(on)} label="Masquer les sessions sans gain" />
            </label>
          {/if}
        </StatPanel>
        </div>
      </div>
      <DayDetailPanel detail={dayInfo} anchor={dayAnchor} onclose={() => { selDay = null; dayAnchor = null; }} />
    {:else if active === "quality"}
      <div class="spg-kpis">
        <KpiCard hero label="Fichiers notés" value={String(vmafs.length)} note={`sur ${s.files}`} />
        <KpiCard hero label="VMAF moyen" value={vmafs.length && s.avgVmaf !== null ? frNum(s.avgVmaf, 1) : "—"} />
        <KpiCard hero label="Minimum" value={vmafs.length && s.minVmaf !== null ? frNum(s.minVmaf, 1) : "—"} />
        <KpiCard hero label={`Sous ${VMAF_THRESHOLD}`} value={vmafs.length ? String(belowThreshold) : "—"} note={vmafs.length ? (belowThreshold > 1 ? "fichiers" : "fichier") : undefined} />
      </div>
      <div class="spg-row" style:--cols={points.length ? "repeat(3, minmax(0, 1fr))" : "repeat(2, minmax(0, 1fr))"}>
        <StatPanel title="Distribution des gains" sub={s.avgGain !== null ? `Moyenne ${fmtPct(s.avgGain)}${s.medianGain !== null ? `, médiane ${fmtPct(s.medianGain)}` : ""}` : undefined}>
          <div class="spg-fill" bind:clientHeight={histH}><div><GainHistogram model={hist} height={Math.max(160, histH)} /></div></div>
        </StatPanel>
        {#if points.length}
          <StatPanel title="CQ et qualité" sub={`${plural(points.length, "fichier")} ${points.length > 1 ? "notés" : "noté"} en VMAF`}>
            <div class="spg-fill" bind:clientHeight={scatterH}><div><QualityScatter {points} {fit} {note} height={Math.max(160, scatterH)} /></div></div>
          </StatPanel>
          <div class="spg-wide spg-col">
            <StatPanel title="Qualité par préréglage et par codec" sub="VMAF : moitié centrale des fichiers, médiane, nombre">
              {#if boxes.byPreset.length + boxes.byCodec.length}
                <BoxPlots rows={[...boxes.byPreset, ...boxes.byCodec]} rowHeight={32} />
              {:else}
                <p class="spg-none">Apparaît dès que des fichiers sont notés.</p>
              {/if}
            </StatPanel>
          </div>
        {:else}
          <StatPanel title="CQ et qualité">
            <div class="q-empty">
              <b>Aucun fichier noté en VMAF</b>
              <span>Activez le score de qualité pour comparer CQ et qualité perçue, et voir le VMAF par préréglage et par codec.</span>
              <Button variant="secondary" size="sm" onclick={() => windows.open({ id: "encoding-verify" })}>Ouvrir la vérification des encodages</Button>
            </div>
          </StatPanel>
        {/if}
      </div>
    {:else}
      <div class="spg-row" style:--cols="minmax(0, 1.5fr) minmax(0, 1fr)">
        <StatPanel title="Par réglages" sub="Les {groups.length} plus utilisés">
          {#if groups.length}
            <div class="dt-wrap spg-scroll">
              <table class="dt dt--set">
                <thead>
                  <tr><th>Réglage</th><th class="dt-r">Fichiers</th><th class="spg-bar">Gain moyen</th><th class="spg-bar">Vitesse</th><th class="dt-r">Source moy.</th><th class="dt-r">Sortie moy.</th><th class="dt-r">Économisé</th>{#if groupsVmaf}<th class="dt-r">VMAF</th>{/if}<th class="dt-r">Durée moy.</th></tr>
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
            <p class="spg-none">Pas encore de fichier avec CQ et préréglage enregistrés sur cette période.</p>
          {/if}
        </StatPanel>
        <div class="spg-col">
        <StatPanel title="Les plus économes" sub="Par espace économisé">
          <ol class="rank spg-scroll">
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
        <StatPanel title="Fichiers à faible gain" sub={low.count ? `${low.count} sous 15 %` : undefined}>
          {#if low.count}
            <ul class="lowlist spg-scroll">
              {#each low.files as r (r.name + r.encoded_at)}
                <li><span class="rank-name" title={r.name}>{r.name}</span><span>−{frNum(r.ratio_pct, 0)} %</span><span>{formatSize(r.original_mb)}</span></li>
              {/each}
            </ul>
            <p class="spg-foot">
              Piste : copier au lieu d'encoder quand le gain estimé est sous 15 %.<br />
              {low.count} fichier{low.count > 1 ? "s" : ""} · ≈ {frNum(low.encodeHours, 1)} h d'encodage sur la période
            </p>
          {:else}
            <p class="spg-none">Aucun fichier sous 15 % de gain sur cette période.</p>
          {/if}
        </StatPanel>
        </div>
      </div>
    {/if}
</StatsFrame>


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
  .blocks { display: flex; flex-direction: column; gap: var(--sp-5); margin: var(--sp-5) 0; }
  .block-head { display: flex; justify-content: space-between; gap: var(--sp-4); margin-bottom: var(--sp-2); font-size: var(--fs-sm); color: var(--color-text); }
  .block-head span + span { font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .legend { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--sp-1) var(--sp-5); margin-top: var(--sp-2); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .lg-item { display: inline-flex; align-items: center; gap: var(--sp-3); }
  .dot { width: var(--sp-4); height: var(--sp-4); border-radius: var(--sp-1); }
  .dot--muted { background: var(--color-muted); }
  .dot--accent2 { background: var(--color-accent2); }
  .dot--warn { background: var(--color-warning); }

  /* Autres chiffres de la période : libellé à gauche, valeur puis contexte à droite. */
  .facts { flex: 1 0 auto; display: flex; flex-direction: column; margin: 0; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
  .facts > div { flex: 1 0 auto; display: flex; align-items: center; justify-content: space-between; gap: var(--sp-5); min-height: var(--ctl-h-md); max-height: calc(var(--ctl-h-lg) * 1.5); border-top: 1px solid var(--color-border); }
  .facts dt { flex: none; color: var(--color-subtext); }
  .facts dd { min-width: 0; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .facts dd span { margin-left: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
  .facts dd .d--up { color: var(--color-success); }
  .facts dd .d--down { color: var(--color-danger); }

  /* Dernières sessions : les colonnes secondaires apparaissent quand le panneau est assez large. */
  .ses { container: ses / inline-size; }
  @container ses (max-width: 620px) { .w2 { display: none; } }
  @container ses (max-width: 380px) { .w1 { display: none; } }
  .ses-hide { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); }

  .q-empty {
    flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--sp-3);
    text-align: center; font-size: var(--fs-sm); color: var(--color-subtext);
  }
  .q-empty b { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .q-empty :global(.btn) { margin-top: var(--sp-3); }

  .rank, .lowlist { list-style: none; margin: 0; padding: 0; --spg-min: calc(var(--ctl-h-lg) * 4); }
  .rank li, .lowlist li { display: grid; align-items: center; gap: var(--sp-4); min-height: 36px; border-top: 1px solid var(--color-border); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .rank li { grid-template-columns: var(--sp-6) minmax(0, 1fr) minmax(0, 0.8fr) 48px; }
  .lowlist li { grid-template-columns: minmax(0, 1fr) 52px 80px; }
  .rank-n, .rank-gain, .lowlist li > :nth-child(n + 2) { text-align: right; }
  .rank-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .dt--set .spg-bar { width: 16%; min-width: calc(var(--ctl-h-md) * 3); }
</style>
