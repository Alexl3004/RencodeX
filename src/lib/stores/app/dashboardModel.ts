// ─────────────────────────────────────────────────────────────────────────────
// dashboardModel.ts — calculs purs du tableau de bord Statistiques (sans DOM ni Svelte, testable seul).
//
// Entrée : les lignes de `encoded_files` (une par fichier encodé) ; l'heure courante est toujours PASSÉE en
// paramètre (`now`, en ms) pour que les tests restent déterministes. Aucune de ces fonctions ne lit un store.
//
// Règles de lecture des lignes :
//   · « encodé » = `video_mode` différent de « copy » et `original_mb > 0` (les anciennes lignes, `video_mode` vide,
//     comptent comme encodées) ;
//   · le nuage CQ ↔ qualité et les boîtes VMAF n'utilisent que les lignes notées en VMAF (`quality_metric` « vmaf »,
//     score non nul) ; le SSIM (0–1) n'est pas comparable et est ignoré ici ;
//   · une valeur absente reste absente (`null`) : jamais de 0 inventé pour une moyenne sans données.
// ─────────────────────────────────────────────────────────────────────────────

import { speedX, type EncodedFileRow } from "#lib/stores/files/encodedFiles";

const DAY = 86_400_000;

/** Seuil de qualité VMAF repris par défaut par la vérification (zone « sous le seuil » des graphiques). */
export const VMAF_THRESHOLD = 93;
/** Gain en dessous duquel un fichier est jugé « déjà efficace » (candidat à la copie plutôt qu'à l'encodage). */
export const LOW_GAIN_PCT = 15;

export type Row = EncodedFileRow;

export const isEncoded = (r: Row): boolean => r.video_mode !== "copy" && r.original_mb > 0;
export const isCopy = (r: Row): boolean => r.video_mode === "copy" && r.original_mb > 0;
export const codecOf = (r: Row): "hevc" | "h264" => (r.video_codec === "h264" ? "h264" : "hevc");
export const vmafOf = (r: Row): number | null =>
  r.quality_metric === "vmaf" ? (r.quality_score ?? null) : null;
const savedMb = (r: Row): number => Math.max(0, r.original_mb - r.encoded_mb);

// ─── Statistiques de base ────────────────────────────────────────────────────

export function mean(xs: readonly number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

/** Quantile `q` (0–1) d'une liste TRIÉE, par interpolation linéaire. `null` si la liste est vide. */
export function quantile(sorted: readonly number[], q: number): number | null {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * Math.min(1, Math.max(0, q));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export interface BoxStats { min: number; q1: number; median: number; q3: number; max: number; count: number }

export function boxStats(values: readonly number[]): BoxStats | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return {
    min: s[0], q1: quantile(s, 0.25)!, median: quantile(s, 0.5)!, q3: quantile(s, 0.75)!, max: s[s.length - 1], count: s.length,
  };
}

/** Variation en % de `cur` par rapport à `prev` ; `null` si la période précédente est vide (rien à comparer). */
export function deltaPct(cur: number, prev: number): number | null {
  return prev > 0 ? ((cur - prev) / prev) * 100 : null;
}

// ─── Périodes ────────────────────────────────────────────────────────────────

/** Lignes des `days` derniers jours et des `days` jours d'avant (mêmes durées, pour comparer). */
export function splitPeriod(rows: readonly Row[], now: number, days: number): { current: Row[]; previous: Row[] } {
  const cut = now - days * DAY;
  const cut2 = now - 2 * days * DAY;
  const current: Row[] = [];
  const previous: Row[] = [];
  for (const r of rows) {
    const t = new Date(r.encoded_at).getTime();
    if (!isFinite(t) || t > now) continue;
    if (t >= cut) current.push(r);
    else if (t >= cut2) previous.push(r);
  }
  return { current, previous };
}

export interface Summary {
  files: number;
  originalMb: number;
  encodedMb: number;
  savedMb: number;
  avgGain: number | null;
  medianGain: number | null;
  totalSecs: number;
  avgSecs: number | null;
  avgSpeed: number | null;
  avgVmaf: number | null;
  minVmaf: number | null;
  vmafCount: number;
  copies: number;
}

export function summarize(rows: readonly Row[]): Summary {
  const enc = rows.filter(isEncoded);
  const gains = enc.map((r) => r.ratio_pct).sort((a, b) => a - b);
  const secs = enc.map((r) => r.encode_secs).filter((s) => s > 0);
  const speeds = enc.map(speedX).filter((x): x is number => x !== null);
  const vm = enc.map(vmafOf).filter((x): x is number => x !== null);
  return {
    files: enc.length,
    originalMb: enc.reduce((a, r) => a + r.original_mb, 0),
    encodedMb: enc.reduce((a, r) => a + r.encoded_mb, 0),
    savedMb: enc.reduce((a, r) => a + savedMb(r), 0),
    avgGain: mean(gains),
    medianGain: quantile(gains, 0.5),
    totalSecs: secs.reduce((a, b) => a + b, 0),
    avgSecs: mean(secs),
    avgSpeed: mean(speeds),
    avgVmaf: mean(vm),
    minVmaf: vm.length ? Math.min(...vm) : null,
    vmafCount: vm.length,
    copies: rows.filter(isCopy).length,
  };
}

/** Valeur de `pick` pour chacune des `weeks` dernières semaines (la plus ancienne d'abord) ; 0 si la semaine est vide. */
export function weeklySeries(rows: readonly Row[], now: number, weeks: number, pick: (week: Row[]) => number | null): number[] {
  const buckets: Row[][] = Array.from({ length: weeks }, () => []);
  for (const r of rows) {
    const age = Math.floor((now - new Date(r.encoded_at).getTime()) / (7 * DAY));
    if (age >= 0 && age < weeks) buckets[weeks - 1 - age].push(r);
  }
  return buckets.map((b) => (b.length ? (pick(b) ?? 0) : 0));
}

// ─── Calendrier d'activité ───────────────────────────────────────────────────

/** `files` : fichiers encodés ce jour-là (copies comprises : c'est de l'activité, même sans gain). */
export interface HeatCell { col: number; row: number; date: string; savedMb: number; files: number; level: 0 | 1 | 2 | 3 | 4 }
export interface Heatmap {
  cells: HeatCell[];
  /** Mois affiché au-dessus de la première colonne où il apparaît ; omis s'il chevaucherait le suivant. */
  months: { col: number; month: number }[];
  weeks: number;
  activeDays: number;
  /** Jours couverts par le calendrier (de la 1re case à aujourd'hui). */
  spanDays: number;
  best: { date: string; savedMb: number } | null;
  longestStreak: number;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** Clé de jour en heure LOCALE (« 2026-11-05 »). */
export const dayKey = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Clé du jour situé `day` jours avant (≤ 0) ou après aujourd'hui : même repère que `Cumulative.points[].day`. */
export function dayKeyAt(now: number, day: number): string {
  const d = new Date(now);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + day);
  return dayKey(d);
}

export function heatmap(rows: readonly Row[], now: number, weeks = 18): Heatmap {
  const today = new Date(now);
  today.setHours(12, 0, 0, 0);
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7) - (weeks - 1) * 7);

  const perDay = new Map<string, number>();
  const filesPerDay = new Map<string, number>();
  for (const r of rows) {
    const k = dayKey(new Date(r.encoded_at));
    if (isEncoded(r) || isCopy(r)) filesPerDay.set(k, (filesPerDay.get(k) ?? 0) + 1);
    if (!isEncoded(r)) continue;
    perDay.set(k, (perDay.get(k) ?? 0) + savedMb(r));
  }

  const nonZero = [...perDay.values()].filter((v) => v > 0).sort((a, b) => a - b);
  const [q1, q2, q3] = [0.25, 0.5, 0.75].map((q) => quantile(nonZero, q) ?? 0);
  const level = (v: number): HeatCell["level"] => (v <= 0 ? 0 : v <= q1 ? 1 : v <= q2 ? 2 : v <= q3 ? 3 : 4);

  const cells: HeatCell[] = [];
  const months: Heatmap["months"] = [];
  let lastMonth = -1;
  let active = 0, streak = 0, longest = 0;
  let best: Heatmap["best"] = null;
  for (let c = 0; c < weeks; c++) {
    const colStart = new Date(monday);
    colStart.setDate(monday.getDate() + c * 7);
    if (colStart.getMonth() !== lastMonth) {
      // Un nom de mois couvre deux colonnes : un premier mois réduit à une semaine laisse la place au suivant.
      if (months.length > 0 && c - months[months.length - 1].col < 2) months.pop();
      months.push({ col: c, month: colStart.getMonth() });
      lastMonth = colStart.getMonth();
    }
    for (let r = 0; r < 7; r++) {
      const d = new Date(colStart);
      d.setDate(colStart.getDate() + r);
      if (d.getTime() > today.getTime()) continue;
      const key = dayKey(d);
      const v = perDay.get(key) ?? 0;
      cells.push({ col: c, row: r, date: key, savedMb: v, files: filesPerDay.get(key) ?? 0, level: level(v) });
      if (v > 0) { active++; streak++; longest = Math.max(longest, streak); if (!best || v > best.savedMb) best = { date: key, savedMb: v }; }
      else streak = 0;
    }
  }
  return { cells, months, weeks, activeDays: active, spanDays: cells.length, best, longestStreak: longest };
}

// ─── Gain cumulé et projection ───────────────────────────────────────────────

export interface Cumulative {
  /** Go économisés cumulés, un point par jour, du plus ancien (`day` = −(days−1)) à aujourd'hui (`day` = 0). */
  points: { day: number; gb: number }[];
  totalGb: number;
  /** Rythme des 30 derniers jours, en Go par jour. */
  paceGbPerDay: number;
  horizonDays: number;
  projectedGb: number;
  /** Fourchette de la projection : 70 % à 130 % du rythme observé. */
  projectedLowGb: number;
  projectedHighGb: number;
}

export function cumulative(rows: readonly Row[], now: number, days = 90, horizonDays = 30): Cumulative {
  const today = new Date(now);
  today.setHours(12, 0, 0, 0);
  const perDay = new Map<string, number>();
  for (const r of rows) {
    if (!isEncoded(r)) continue;
    const k = dayKey(new Date(r.encoded_at));
    perDay.set(k, (perDay.get(k) ?? 0) + savedMb(r) / 1024);
  }
  const points: Cumulative["points"] = [];
  let acc = 0;
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    acc += perDay.get(dayKey(d)) ?? 0;
    points.push({ day: i === 0 ? 0 : -i, gb: acc });
  }
  const span = Math.min(30, points.length - 1);
  const pace = span > 0 ? (acc - points[points.length - 1 - span].gb) / span : 0;
  return {
    points, totalGb: acc, paceGbPerDay: pace, horizonDays,
    projectedGb: acc + pace * horizonDays,
    projectedLowGb: acc + pace * horizonDays * 0.7,
    projectedHighGb: acc + pace * horizonDays * 1.3,
  };
}

// ─── Détail d'un jour (clic sur une case du calendrier) ──────────────────────

export interface DayFile { name: string; originalMb: number; encodedMb: number; savedMb: number; ratioPct: number }
export interface DayDetail {
  /** Clé de jour locale (« 2026-11-05 »). */
  date: string;
  /** Décalage en jours par rapport à aujourd'hui (≤ 0), même repère que `Cumulative.points[].day`. */
  day: number;
  savedMb: number;
  /** Go cumulés à la fin de ce jour ; `null` si le jour sort de la fenêtre du graphique. */
  cumulativeGb: number | null;
  /** Fichiers encodés ce jour-là, du plus gros gain au plus petit. */
  files: DayFile[];
  /** Fichiers simplement copiés (remux) ce jour-là : aucun gain, mais de l'activité. */
  copyCount: number;
}

export function dayDetail(rows: readonly Row[], date: string, now: number, days = 90): DayDetail {
  const today = new Date(now);
  today.setHours(12, 0, 0, 0);
  const day = Math.round((new Date(`${date}T12:00:00`).getTime() - today.getTime()) / DAY);
  const files: DayFile[] = [];
  let copyCount = 0;
  for (const r of rows) {
    if (dayKey(new Date(r.encoded_at)) !== date) continue;
    if (isEncoded(r)) files.push({ name: r.name, originalMb: r.original_mb, encodedMb: r.encoded_mb, savedMb: savedMb(r), ratioPct: r.ratio_pct });
    else if (isCopy(r)) copyCount++;
  }
  files.sort((a, b) => b.savedMb - a.savedMb);
  const cumulativeGb = cumulative(rows, now, days).points.find((p) => p.day === day)?.gb ?? null;
  return { date, day, savedMb: files.reduce((a, f) => a + f.savedMb, 0), cumulativeGb, files, copyCount };
}

// ─── Nuage CQ ↔ VMAF ────────────────────────────────────────────────────────

export interface ScatterPoint { crf: number; score: number; originalMb: number; preset: string }
export interface LineFit { slope: number; intercept: number }

export function scatterPoints(rows: readonly Row[]): ScatterPoint[] {
  const out: ScatterPoint[] = [];
  for (const r of rows) {
    const s = vmafOf(r);
    if (isEncoded(r) && r.crf > 0 && s !== null) out.push({ crf: r.crf, score: s, originalMb: r.original_mb, preset: r.preset });
  }
  return out;
}

/** Droite des moindres carrés (score en fonction du CQ) ; `null` sous 3 points ou si tous ont le même CQ. */
export function fitLine(points: readonly ScatterPoint[]): LineFit | null {
  if (points.length < 3) return null;
  const mx = points.reduce((a, p) => a + p.crf, 0) / points.length;
  const my = points.reduce((a, p) => a + p.score, 0) / points.length;
  const sxx = points.reduce((a, p) => a + (p.crf - mx) ** 2, 0);
  if (sxx === 0) return null;
  const slope = points.reduce((a, p) => a + (p.crf - mx) * (p.score - my), 0) / sxx;
  return { slope, intercept: my - slope * mx };
}

export const predictScore = (fit: LineFit, crf: number): number => fit.intercept + fit.slope * crf;

/** Gain moyen des fichiers encodés à ce CQ ; `null` s'il n'y en a aucun. */
export function meanGainAtCrf(rows: readonly Row[], crf: number): number | null {
  return mean(rows.filter((r) => isEncoded(r) && r.crf === crf).map((r) => r.ratio_pct));
}

// ─── Histogramme des gains et boîtes VMAF ────────────────────────────────────

export interface GainHistogram {
  /** 9 tranches de 10 points (0–10 … 80–90 ; un gain ≥ 90 tombe dans la dernière). */
  bins: { from: number; count: number }[];
  count: number;
  mean: number | null;
  median: number | null;
  p90: number | null;
}

export function gainHistogram(rows: readonly Row[]): GainHistogram {
  const gains = rows.filter(isEncoded).map((r) => Math.max(0, r.ratio_pct));
  const bins = Array.from({ length: 9 }, (_, i) => ({ from: i * 10, count: 0 }));
  for (const g of gains) bins[Math.min(8, Math.floor(g / 10))].count++;
  const sorted = [...gains].sort((a, b) => a - b);
  return { bins, count: gains.length, mean: mean(gains), median: quantile(sorted, 0.5), p90: quantile(sorted, 0.9) };
}

export interface BoxRow { label: string; stats: BoxStats }

/** Boîtes VMAF par préréglage puis par codec (les groupes sans fichier noté sont omis). */
export function vmafBoxes(rows: readonly Row[]): { byPreset: BoxRow[]; byCodec: BoxRow[] } {
  const scored = rows.filter((r) => isEncoded(r) && vmafOf(r) !== null);
  const presets = [...new Set(scored.map((r) => r.preset).filter(Boolean))].sort();
  const byPreset = presets.flatMap((p) => {
    const s = boxStats(scored.filter((r) => r.preset === p).map((r) => vmafOf(r)!));
    return s ? [{ label: p, stats: s }] : [];
  });
  const byCodec = (["hevc", "h264"] as const).flatMap((c) => {
    const s = boxStats(scored.filter((r) => codecOf(r) === c).map((r) => vmafOf(r)!));
    return s ? [{ label: c === "hevc" ? "H.265" : "H.264", stats: s }] : [];
  });
  return { byPreset, byCodec };
}

/** Bande de qualité d'un score VMAF : sous 90 mauvaise, jusqu'au seuil moyenne, au-dessus bonne. */
export const qualityBand = (score: number, threshold = VMAF_THRESHOLD): "low" | "warn" | "ok" =>
  score < 90 ? "low" : score < threshold ? "warn" : "ok";

// ─── Tableaux ────────────────────────────────────────────────────────────────

export interface SettingsGroup {
  key: string;
  codec: "hevc" | "h264";
  crf: number;
  preset: string;
  files: number;
  avgGain: number;
  avgSpeed: number | null;
  avgOriginalMb: number;
  avgEncodedMb: number;
  savedMb: number;
  avgVmaf: number | null;
  avgSecs: number | null;
}

/** Réglages (codec · CQ · preset) les plus utilisés ; les lignes sans CQ ni preset (anciennes) sont ignorées. */
export function settingsGroups(rows: readonly Row[], limit = 8): SettingsGroup[] {
  const map = new Map<string, Row[]>();
  for (const r of rows) {
    if (!isEncoded(r) || r.crf <= 0 || !r.preset) continue;
    const k = `${codecOf(r)}|${r.crf}|${r.preset}`;
    (map.get(k) ?? map.set(k, []).get(k)!).push(r);
  }
  return [...map.entries()]
    .map(([key, g]): SettingsGroup => ({
      key, codec: codecOf(g[0]), crf: g[0].crf, preset: g[0].preset, files: g.length,
      avgGain: mean(g.map((r) => r.ratio_pct)) ?? 0,
      avgSpeed: mean(g.map(speedX).filter((x): x is number => x !== null)),
      avgOriginalMb: mean(g.map((r) => r.original_mb)) ?? 0,
      avgEncodedMb: mean(g.map((r) => r.encoded_mb)) ?? 0,
      savedMb: g.reduce((a, r) => a + savedMb(r), 0),
      avgVmaf: mean(g.map(vmafOf).filter((x): x is number => x !== null)),
      avgSecs: mean(g.map((r) => r.encode_secs).filter((s) => s > 0)),
    }))
    .sort((a, b) => b.files - a.files || a.key.localeCompare(b.key))
    .slice(0, limit);
}

export const topSaved = (rows: readonly Row[], n = 6): Row[] =>
  rows.filter(isEncoded).sort((a, b) => savedMb(b) - savedMb(a)).slice(0, n);

export const savedOf = savedMb;

export interface LowGain { files: Row[]; count: number; encodeHours: number }

/** Fichiers au gain inférieur à `thresholdPct` (les plus lourds d'abord) et temps d'encodage qu'ils ont coûté. */
export function lowGainFiles(rows: readonly Row[], thresholdPct = LOW_GAIN_PCT): LowGain {
  const low = rows.filter((r) => isEncoded(r) && r.ratio_pct < thresholdPct).sort((a, b) => b.original_mb - a.original_mb);
  return { files: low, count: low.length, encodeHours: low.reduce((a, r) => a + Math.max(0, r.encode_secs), 0) / 3600 };
}

/** Répartition du volume traité : codec de sortie des fichiers encodés + copies. */
export function codecSplit(rows: readonly Row[]): { hevc: number; h264: number; copy: number; total: number } {
  let hevc = 0, h264 = 0, copy = 0;
  for (const r of rows) {
    if (r.original_mb <= 0) continue;
    if (isCopy(r)) copy++;
    else if (codecOf(r) === "h264") h264++;
    else hevc++;
  }
  return { hevc, h264, copy, total: hevc + h264 + copy };
}
