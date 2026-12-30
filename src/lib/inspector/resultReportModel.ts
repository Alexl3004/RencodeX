// resultReportModel.ts — modèle de vue du rapport de fin d'un fichier, affiché dans Avancé › Fichier source.
//
// Aucune nouvelle logique métier : tout est composé à partir des helpers existants
// (`resultSummary`, `verify`, `qualityMetric`, `errorExplain`, `sizeGuard`). Ce module ne fait que
// les ASSEMBLER en sections prêtes à afficher, par état, pour que le composant reste un simple rendu
// et que chaque état soit testable sans DOM. Les critères détaillés et les actions lourdes
// (ré-encodage ciblé, action différée sur la source) vivent dans l'onglet Vérification.

import type { AppFile, VerifyStatus } from "../stores/types";
import {
  bitrateSummary, encodeStats, failureHint, failureRaw, failureTail, resultSummaryKind,
  sizeSummary, sourceSummary,
} from "../stores/encoding/resultSummary";
import {
  VERIFY_CHECK_LABEL, VERIFY_STATUS_ICON, VERIFY_STATUS_LABEL, countChecks, groupVerifyChecks, verifyHeadline,
} from "../stores/encoding/verify";
import { formatQualityScoreExact } from "../stores/encoding/qualityMetric";
import { explainAnalysisError } from "../stores/encoding/analysisError";
import { summarizeFailure } from "../stores/encoding/errorExplain";
import { sizeGuardTooltip } from "../stores/encoding/sizeGuard";

/** Dernières lignes ffmpeg montrées pour un échec (la sortie complète est dans la modale d'erreur). */
export const REPORT_LOG_LINES = 6;

export type ReportState =
  | "none"            // fichier ni terminé ni en erreur : pas de rapport
  | "done-no-verify"  // terminé, vérification désactivée / absente
  | "done-ok"
  | "done-warning"
  | "done-failed"     // terminé, mais au moins un critère en échec
  | "error"           // échec d'encodage (sortie ffmpeg disponible ou non)
  | "error-analysis"; // erreur d'analyse du fichier : aucun encodage tenté

export type ReportTone = "default" | "success" | "warn" | "danger" | "muted";

export interface ReportRow {
  key: string;
  label: string;
  value: string;
  tone?: ReportTone;
  /** Infobulle (détail non affiché). */
  hint?: string;
  mono?: boolean;
}

export type ReportSectionId = "encode" | "size" | "quality" | "source" | "output" | "context";

export interface ReportSection {
  id: ReportSectionId;
  title: string;
  rows: ReportRow[];
}

export interface CriterionRow {
  id: string;
  label: string;
  message: string;
  status: VerifyStatus;
  icon: string;
  statusLabel: string;
  expected: string;
  actual: string;
}

export interface CriteriaGroup {
  id: string;
  label: string;
  worst: VerifyStatus;
  anomalies: CriterionRow[];
  oks: CriterionRow[];
}

export interface CriteriaView {
  tally: { ok: number; warning: number; failed: number };
  groups: CriteriaGroup[];
}

export interface FailureView {
  short: string;
  detail: string;
  hint?: string;
  /** Dernières lignes ffmpeg ; vide = rien de capturé. */
  lines: string[];
  /** Texte complet copiable (toutes les lignes conservées). */
  copyText: string;
}

export interface ResultReportView {
  state: ReportState;
  tone: "success" | "warn" | "danger" | "muted";
  title: string;
  headline: string;
  sections: ReportSection[];
  criteria: CriteriaView | null;
  failure: FailureView | null;
}

/** Ce que le composant sait et que le modèle ne peut pas deviner. */
export interface ReportContext {
  /** Préréglage effectif, CQ forcé compris (« HEVC Qualité · CQ 22 »). */
  presetText: string;
  /** Codec vidéo de SORTIE (« H.265 ») ; null quand la vidéo est copiée. */
  outputCodec: string | null;
  /** Codec vidéo de la source (« H.264 »). */
  sourceCodec: string;
  /** Score de qualité (VMAF / SSIM) activé dans les réglages. */
  qualityEnabled: boolean;
  /** Un lot tourne : pas de relance possible. */
  encoding: boolean;
  /** Dossier de sortie courant — repli quand le chemin exact de la sortie est inconnu. */
  outputDir: string;
}

// ── État ─────────────────────────────────────────────────────────────────────

export function reportState(file: Pick<AppFile, "status" | "result" | "error_msg">): ReportState {
  const kind = resultSummaryKind(file);
  if (!kind) return "none";
  if (kind === "error") return file.error_msg === undefined && !failureRaw(file) ? "error-analysis" : "error";
  const v = file.result?.verify;
  if (!v) return "done-no-verify";
  return v.status === "failed" ? "done-failed" : v.status === "warning" ? "done-warning" : "done-ok";
}

// ── Destination ──────────────────────────────────────────────────────────────

export interface Destination { path: string; kind: "file" | "dir" }

/**
 * Où est la sortie ? Chemin exact (`result.output_path`, posé par le backend) ; à défaut (session
 * enregistrée avant ce champ) le dossier de sortie courant ; sinon inconnu. `result.path` n'est JAMAIS
 * utilisé : c'est le chemin de la SOURCE.
 */
export function destinationOf(file: Pick<AppFile, "status" | "result">, outputDir: string): Destination | null {
  if (file.status !== "done") return null;
  const exact = file.result?.output_path;
  if (exact) return { path: exact, kind: "file" };
  const dir = outputDir.trim();
  return dir ? { path: dir, kind: "dir" } : null;
}

// ── Actions ──────────────────────────────────────────────────────────────────

export interface ReportActions {
  openDestination: { visible: boolean; path: string | null; title: string };
  copyPath: { visible: boolean; path: string | null; label: string; title: string };
  retry: { visible: boolean; enabled: boolean; title: string };
  /** Renvoi vers l'onglet Vérification : critères, ré-encodage ciblé, déplacer / corbeille la source. */
  advanced: { visible: boolean };
}

export function reportActions(
  file: Pick<AppFile, "status" | "path" | "result" | "error_msg">,
  ctx: Pick<ReportContext, "encoding" | "outputDir">,
): ReportActions {
  const state = reportState(file);
  const done = state.startsWith("done");
  const dest = destinationOf(file, ctx.outputDir);
  return {
    openDestination: {
      visible: done,
      path: dest?.path ?? null,
      title: !dest
        ? "Emplacement de la sortie inconnu"
        : dest.kind === "file"
          ? "Afficher le fichier encodé dans l'explorateur"
          : "Ouvrir le dossier de sortie (emplacement exact inconnu pour ce fichier)",
    },
    copyPath: done
      ? {
          visible: true,
          path: dest?.path ?? null,
          label: "Copier le chemin",
          title: dest ? (dest.kind === "file" ? "Copier le chemin du fichier encodé" : "Copier le dossier de sortie") : "Emplacement de la sortie inconnu",
        }
      : state === "error" || state === "error-analysis"
        ? { visible: true, path: file.path, label: "Copier le chemin", title: "Copier le chemin du fichier source" }
        : { visible: false, path: null, label: "Copier le chemin", title: "" },
    retry: {
      // Même condition que l'ancien bouton : échec d'encodage rejouable (error_msg défini).
      visible: state === "error" && file.error_msg !== undefined,
      enabled: !ctx.encoding,
      title: ctx.encoding ? "Un encodage est en cours" : "Relancer l'encodage de ce fichier",
    },
    advanced: { visible: done && !!file.result?.verify },
  };
}

// ── Critères ─────────────────────────────────────────────────────────────────

export function buildCriteria(report: NonNullable<NonNullable<AppFile["result"]>["verify"]>): CriteriaView {
  const toRow = (c: (typeof report.checks)[number]): CriterionRow => ({
    id: c.id,
    label: VERIFY_CHECK_LABEL[c.id] ?? c.id,
    message: c.message,
    status: c.status,
    icon: VERIFY_STATUS_ICON[c.status],
    statusLabel: VERIFY_STATUS_LABEL[c.status],
    expected: c.expected,
    actual: c.actual,
  });
  return {
    tally: countChecks(report),
    groups: groupVerifyChecks(report).map((g) => ({
      id: g.id,
      label: g.label,
      worst: g.worst,
      anomalies: g.checks.filter((c) => c.status !== "ok").map(toRow),
      oks: g.checks.filter((c) => c.status === "ok").map(toRow),
    })),
  };
}

// ── Vue complète ─────────────────────────────────────────────────────────────

const row = (key: string, label: string, value: string, extra: Partial<ReportRow> = {}): ReportRow =>
  ({ key, label, value, ...extra });

/**
 * Rapport court (Résumé de l'inspecteur) : « Taille » et « Écart » tiennent sur UNE ligne (« 888 Mo → 266 Mo · −70,1 % »),
 * pour que le Résumé d'un fichier terminé tienne sans défiler. Le ton (plus lourd) suit l'écart. Pure.
 */
export function compactSizeRows(rows: readonly ReportRow[]): ReportRow[] {
  const size = rows.find((r) => r.key === "size");
  const delta = rows.find((r) => r.key === "delta");
  if (!size || !delta) return [...rows];
  const merged: ReportRow = { ...size, value: `${size.value} · ${delta.value}`, tone: delta.tone, hint: size.hint ?? delta.hint };
  return rows.filter((r) => r !== delta).map((r) => (r === size ? merged : r));
}

export function buildResultReport(file: AppFile, ctx: ReportContext): ResultReportView {
  const state = reportState(file);
  if (state === "none") {
    return { state, tone: "muted", title: "", headline: "", sections: [], criteria: null, failure: null };
  }
  return state === "error" || state === "error-analysis"
    ? buildErrorReport(file, ctx, state)
    : buildDoneReport(file, ctx, state);
}

function buildDoneReport(file: AppFile, ctx: ReportContext, state: ReportState): ResultReportView {
  const r = file.result;
  const size = sizeSummary(file);
  const enc = encodeStats(file);
  const rate = bitrateSummary(file);
  const src = sourceSummary(r);
  const verify = r?.verify ?? null;
  const copy = !!file.video_copy;

  const sections: ReportSection[] = [];

  // Taille et débit
  const sizeRows: ReportRow[] = [
    row("size", "Taille", size.after ? `${size.before} → ${size.after}` : size.before, {
      hint: size.saved || undefined,
    }),
  ];
  if (size.after) {
    sizeRows.push(row("delta", "Écart", `${size.delta}${size.heavier ? " · plus lourd" : copy ? " · copie vidéo" : ""}`, {
      tone: size.heavier ? "warn" : "default",
      hint: size.saved || undefined,
    }));
  }
  if (r?.size_guard) {
    sizeRows.push(row("guard", "Garde-fou", r.size_guard.video_kept ? "Vidéo d'origine gardée" : r.size_guard.discarded ? "Sortie supprimée" : "Sortie plus lourde", {
      tone: r.size_guard.video_kept ? "default" : "warn",
      hint: sizeGuardTooltip(r.size_guard),
    }));
  }
  if (rate.after) sizeRows.push(row("bitrate", "Débit moyen", `${rate.before} → ${rate.after}`));
  sections.push({ id: "size", title: "Taille et débit", rows: sizeRows });

  // Encodage
  sections.push({
    id: "encode",
    title: "Encodage",
    rows: [
      row("mode", "Mode", copy ? "Copie vidéo (sans réencodage)" : "Réencodage"),
      row("codec", "Codec vidéo", copy ? `${ctx.sourceCodec} (conservé)` : (ctx.outputCodec ?? "—")),
      row("preset", "Préréglage", ctx.presetText),
      row("time", "Durée d'encodage", enc.speed ? `${enc.encodeTime} (${enc.speed})` : enc.encodeTime),
      row("media", "Durée du média", enc.mediaDuration),
    ],
  });

  // Qualité (VMAF / SSIM) : seulement si le réglage est actif ou si un score existe déjà
  const exact = formatQualityScoreExact(r?.quality_metric, r?.quality_score);
  if (exact) {
    sections.push({
      id: "quality",
      title: "Qualité",
      rows: [row("score", r?.quality_metric === "vmaf" ? "Score VMAF" : "Score SSIM", exact.replace(/^[A-Z]+:\s*/, ""), {
        hint: "Sortie comparée à la source",
      })],
    });
  } else if (ctx.qualityEnabled) {
    sections.push({
      id: "quality",
      title: "Qualité",
      rows: [row("score", "Score", "Non calculé", { tone: "muted", hint: "Calcul impossible ou en échec pour ce fichier" })],
    });
  }

  // Source
  sections.push({
    id: "source",
    title: "Fichier source",
    rows: src
      ? [row("source", "Action", src.label, { tone: src.failed ? "danger" : "default", hint: src.target ?? src.message }),
         ...(src.message ? [row("source-msg", "Détail", src.message, { tone: src.failed ? "danger" : "muted" })] : [])]
      : [row("source", "Action", "Conservée", { tone: "muted", hint: "Aucune action configurée" })],
  });

  // Sortie
  const dest = destinationOf(file, ctx.outputDir);
  const outRows = [row("out-name", "Fichier", `${file.output_name}${file.output_ext ? (file.output_ext.startsWith(".") ? "" : ".") + file.output_ext : ""}`)];
  if (dest) outRows.push(row("out-dest", dest.kind === "file" ? "Emplacement" : "Dossier", dest.path));
  sections.push({ id: "output", title: "Sortie", rows: outRows });

  const tone = state === "done-failed" ? "danger" : state === "done-warning" ? "warn" : state === "done-ok" ? "success" : "muted";
  const title =
    state === "done-failed" ? "Terminé — contrôles en échec"
    : state === "done-warning" ? "Terminé — avertissements"
    : "Encodage terminé";
  return {
    state,
    tone,
    title,
    headline: verify ? verifyHeadline(verify) : "Vérification désactivée",
    sections,
    criteria: verify ? buildCriteria(verify) : null,
    failure: null,
  };
}

function buildErrorReport(file: AppFile, ctx: ReportContext, state: ReportState): ResultReportView {
  const raw = failureRaw(file);
  const problem = explainAnalysisError(file.analysis_error, file.path);
  const f = summarizeFailure(raw);
  const hint = failureHint(raw);
  const analysis = state === "error-analysis";
  const r = file.result;
  const ctxRows: ReportRow[] = [
    row("size", "Taille source", sizeSummary({ size_mb: file.size_mb, result: undefined }).before),
    ...(file.duration_secs > 0 ? [row("media", "Durée du média", encodeStats({ duration_secs: file.duration_secs, result: undefined }).mediaDuration)] : []),
    row("preset", "Préréglage", ctx.presetText),
    ...(r && r.encode_secs > 0 ? [row("time", "Échec après", encodeStats({ duration_secs: 0, result: r }).encodeTime)] : []),
  ];
  return {
    state,
    tone: "danger",
    title: analysis ? "Fichier illisible" : "Échec de l'encodage",
    headline: analysis ? problem.message : f.short,
    sections: [{ id: "context", title: "Contexte", rows: ctxRows }],
    criteria: null,
    failure: analysis
      ? null
      : { short: f.short, detail: f.detail, hint, lines: failureTail(raw, REPORT_LOG_LINES), copyText: failureTail(raw).join("\n") },
  };
}
