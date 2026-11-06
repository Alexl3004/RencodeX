// encodedFiles.ts
// Agrégations pures sur l'historique détaillé par fichier (table `encoded_files`).
// Aucune dépendance Tauri / Svelte : testable seul. Lecture : FilesTab.

import { frNum } from "../../utils";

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
  video_codec?: string;  // "hevc" | "h264" ; absent / vide = "hevc" (lignes d'avant la colonne)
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

/** « 2,4× » / « 0,85× » / « — ». */
export function formatSpeed(x: number | null): string {
  if (x == null || !Number.isFinite(x)) return "—";
  return `${x >= 10 ? frNum(x, 0) : frNum(x, 2).replace(/,?0+$/, "")}×`;
}

/** Codec d'une ligne : « h264 » ou « hevc » (champ absent, vide ou inconnu → « hevc », comme en base). */
export function rowCodec(r: Pick<EncodedFileRow, "video_codec">): "hevc" | "h264" {
  return r.video_codec?.trim().toLowerCase() === "h264" ? "h264" : "hevc";
}

/** Libellé court des réglages d'une ligne : « HEVC · CRF 28 · SLOW », « Copie », « Non enregistré ». */
export function settingsLabel(r: Pick<EncodedFileRow, "video_mode" | "crf" | "preset" | "video_codec">): string {
  if (r.video_mode === "") return "Non enregistré";
  if (r.video_mode === "copy") return "Copie";
  return `${rowCodec(r) === "h264" ? "H.264" : "HEVC"} · CRF ${r.crf} · ${r.preset.toUpperCase()}`;
}

/** Clé de regroupement : codec + CRF + preset ; les fichiers en copie ignorent ces trois (sans effet). */
export function settingsKey(r: Pick<EncodedFileRow, "video_mode" | "crf" | "preset" | "video_codec">): string {
  if (r.video_mode === "") return "legacy";
  if (r.video_mode === "copy") return "copy";
  return `encode|${rowCodec(r)}|${r.crf}|${r.preset}`;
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
export type CodecFilter = "all" | "hevc" | "h264";

/**
 * Lignes d'un codec donné. Une ligne en copie n'a pas été ré-encodée : elle n'appartient à aucun
 * codec et n'est donc gardée que pour « all » (sinon elle fausserait les cumuls et les records).
 */
export function filterByCodec(rows: EncodedFileRow[], codec: CodecFilter): EncodedFileRow[] {
  if (codec === "all") return rows;
  return rows.filter((r) => r.video_mode !== "copy" && rowCodec(r) === codec);
}

export function filterRows(rows: EncodedFileRow[], mode: ModeFilter, query: string): EncodedFileRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (mode === "all" || r.video_mode === mode) &&
      (q === "" || r.name.toLowerCase().includes(q)),
  );
}

// ─── Sous-titre sous le nom (onglet « Fichiers & réglages ») ─────────────────
// Les informations affichées sous le nom d'un fichier sont configurables : l'utilisateur coche
// celles qu'il veut. L'ordre d'affichage est celui de `SUBLINE_FIELDS`.

export type SublineFieldId =
  | "settings" | "date" | "encode_time" | "speed"
  | "size" | "gain" | "source_duration" | "quality" | "mode";

export interface SublineField {
  id: SublineFieldId;
  label: string;
  /** Exemple affiché dans le menu de configuration. */
  example: string;
}

export const SUBLINE_FIELDS: readonly SublineField[] = [
  { id: "settings",        label: "Réglage",            example: "HEVC · CRF 28 · SLOW" },
  { id: "mode",            label: "Mode vidéo",         example: "Encodage / Copie" },
  { id: "date",            label: "Date d'encodage",    example: "17/10 18:43" },
  { id: "encode_time",     label: "Temps d'encodage",   example: "12m 04s" },
  { id: "speed",           label: "Vitesse",            example: "2.4×" },
  { id: "size",            label: "Taille",             example: "4.2 Go → 1.6 Go" },
  { id: "gain",            label: "Gain",               example: "−61.9%" },
  { id: "source_duration", label: "Durée de la vidéo",  example: "1h 42m" },
  { id: "quality",         label: "Qualité (VMAF/SSIM)", example: "VMAF 96.4" },
];

/** Affichage par défaut : identique à l'ancien sous-titre figé. */
export const DEFAULT_SUBLINE_FIELDS: readonly SublineFieldId[] = ["settings", "date", "encode_time", "speed"];

const SUBLINE_IDS = new Set<string>(SUBLINE_FIELDS.map((f) => f.id));

/**
 * Valide une liste lue du stockage / d'un import : ids inconnus et doublons écartés,
 * remise dans l'ordre canonique. Entrée invalide (pas un tableau) → défaut ; liste vide = rien.
 */
export function sanitizeSublineFields(raw: unknown): SublineFieldId[] {
  if (!Array.isArray(raw)) return [...DEFAULT_SUBLINE_FIELDS];
  const wanted = new Set(raw.filter((x): x is string => typeof x === "string" && SUBLINE_IDS.has(x)));
  return SUBLINE_FIELDS.filter((f) => wanted.has(f.id)).map((f) => f.id);
}

export interface SublineFormat {
  shortDate: (iso: string) => string;
  duration: (secs: number) => string;
  size: (mb: number) => string;
  gain: (ratioPct: number) => string;
}

/** Libellé de qualité : « VMAF 96.4 » / « SSIM 0.982 » ; null si non calculée. */
export function qualityLabel(r: Pick<EncodedFileRow, "quality_metric" | "quality_score">): string | null {
  if (r.quality_score == null || !Number.isFinite(r.quality_score) || !r.quality_metric) return null;
  const metric = r.quality_metric.toUpperCase();
  return `${metric} ${metric === "SSIM" ? r.quality_score.toFixed(3) : r.quality_score.toFixed(1)}`;
}

/** Construit le sous-titre d'une ligne ; les informations indisponibles sont simplement omises. */
export function buildSubline(
  r: EncodedFileRow,
  fields: readonly SublineFieldId[],
  fmt: SublineFormat,
): string {
  const on = new Set(fields);
  const parts: string[] = [];
  for (const f of SUBLINE_FIELDS) {
    if (!on.has(f.id)) continue;
    switch (f.id) {
      case "settings": parts.push(settingsLabel(r)); break;
      case "mode":
        if (r.video_mode === "copy") parts.push("Copie");
        else if (r.video_mode === "encode") parts.push("Encodage");
        break;
      case "date": parts.push(fmt.shortDate(r.encoded_at)); break;
      case "encode_time": if (r.encode_secs > 0) parts.push(fmt.duration(r.encode_secs)); break;
      case "speed": { const sp = speedX(r); if (sp != null) parts.push(formatSpeed(sp)); break; }
      case "size": parts.push(`${fmt.size(r.original_mb)} → ${fmt.size(r.encoded_mb)}`); break;
      case "gain": parts.push(fmt.gain(r.ratio_pct)); break;
      case "source_duration": if (r.duration_s > 0) parts.push(fmt.duration(r.duration_s)); break;
      case "quality": { const q = qualityLabel(r); if (q) parts.push(q); break; }
    }
  }
  return parts.join(" · ");
}
