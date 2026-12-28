// Helpers de la vérification post-encodage (purs, sans store ni Tauri).
// Emplacement suggéré : src/lib/stores/encoding/verify.ts (importe ../types).
import type { VerifyCheck, VerifyCheckId, VerifyCheckOverride, VerifyCheckOverrides, VerifyReport, VerifyStatus } from "../types";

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
  probe: "Lecture",
  duration: "Durée",
  video_tracks: "Pistes vidéo",
  audio_tracks: "Pistes audio",
  subtitle_tracks: "Sous-titres",
  video_codec: "Codec vidéo",
  video_pixfmt: "Format des couleurs",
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
  av_sync: "Synchronisation du son",
  audio_levels: "Volume du son",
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

// ── Rapport détaillé : regroupement par thème ─────────────────────────────────


export type VerifyGroupId = "file" | "video" | "tracks" | "metadata" | "quality";

export const VERIFY_GROUP_LABEL: Record<VerifyGroupId, string> = {
  file: "Fichier",
  video: "Vidéo",
  tracks: "Pistes audio et sous-titres",
  metadata: "Titres et chapitres",
  quality: "Qualité",
};

/** Thème de chaque critère (même découpage que l'onglet Vérification des réglages). */
export const VERIFY_CHECK_GROUP: Record<VerifyCheckId, VerifyGroupId> = {
  probe: "file",
  duration: "file",
  video_tracks: "video",
  video_codec: "video",
  video_pixfmt: "video",
  video_resolution: "video",
  video_fps: "video",
  hdr: "video",
  dolby_vision: "video",
  video_bitrate: "video",
  audio_tracks: "tracks",
  subtitle_tracks: "tracks",
  audio_languages: "tracks",
  sub_languages: "tracks",
  audio_default: "tracks",
  sub_default: "tracks",
  av_sync: "tracks",
  audio_levels: "tracks",
  track_titles: "metadata",
  title: "metadata",
  chapters: "metadata",
  quality: "quality",
};

const GROUP_ORDER: readonly VerifyGroupId[] = ["file", "video", "tracks", "metadata", "quality"];
const SEVERITY: Record<VerifyStatus, number> = { ok: 0, warning: 1, failed: 2 };

export interface VerifyGroup {
  id: VerifyGroupId;
  label: string;
  checks: VerifyCheck[];
  /** Pire statut des critères du thème. */
  worst: VerifyStatus;
}

export function worstStatus(statuses: readonly VerifyStatus[]): VerifyStatus {
  let w: VerifyStatus = "ok";
  for (const s of statuses) if (SEVERITY[s] > SEVERITY[w]) w = s;
  return w;
}

/** Critères du rapport par thème (ordre fixe, thèmes vides omis, ordre d'origine conservé dans un thème). */
export function groupVerifyChecks(report: VerifyReport): VerifyGroup[] {
  const buckets = new Map<VerifyGroupId, VerifyCheck[]>();
  for (const c of report.checks) {
    const id = VERIFY_CHECK_GROUP[c.id] ?? "file";
    const list = buckets.get(id);
    if (list) list.push(c);
    else buckets.set(id, [c]);
  }
  return GROUP_ORDER.filter((id) => buckets.has(id)).map((id) => {
    const checks = buckets.get(id)!;
    return { id, label: VERIFY_GROUP_LABEL[id], checks, worst: worstStatus(checks.map((c) => c.status)) };
  });
}

/** Nombre de critères par statut dans un rapport. */
export function countChecks(report: VerifyReport): { ok: number; warning: number; failed: number } {
  const c = { ok: 0, warning: 0, failed: 0 };
  for (const k of report.checks) c[k.status] += 1;
  return c;
}

/** Phrase de synthèse d'un rapport (« 2 échecs, 1 avertissement » / « Tous les contrôles sont OK »). */
export function verifyHeadline(report: VerifyReport): string {
  const { warning, failed } = countChecks(report);
  if (failed === 0 && warning === 0) return "Tous les contrôles sont OK";
  const parts: string[] = [];
  if (failed > 0) parts.push(`${failed} échec${failed > 1 ? "s" : ""}`);
  if (warning > 0) parts.push(`${warning} avertissement${warning > 1 ? "s" : ""}`);
  return parts.join(", ");
}

export type VerifyFilter = "all" | "warning" | "failed";

/** Fichiers ayant un rapport, restreints au filtre (`warning` = à contrôler, `failed` = défectueux). */
export function filesWithReport<T extends { result?: { verify?: VerifyReport | null } | null }>(
  files: readonly T[],
  filter: VerifyFilter = "all",
): T[] {
  return files.filter((f) => {
    const s = f.result?.verify?.status;
    if (!s) return false;
    return filter === "all" ? true : s === filter;
  });
}

/** Fichiers triés du plus grave au plus bénin (échec, avertissement, OK) ; ordre d'origine conservé à gravité égale. */
export function sortBySeverity<T extends { result?: { verify?: VerifyReport | null } | null }>(files: readonly T[]): T[] {
  const rank = (f: T) => SEVERITY[f.result?.verify?.status ?? "ok"];
  return files
    .map((f, i) => ({ f, i }))
    .sort((a, b) => rank(b.f) - rank(a.f) || a.i - b.i)
    .map((x) => x.f);
}

/** Rapport en texte brut (copie dans le presse-papiers, collage dans un ticket). */
export function formatVerifyReport(name: string, report: VerifyReport): string {
  const lines = [`${name}`, `Vérification : ${VERIFY_STATUS_LABEL[report.status]} — ${verifyHeadline(report)}`, ""];
  for (const g of groupVerifyChecks(report)) {
    lines.push(`[${g.label}]`);
    for (const c of g.checks) {
      const label = VERIFY_CHECK_LABEL[c.id] ?? c.id;
      lines.push(`${VERIFY_STATUS_ICON[c.status]} ${label} — ${c.message}`);
      if (c.status !== "ok" && (c.expected || c.actual)) {
        lines.push(`    attendu : ${c.expected || "—"}   constaté : ${c.actual || "—"}`);
      }
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}


/** Rapports de plusieurs fichiers en texte brut, séparés par une ligne vide (fichiers sans rapport ignorés). */
export function formatVerifyReports(files: readonly { filename: string; result?: { verify?: VerifyReport | null } | null }[]): string {
  return files
    .filter((f) => !!f.result?.verify)
    .map((f) => formatVerifyReport(f.filename, f.result!.verify!))
    .join("\n\n");
}


// ── Réglage par critère (ignorer / plafonner / exiger) ───────────────────────

export const VERIFY_OVERRIDE_VALUES: readonly VerifyCheckOverride[] = ["off", "warning", "failed"];

export const VERIFY_OVERRIDE_LABEL: Record<VerifyCheckOverride, string> = {
  off: "Ignorer",
  warning: "Avertissement",
  failed: "Échec",
};

/** Nettoie ce qui vient du fichier de préférences : ids inconnus et valeurs invalides écartés. */
export function sanitizeCheckOverrides(raw: unknown): VerifyCheckOverrides {
  const out: VerifyCheckOverrides = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!(id in VERIFY_CHECK_GROUP)) continue;
    if (typeof v === "string" && (VERIFY_OVERRIDE_VALUES as readonly string[]).includes(v)) {
      out[id as VerifyCheckId] = v as VerifyCheckOverride;
    }
  }
  return out;
}

/** Copie des réglages avec `mode` appliqué à `ids` (`null` = retour au défaut : l'entrée disparaît). */
export function withCheckOverride(
  current: VerifyCheckOverrides,
  ids: readonly VerifyCheckId[],
  mode: VerifyCheckOverride | null,
): VerifyCheckOverrides {
  const next: VerifyCheckOverrides = { ...current };
  for (const id of ids) {
    if (mode === null) delete next[id];
    else next[id] = mode;
  }
  return next;
}
