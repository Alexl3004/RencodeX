// Score de qualité post-encodage (helpers purs, sans store ni Tauri).
// Miroir de `services::quality` côté Rust : mêmes valeurs, même défaut ("none").
import type { QualityMetric, ScoredQualityMetric } from "../types";
import { DEFAULT_QUALITY_METRIC, QUALITY_METRICS } from "../types";

export { DEFAULT_QUALITY_METRIC };

export function isQualityMetric(v: unknown): v is QualityMetric {
  return typeof v === "string" && (QUALITY_METRICS as readonly string[]).includes(v);
}

/** Valeur lue d'une config (absente / inconnue → défaut = aucun calcul). */
export function sanitizeQualityMetric(v: unknown): QualityMetric {
  return isQualityMetric(v) ? v : DEFAULT_QUALITY_METRIC;
}

export interface QualityOption {
  id: QualityMetric;
  label: string;
  desc: string;
}

export const QUALITY_OPTIONS: readonly QualityOption[] = [
  { id: "none", label: "Aucun",  desc: "Aucun calcul (comportement actuel)." },
  { id: "vmaf", label: "VMAF",   desc: "Score perceptuel de 0 à 100 (≥ 93 : différence quasi invisible). Nécessite un FFmpeg compilé avec libvmaf." },
  { id: "ssim", label: "SSIM",   desc: "Score de similarité structurelle de 0 à 1 (≥ 0,98 : très fidèle). Plus rapide que VMAF, moins proche de la perception." },
];

/** Avertissement affiché sous le sélecteur (et repris en infobulle). */
export const QUALITY_COST_WARNING =
  "Coût élevé : la sortie est décodée et comparée à la source image par image, après l'encodage. " +
  "Comptez de quelques minutes à plusieurs dizaines de minutes par fichier (VMAF est nettement plus lent que SSIM) " +
  "en plus du temps d'encodage. Ne s'applique qu'au réencodage vidéo.";

/** Libellé court : « VMAF: 94.2 » | « SSIM: 0.98 » | « » si pas de score exploitable. */
export function formatQualityScore(metric: unknown, score: unknown): string {
  if (typeof score !== "number" || !Number.isFinite(score)) return "";
  if (metric === "vmaf") return `VMAF: ${score.toFixed(1)}`;
  if (metric === "ssim") return `SSIM: ${score.toFixed(2)}`;
  return "";
}

/** Même score avec toute sa précision, pour les infobulles. */
export function formatQualityScoreExact(metric: unknown, score: unknown): string {
  if (typeof score !== "number" || !Number.isFinite(score)) return "";
  if (metric === "vmaf") return `VMAF: ${score.toFixed(2)}`;
  if (metric === "ssim") return `SSIM: ${score.toFixed(4)}`;
  return "";
}

type Scored = { quality_metric?: string | null; quality_score?: number | null };

export interface QualitySummaryData {
  metric: ScoredQualityMetric;
  /** Fichiers notés. */
  count: number;
  mean: number;
  min: number;
  max: number;
}

/**
 * Agrège les scores d'une session. Les fichiers sans score (calcul non demandé ou en échec)
 * sont ignorés ; `null` si aucun score. Une session n'a qu'une métrique : on garde celle du
 * premier fichier noté et on ignore les scores d'une autre métrique (jamais de moyenne VMAF+SSIM).
 */
export function summarizeQuality(results: readonly Scored[]): QualitySummaryData | null {
  let metric: ScoredQualityMetric | null = null;
  const scores: number[] = [];
  for (const r of results) {
    const m = r.quality_metric;
    const s = r.quality_score;
    if ((m !== "vmaf" && m !== "ssim") || typeof s !== "number" || !Number.isFinite(s)) continue;
    if (metric === null) metric = m;
    if (m === metric) scores.push(s);
  }
  if (metric === null || scores.length === 0) return null;
  return {
    metric,
    count: scores.length,
    mean: scores.reduce((a, b) => a + b, 0) / scores.length,
    min: Math.min(...scores),
    max: Math.max(...scores),
  };
}
