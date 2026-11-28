// Score de qualité post-encodage (helpers purs, sans store ni Tauri).
// Miroir de `services::quality` côté Rust : mêmes valeurs, même défaut ("none").
import type { QualityMetric, QualityThresholdMode, ScoredQualityMetric } from "../types";
import {
  DEFAULT_QUALITY_METRIC, QUALITY_METRICS,
  DEFAULT_QUALITY_THRESHOLD_MODE, QUALITY_THRESHOLD_MODES,
} from "../types";

export { DEFAULT_QUALITY_METRIC, DEFAULT_QUALITY_THRESHOLD_MODE };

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

// ─── Seuil de qualité (miroir de `quality::ThresholdMode` / `effective_threshold`) ───

export function isQualityThresholdMode(v: unknown): v is QualityThresholdMode {
  return typeof v === "string" && (QUALITY_THRESHOLD_MODES as readonly string[]).includes(v);
}

/** Valeur lue d'une config (absente / inconnue → défaut = aucun contrôle). */
export function sanitizeQualityThresholdMode(v: unknown): QualityThresholdMode {
  return isQualityThresholdMode(v) ? v : DEFAULT_QUALITY_THRESHOLD_MODE;
}

export interface QualityThresholdOption {
  id: QualityThresholdMode;
  label: string;
  desc: string;
}

export const QUALITY_THRESHOLD_OPTIONS: readonly QualityThresholdOption[] = [
  { id: "off",  label: "Aucun",         desc: "Le score est seulement affiché (comportement actuel)." },
  { id: "warn", label: "Avertissement", desc: "Un score sous le seuil passe la vérification en avertissement : la source n'est pas touchée." },
  { id: "fail", label: "Échec",         desc: "Un score sous le seuil fait échouer la vérification : la source n'est pas touchée." },
];

/** Seuil par défaut d'une métrique : VMAF ≥ 93, SSIM ≥ 0,98 (`null` si pas de métrique). */
export function defaultQualityThreshold(metric: QualityMetric): number | null {
  if (metric === "vmaf") return 93;
  if (metric === "ssim") return 0.98;
  return null;
}

/** Plage valide d'un seuil : VMAF `]0, 100]`, SSIM `]0, 1]`. */
export function qualityThresholdMax(metric: QualityMetric): number | null {
  if (metric === "vmaf") return 100;
  if (metric === "ssim") return 1;
  return null;
}

/**
 * Seuil lu d'une config ou d'un champ de saisie. Réel fini et positif, sinon `0`
 * (= « seuil par défaut de la métrique », choisi par Rust). Jamais NaN / négatif : un réglage
 * corrompu ne doit pas faire tout échouer ou tout passer.
 */
export function sanitizeQualityThreshold(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}

/** Saisie du champ : vide → 0 (défaut) ; invalide ou hors plage de la métrique → `null` (ignorée). */
export function parseQualityThreshold(raw: string, metric: QualityMetric): number | null {
  const t = raw.trim().replace(",", ".");
  if (t === "") return 0;
  const n = Number(t);
  const max = qualityThresholdMax(metric);
  if (!Number.isFinite(n) || n <= 0 || (max !== null && n > max)) return null;
  return n;
}

/** Libellé compact pour une pastille : « VMAF 94.8 » | « SSIM 0.98 » | « » sans score exploitable. */
export function formatQualityShort(metric: unknown, score: unknown): string {
  return formatQualityScore(metric, score).replace(": ", " ");
}

/**
 * Lecture simple d'un score (repères usuels, pas une vérité absolue) :
 * VMAF ≥ 95 / SSIM ≥ 0,99 imperceptible · ≥ 90 / 0,98 très proche · ≥ 80 / 0,95 visible de près · en dessous visible.
 */
export function qualityVerdict(metric: unknown, score: unknown): string {
  if (typeof score !== "number" || !Number.isFinite(score)) return "";
  const steps = metric === "vmaf" ? [95, 90, 80] : metric === "ssim" ? [0.99, 0.98, 0.95] : null;
  if (!steps) return "";
  if (score >= steps[0]) return "différence imperceptible";
  if (score >= steps[1]) return "très proche";
  if (score >= steps[2]) return "différences visibles de près";
  return "différences visibles";
}
