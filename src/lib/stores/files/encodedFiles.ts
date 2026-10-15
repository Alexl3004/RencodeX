// encodedFiles.ts
// Agrégations pures sur l'historique détaillé par fichier (table `encoded_files`).
// Aucune dépendance Tauri / Svelte : testable seul. Lecture : FilesTab.

export interface EncodedFileRow {
  name:        string;
  original_mb: number;
  encoded_mb:  number;
  ratio_pct:   number;
  duration_s:  number;   // durée de la vidéo source
  encode_secs: number;   // temps réel d'encodage (0 sur les anciennes lignes)
  encoded_at:  string;   // ISO-8601
  crf:         number;   // 0 sur les anciennes lignes
  preset:      string;   // "" sur les anciennes lignes
  video_mode:  string;   // "encode" | "copy" | "" (anciennes lignes)
  quality_metric?: string | null; // "vmaf" | "ssim" | null (non calculé / anciennes lignes)
  quality_score?:  number | null; // VMAF 0–100, SSIM 0–1 ; null si non calculé
}

export type ModeFilter = "all" | "encode" | "copy";

/** Lignes enregistrées avant l'ajout des colonnes crf / preset / video_mode. */
export function isLegacy(r: Pick<EncodedFileRow, "video_mode">): boolean {
  return r.video_mode === "";
}

/**
 * Vitesse d'encodage en multiple du temps réel (×2.0 = 1 h de vidéo en 30 min).
 * null si l'une des deux durées est inconnue ou nulle.
 */
export function speedX(r: Pick<EncodedFileRow, "duration_s" | "encode_secs">): number | null {
  return r.duration_s > 0 && r.encode_secs > 0 ? r.duration_s / r.encode_secs : null;
}

/** « 2.4× » / « 0.85× » / « — ». */
export function formatSpeed(x: number | null): string {
  if (x == null || !Number.isFinite(x)) return "—";
  return `${x >= 10 ? x.toFixed(0) : x.toFixed(2).replace(/\.?0+$/, "")}×`;
}

/** Libellé court des réglages d'une ligne : « CRF 28 · SLOW », « Copie », « Non enregistré ». */
export function settingsLabel(r: Pick<EncodedFileRow, "video_mode" | "crf" | "preset">): string {
  if (r.video_mode === "") return "Non enregistré";
  if (r.video_mode === "copy") return "Copie";
  return `CRF ${r.crf} · ${r.preset.toUpperCase()}`;
}

/** Clé de regroupement : les fichiers en copie ignorent crf/preset (sans effet). */
export function settingsKey(r: Pick<EncodedFileRow, "video_mode" | "crf" | "preset">): string {
  if (r.video_mode === "") return "legacy";
  if (r.video_mode === "copy") return "copy";
  return `encode|${r.crf}|${r.preset}`;
}

export interface SettingsGroup {
  key:         string;
  label:       string;
  mode:        string;
  count:       number;
  avgRatioPct: number;        // moyenne des gains par fichier (même convention que le dashboard)
  speedX:      number | null; // Σ durées source / Σ temps d'encodage (lignes exploitables)
  savedMb:     number;
  originalMb:  number;
  encodedMb:   number;
}

/** Regroupe par réglages identiques. Tri : plus utilisés d'abord, puis gain décroissant. */
export function groupBySettings(rows: EncodedFileRow[]): SettingsGroup[] {
  const acc = new Map<string, {
    sample: EncodedFileRow; count: number; ratioSum: number;
    srcSecs: number; encSecs: number; orig: number; enc: number;
  }>();

  for (const r of rows) {
    const k = settingsKey(r);
    let g = acc.get(k);
    if (!g) {
      g = { sample: r, count: 0, ratioSum: 0, srcSecs: 0, encSecs: 0, orig: 0, enc: 0 };
      acc.set(k, g);
    }
    g.count    += 1;
    g.ratioSum += r.ratio_pct;
    g.orig     += r.original_mb;
    g.enc      += r.encoded_mb;
    if (speedX(r) != null) {
      g.srcSecs += r.duration_s;
      g.encSecs += r.encode_secs;
    }
  }

  return [...acc.entries()]
    .map(([key, g]): SettingsGroup => ({
      key,
      label:       settingsLabel(g.sample),
      mode:        g.sample.video_mode,
      count:       g.count,
      avgRatioPct: g.ratioSum / g.count,
      speedX:      g.encSecs > 0 ? g.srcSecs / g.encSecs : null,
      savedMb:     Math.max(0, g.orig - g.enc),
      originalMb:  g.orig,
      encodedMb:   g.enc,
    }))
    .sort((a, b) => b.count - a.count || b.avgRatioPct - a.avgRatioPct);
}

export interface FilesSummary {
  count:        number;
  legacyCount:  number;
  /** Vitesse moyenne pondérée, hors mode copie. */
  avgSpeedX:    number | null;
  /** Réglage au meilleur gain moyen (≥ minFiles fichiers, mode encodage). */
  bestGroup:    SettingsGroup | null;
  /** Réglage le plus utilisé (hors « non enregistré »). */
  mostUsed:     SettingsGroup | null;
}

export function summarize(rows: EncodedFileRow[], minFiles = 2): FilesSummary {
  let src = 0, enc = 0;
  for (const r of rows) {
    if (r.video_mode === "copy") continue;
    if (speedX(r) != null) { src += r.duration_s; enc += r.encode_secs; }
  }
  const groups  = groupBySettings(rows).filter((g) => g.mode !== "");
  const encodeG = groups.filter((g) => g.mode === "encode");
  const eligible = encodeG.filter((g) => g.count >= minFiles);
  const pool = eligible.length > 0 ? eligible : [];
  const bestGroup = pool.length
    ? pool.reduce((a, b) => (b.avgRatioPct > a.avgRatioPct ? b : a))
    : null;

  return {
    count:       rows.length,
    legacyCount: rows.filter(isLegacy).length,
    avgSpeedX:   enc > 0 ? src / enc : null,
    bestGroup,
    mostUsed:    groups[0] ?? null,
  };
}

/** Filtre par mode et par fragment de nom (insensible à la casse). */
export function filterRows(rows: EncodedFileRow[], mode: ModeFilter, query: string): EncodedFileRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (mode === "all" || r.video_mode === mode) &&
      (q === "" || r.name.toLowerCase().includes(q)),
  );
}