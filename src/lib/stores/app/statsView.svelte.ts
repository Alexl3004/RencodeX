// ─────────────────────────────────────────────────────────────────────────────
// statsView.svelte.ts — filtres (période, codec) et agrégats affichés par les fenêtres Statistiques.
//
// Avant (1/3) ce calcul vivait dans la page `Dashboard.svelte` (coquille à barre latérale, supprimée au 2/3).
// Il est déplacé ICI À L'IDENTIQUE : « Tout » = compteurs cumulés exacts du store ; 7 j / 30 j / codec = recalcul
// à partir des sessions (datées) et de l'historique par fichier (`encoded_files`), car les compteurs cumulés n'ont
// pas de date. Un singleton : la période choisie suit d'une fenêtre Statistiques à l'autre (comme avant : une page,
// une période) et reste mémorisée entre deux lancements (`navMemory.dashboardPeriod`).
// ─────────────────────────────────────────────────────────────────────────────

import { stats, type FileRecord } from "#lib/stores/app/stats.svelte";
import { navMemory } from "#lib/stores/app/nav.svelte";
import { filterByCodec, type CodecFilter } from "#lib/stores/files/encodedFiles";
import { machineBatches } from "#lib/stores/app/machineHistory";

export type Period = "7d" | "30d" | "all";

export const PERIODS: { id: Period; label: string; days: number | null }[] = [
  { id: "7d", label: "7 jours", days: 7 },
  { id: "30d", label: "30 jours", days: 30 },
  { id: "all", label: "Tout", days: null },
];

// Les cumuls (gain moyen, records) mélangent H.265 et H.264 : leur gain n'est pas comparable.
// Choisir un codec recalcule tout à partir de l'historique par fichier (`encoded_files`) et des
// sessions de ce codec ; les fichiers en copie n'appartiennent à aucun codec et sont exclus.
export const CODECS: { id: CodecFilter; label: string }[] = [
  { id: "all", label: "Tous" },
  { id: "hevc", label: "H.265" },
  { id: "h264", label: "H.264" },
];

class StatsView {
  period = $state<Period>(navMemory.dashboardPeriod as Period);
  codec = $state<CodecFilter>("all");

  setPeriod = (p: Period): void => {
    this.period = p;
    navMemory.dashboardPeriod = p;
  };
  setCodec = (c: CodecFilter): void => { this.codec = c; };

  codecFiltered = $derived(this.codec !== "all");
  // `periodFiltered` : seule la période concerne l'extraction (le codec ne s'applique qu'à l'encodage).
  periodFiltered = $derived(this.period !== "all");
  isFiltered = $derived(this.periodFiltered || this.codecFiltered);
  periodLabel = $derived(PERIODS.find((p) => p.id === this.period)?.label ?? "");
  codecLabel = $derived(CODECS.find((c) => c.id === this.codec)?.label ?? "");
  /** Libellé du filtre actif pour les messages « aucune donnée ». */
  filterLabel = $derived(
    [this.period !== "all" ? `les ${this.periodLabel.toLowerCase()} écoulés` : "", this.codecFiltered ? `en ${this.codecLabel}` : ""]
      .filter(Boolean).join(" · "),
  );
  cutoff = $derived.by(() => {
    const days = PERIODS.find((p) => p.id === this.period)?.days;
    return days ? Date.now() - days * 86_400_000 : null;
  });

  inPeriod = (iso: string): boolean => this.cutoff === null || new Date(iso).getTime() >= this.cutoff;

  // Données filtrées
  encodeSessions = $derived(
    stats.encodeSessions.filter(
      (s) => this.inPeriod(s.date) && (!this.codecFiltered || (s.video_codec ?? "hevc") === this.codec),
    ),
  );
  /** Lots mesurés de la période ; leur température habituelle, elle, vient de tout l'historique. */
  machineLots = $derived.by(() => {
    const visible = new Set(this.encodeSessions);
    return machineBatches(stats.encodeSessions).filter((b) => visible.has(b.session));
  });
  extractSessions = $derived(stats.extractSessions.filter((s) => this.inPeriod(s.date)));
  periodRows = $derived(
    this.isFiltered
      ? filterByCodec(stats.encodedFiles, this.codec).filter((r) => r.original_mb > 0 && this.inPeriod(r.encoded_at))
      : stats.encodedFiles,
  );

  // Agrégats d'encodage de la période (uniquement utilisés si isFiltered)
  agg = $derived.by(() => {
    const rows = this.periodRows.filter((r) => r.original_mb > 0);
    const n = rows.length;
    let orig = 0, enc = 0, ratioSum = 0;
    let heaviest: FileRecord | null = null;
    let best: FileRecord | null = null;
    for (const r of rows) {
      orig += r.original_mb;
      enc += r.encoded_mb;
      ratioSum += r.ratio_pct;
      const rec: FileRecord = { name: r.name, original_mb: r.original_mb, encoded_mb: r.encoded_mb, ratio_pct: r.ratio_pct };
      if (!heaviest || r.original_mb > heaviest.original_mb) heaviest = rec;
      if (!best || r.ratio_pct > best.ratio_pct) best = rec;
    }
    const secs = this.encodeSessions.reduce((a, s) => a + s.encode_secs, 0);
    return { n, orig, enc, ratioSum, secs, heaviest, best };
  });

  totalFiles = $derived(this.isFiltered ? this.agg.n : stats.totalFiles);
  totalLaunched = $derived(this.isFiltered ? this.agg.n : stats.totalLaunched);
  totalOriginalMb = $derived(this.isFiltered ? this.agg.orig : stats.totalOriginalMb);
  totalEncodedMb = $derived(this.isFiltered ? this.agg.enc : stats.totalEncodedMb);
  totalSavedMb = $derived(Math.max(0, this.totalOriginalMb - this.totalEncodedMb));
  avgInputMb = $derived(this.isFiltered ? (this.agg.n ? this.agg.orig / this.agg.n : 0) : stats.avgInputMb);
  avgOutputMb = $derived(this.isFiltered ? (this.agg.n ? this.agg.enc / this.agg.n : 0) : stats.avgOutputMb);
  avgRatioPct = $derived(this.isFiltered ? (this.agg.n ? this.agg.ratioSum / this.agg.n : 0) : stats.avgRatioPct);
  totalSecs = $derived(this.isFiltered ? this.agg.secs : stats.totalSecs);
  avgSecs = $derived(this.isFiltered ? (this.agg.n ? this.agg.secs / this.agg.n : 0) : stats.avgSecs);
  recordHeaviest = $derived(this.isFiltered ? this.agg.heaviest : stats.recordHeaviest);
  recordBestRatio = $derived(this.isFiltered ? this.agg.best : stats.recordBestRatio);

  // Extraction
  totalExtractedFiles = $derived(
    this.periodFiltered ? this.extractSessions.reduce((a, s) => a + s.files, 0) : stats.totalExtractedFiles,
  );
  totalTracksExtracted = $derived(
    this.periodFiltered ? this.extractSessions.reduce((a, s) => a + s.tracks, 0) : stats.totalTracksExtracted,
  );
  totalExtractLaunched = $derived(this.periodFiltered ? this.totalExtractedFiles : stats.totalExtractLaunched);
  avgTracksPerFile = $derived(this.totalExtractedFiles > 0 ? this.totalTracksExtracted / this.totalExtractedFiles : 0);

  hasData = $derived(this.totalFiles > 0);
  lastSession = $derived(this.encodeSessions.length > 0 ? this.encodeSessions[0] : null);
  hasExtractData = $derived(this.periodFiltered ? this.extractSessions.length > 0 : this.totalExtractLaunched > 0);
}

export const statsView = new StatsView();

/** Les quatre sections Statistiques ; sert à choisir la condition « aucune donnée sur cette période ». */
export type StatsSection = "encodage" | "historique" | "fichiers" | "extraction";

/**
 * « Aucune donnée sur cette période » pour `section` (mêmes conditions que l'ancienne page) : seulement quand les
 * stats sont chargées ET qu'un filtre est actif ET que la section n'a rien à montrer sur cette période.
 */
export function statsEmpty(section: StatsSection, v: StatsView = statsView): boolean {
  if (!stats.loaded || !v.isFiltered) return false;
  switch (section) {
    case "extraction": return v.periodFiltered && !v.hasExtractData;
    case "fichiers": return v.periodRows.length === 0;
    case "encodage":
    case "historique": return !v.hasData;
  }
}
