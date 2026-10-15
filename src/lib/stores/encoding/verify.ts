// Helpers de la vérification post-encodage (purs, sans store ni Tauri).
// Emplacement suggéré : src/lib/stores/encoding/verify.ts (importe ../types).
import type { VerifyCheckId, VerifyReport, VerifyStatus } from "../types";

export const VERIFY_STATUS_LABEL: Record<VerifyStatus, string> = {
  ok: "OK",
  warning: "Avertissement",
  failed: "Échec",
};

export const VERIFY_STATUS_ICON: Record<VerifyStatus, string> = {
  ok: "✓",
  warning: "!",
  failed: "✕",
};

export const VERIFY_CHECK_LABEL: Record<VerifyCheckId, string> = {
  probe: "Lecture ffprobe",
  duration: "Durée",
  video_tracks: "Pistes vidéo",
  audio_tracks: "Pistes audio",
  subtitle_tracks: "Sous-titres",
  video_codec: "Codec vidéo",
  video_pixfmt: "Espace pixel",
  video_resolution: "Résolution",
  video_fps: "Images par seconde",
  hdr: "Métadonnées HDR",
  dolby_vision: "Dolby Vision",
  video_bitrate: "Débit vidéo",
  audio_languages: "Langues audio",
  sub_languages: "Langues des sous-titres",
  audio_default: "Audio par défaut",
  sub_default: "Sous-titres par défaut",
  track_titles: "Titres des pistes",
  title: "Titre du fichier",
  chapters: "Chapitres",
  av_sync: "Synchro audio / vidéo",
  audio_levels: "Volume audio",
  quality: "Score de qualité",
};

export interface VerifyCounts {
  ok: number;
  warning: number;
  failed: number;
  /** Fichiers qui ont un rapport (vérification activée et fichier encodé). */
  total: number;
}

/** Compte les rapports par statut ; les fichiers sans rapport sont ignorés. */
export function summarizeVerify(results: readonly { verify?: VerifyReport | null }[]): VerifyCounts {
  const c: VerifyCounts = { ok: 0, warning: 0, failed: 0, total: 0 };
  for (const r of results) {
    const s = r.verify?.status;
    if (s === "ok" || s === "warning" || s === "failed") {
      c[s] += 1;
      c.total += 1;
    }
  }
  return c;
}

/** Détail par critère, une ligne par critère — utilisé en infobulle du badge. */
export function verifyTooltip(report: VerifyReport): string {
  const lines = [`Vérification : ${VERIFY_STATUS_LABEL[report.status]}`];
  for (const c of report.checks) {
    const label = VERIFY_CHECK_LABEL[c.id] ?? c.id;
    lines.push(`${VERIFY_STATUS_ICON[c.status]} ${label} — ${c.message}`);
  }
  return lines.join("\n");
}

/** Tolérances par défaut = miroir de `default_verify_tol_*` côté Rust (± 2 s ou ± 1 %). */
export const DEFAULT_VERIFY_TOL_SECS = 2;
export const DEFAULT_VERIFY_TOL_PCT = 1;

/** Valeur lue d'une config (absente / inconnue / négative / NaN → défaut). */
export function sanitizeTolerance(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback;
}

/** Valide une saisie de tolérance : nombre fini ≥ 0, sinon `null` (saisie ignorée). */
export function parseTolerance(raw: string): number | null {
  const n = Number(raw.replace(",", ".").trim());
  return raw.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : null;
}