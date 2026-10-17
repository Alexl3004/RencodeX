// codecAlertPrefsModel.ts — réglages des alertes « source déjà en HEVC / AV1 ».
// Logique pure (aucune dépendance Svelte / Tauri) → testable seule.
// Stockés dans AppearanceSettings.codecAlert : persistance, export/import de config et
// réinitialisation héritent donc de ceux de l'apparence (comme les notifications).

/** Quelles sources déclenchent l'alerte : toutes les HEVC / AV1, ou seulement celles à faible débit. */
export type CodecAlertScope = "all" | "lowBitrate";
export const CODEC_ALERT_SCOPES: readonly CodecAlertScope[] = ["all", "lowBitrate"];

/** Alerte sur la ligne du tableau : teinte + badge, badge seul, ou rien. */
export type CodecAlertRow = "tint" | "badge" | "off";
export const CODEC_ALERT_ROWS: readonly CodecAlertRow[] = ["tint", "badge", "off"];

export interface CodecAlertPrefs {
  /** Alerter pour les sources HEVC (H.265). */
  hevc: boolean;
  /** Alerter pour les sources AV1. */
  av1: boolean;
  scope: CodecAlertScope;
  /**
   * Seuil de bits par pixel et par image (bpp) sous lequel la source est jugée « déjà bien
   * compressée » (copie conseillée). 0.10 ≈ 5 Mb/s en 1080p24.
   */
  bppThreshold: number;
  /** Affichage dans le tableau de fichiers. */
  row: CodecAlertRow;
  /** Bandeau dans la fenêtre d'infos du fichier. */
  infoBanner: boolean;
}

export const BPP_RANGE = { min: 0.02, max: 0.5 } as const;

/** Seuils proposés dans les paramètres. */
export const BPP_PRESETS: readonly { id: "strict" | "standard" | "wide"; label: string; bpp: number; hint: string }[] = [
  { id: "strict",   label: "Strict",   bpp: 0.06, hint: "≈ 3 Mb/s en 1080p" },
  { id: "standard", label: "Standard", bpp: 0.1,  hint: "≈ 5 Mb/s en 1080p" },
  { id: "wide",     label: "Large",    bpp: 0.15, hint: "≈ 7,5 Mb/s en 1080p" },
];

export const DEFAULT_CODEC_ALERT_PREFS: CodecAlertPrefs = {
  hevc: true,
  av1: true,
  scope: "all",
  bppThreshold: 0.1,
  row: "tint",
  infoBanner: true,
};

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);

/** Réglages valides à partir de n'importe quoi (stockage ancien, corrompu, partiel). */
export function sanitizeCodecAlertPrefs(raw: unknown): CodecAlertPrefs {
  const d = DEFAULT_CODEC_ALERT_PREFS;
  if (!raw || typeof raw !== "object") return { ...d };
  const r = raw as Record<string, unknown>;
  const bpp = typeof r.bppThreshold === "number" && Number.isFinite(r.bppThreshold) ? r.bppThreshold : d.bppThreshold;
  return {
    hevc: bool(r.hevc, d.hevc),
    av1: bool(r.av1, d.av1),
    scope: pick(r.scope, CODEC_ALERT_SCOPES, d.scope),
    bppThreshold: Math.round(Math.min(BPP_RANGE.max, Math.max(BPP_RANGE.min, bpp)) * 1000) / 1000,
    row: pick(r.row, CODEC_ALERT_ROWS, d.row),
    infoBanner: bool(r.infoBanner, d.infoBanner),
  };
}

/** Toutes les alertes sont-elles coupées ? (aucun codec, ou ni tableau ni bandeau) */
export function isCodecAlertOff(p: CodecAlertPrefs): boolean {
  return (!p.hevc && !p.av1) || (p.row === "off" && !p.infoBanner);
}
