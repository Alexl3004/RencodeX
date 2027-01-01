// renderModel.ts — chiffres de la vue Rendu (affichage seul) : taille de sortie estimée, bilan du lot en direct,
// libellés d'état et de temps des lignes du tableau.
//   · estimation de taille : taux de compression moyen des fichiers déjà terminés du lot, appliqué à la source ;
//     aucun fichier terminé → inconnue (`null`), jamais inventée.

import type { AppFile } from "#lib/stores/types";
import { clock, type TimelineBlock } from "./batchTimeline";

type RFile = Pick<AppFile, "path" | "status" | "size_mb"> & {
  result?: { status?: string; original_mb: number; encoded_mb: number; encode_secs: number; verify?: { status: string } | null } | null;
};

function okResults(files: readonly RFile[]) {
  return files.filter((f) => f.status === "done" && f.result && f.result.verify?.status !== "failed" && f.result.original_mb > 0 && f.result.encoded_mb > 0).map((f) => f.result!);
}

/** Taux sortie / source moyen des fichiers terminés (0–n) ; `null` sans fichier terminé. */
export function doneRatio(files: readonly RFile[]): number | null {
  const ok = okResults(files);
  const orig = ok.reduce((s, r) => s + r.original_mb, 0);
  const enc = ok.reduce((s, r) => s + r.encoded_mb, 0);
  return orig > 0 ? enc / orig : null;
}

export function estimateOutputMb(sizeMb: number, ratio: number | null): number | null {
  return ratio !== null && sizeMb > 0 ? sizeMb * ratio : null;
}

/** Nom d'un fichier du lot : œuvre (TMDB ou nom nettoyé) et épisode, à part pour rester lisible quand l'œuvre est coupée. */
export function fileLabel(
  f: Pick<AppFile, "output_name"> & { remote_kind?: { title?: string | null } | null; cleaned?: { title?: string; season_episode?: string } | null },
): { work: string; episode: string } {
  const work = f.remote_kind?.title?.trim() || f.cleaned?.title?.trim() || "";
  return work ? { work, episode: f.cleaned?.season_episode?.trim() || "" } : { work: f.output_name, episode: "" };
}

/** En dessous, la taille écrite ne dit rien de la taille finale (en-têtes, premières images). */
const PROJECTION_MIN_PCT = 5;

/**
 * Taille déjà encodée du fichier en cours et taille finale estimée (Mo). L'estimation prolonge ce qui est écrit ;
 * au tout début, elle vient du taux des fichiers terminés (`ratio`), sinon elle est inconnue.
 */
export function encodedSoFar(
  p: { percent: number; encoded_bytes?: number | null } | null,
  sourceMb: number,
  ratio: number | null,
): { doneMb: number | null; totalMb: number | null } {
  const doneMb = p?.encoded_bytes ? p.encoded_bytes / 1_048_576 : null;
  const totalMb = p && doneMb !== null && p.percent >= PROJECTION_MIN_PCT ? doneMb / (p.percent / 100) : estimateOutputMb(sourceMb, ratio);
  // Un taux optimiste ne doit pas annoncer moins que ce qui est déjà écrit.
  return { doneMb, totalMb: totalMb !== null && doneMb !== null ? Math.max(totalMb, doneMb) : totalMb };
}

export interface Bilan {
  done: number;
  total: number;
  failed: number;
  savedMb: number;
  /** Gain sur les terminés, en % de leur source ; `null` sans terminé. */
  savedPct: number | null;
  /** Sortie estimée du lot entier ; `null` sans terminé. */
  outputMb: number | null;
}

export function bilan(files: readonly RFile[]): Bilan {
  const ok = okResults(files);
  const orig = ok.reduce((s, r) => s + r.original_mb, 0);
  const enc = ok.reduce((s, r) => s + r.encoded_mb, 0);
  const ratio = orig > 0 ? enc / orig : null;
  const rest = files.filter((f) => f.status !== "done" && f.status !== "error" && f.status !== "cancelled" && f.status !== "skipped");
  return {
    done: files.filter((f) => f.status === "done").length,
    total: files.length,
    failed: files.filter((f) => f.status === "error").length,
    savedMb: orig - enc,
    savedPct: orig > 0 ? (100 * (orig - enc)) / orig : null,
    outputMb: ratio !== null ? enc + rest.reduce((s, f) => s + f.size_mb * ratio, 0) : null,
  };
}

/** « 3 min 50 », « 45 s », « 1 h 02 ». */
export function shortSecs(secs: number): string {
  if (!(secs > 0)) return "—";
  const s = Math.round(secs);
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} h ${String(m).padStart(2, "0")}`;
  return `${m} min ${String(s % 60).padStart(2, "0")}`;
}

/** Durée longue des tableaux du panneau Lot : « 9 min 31 s », « 45 s », « 1 h 02 min ». */
export function durText(secs: number): string {
  if (!(secs > 0)) return "—";
  const s = Math.round(secs);
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} h ${String(m).padStart(2, "0")} min`;
  return `${m} min ${String(s % 60).padStart(2, "0")} s`;
}

/** État d'une ligne du tableau. */
export function rowState(b: TimelineBlock, f: RFile, paused: boolean): { text: string; tone: "ok" | "run" | "warn" | "err" | "muted" } {
  if (b.state === "done") {
    const v = f.result?.verify?.status;
    if (v === "failed") return { text: "Terminé · vérification en échec", tone: "err" };
    if (v === "warning") return { text: "Terminé · à vérifier", tone: "warn" };
    return { text: v === "ok" ? "Terminé · vérifié" : "Terminé", tone: "ok" };
  }
  if (b.state === "run") return { text: `${paused ? "En pause" : "En cours"} · ${Math.round(b.progress * 100)} %`, tone: paused ? "warn" : "run" };
  if (b.state === "error") return { text: "Échec", tone: "err" };
  if (b.state === "cancelled") return { text: "Annulé", tone: "muted" };
  if (b.state === "skipped") return { text: "Ignoré", tone: "muted" };
  return { text: b.startMs !== null ? `vers ${clock(b.startMs)}` : "En attente", tone: "muted" };
}

/** Temps d'encodage d'une ligne : réel (terminé), heure de fin (en cours), estimé (en attente). */
export function rowTime(b: TimelineBlock, f: RFile): string {
  if (b.state === "done" || b.state === "error") return shortSecs(f.result?.encode_secs ?? 0);
  if (b.state === "run") return b.endMs !== null ? `fin ${clock(b.endMs)}` : "—";
  if (b.state === "next" && b.startMs !== null && b.endMs !== null) return `≈ ${shortSecs((b.endMs - b.startMs) / 1000)}`;
  return "—";
}

// ── Colonnes Contrôles et Destination du tableau « Lot en cours » ──

/**
 * Contrôles d'un fichier terminé : statut de la vérification et score de qualité (« OK · VMAF 95,2 »). `null` = rien
 * à montrer (pas terminé, ou aucun contrôle demandé). Le ton suit la vérification ; un score seul reste neutre.
 */
export function rowControls(
  b: Pick<TimelineBlock, "state">,
  f: { result?: { verify?: { status: string } | null; quality_metric?: string; quality_score?: number } | null },
): { text: string; tone: "ok" | "warn" | "err" | "muted" } | null {
  if (b.state !== "done" || !f.result) return null;
  const v = f.result.verify?.status;
  const verify = v === "ok" ? "OK" : v === "warning" ? "Avertissement" : v === "failed" ? "Échec" : null;
  const score = f.result.quality_score;
  const metric = f.result.quality_metric;
  const scoreText = typeof score === "number" && metric
    ? `${metric.toUpperCase()} ${score.toLocaleString("fr-FR", { maximumFractionDigits: metric === "ssim" ? 3 : 1 })}`
    : null;
  const text = [verify, scoreText].filter(Boolean).join(" · ");
  if (!text) return null;
  return { text, tone: v === "ok" ? "ok" : v === "warning" ? "warn" : v === "failed" ? "err" : "muted" };
}

/** Dossier d'un chemin de fichier (sans le nom). */
export function dirOf(path: string): string {
  const i = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  return i > 0 ? path.slice(0, i) : path;
}

/**
 * Destination d'une ligne : terminé = dossier où la sortie est réellement (rangée en bibliothèque ou non) ; sinon le
 * dossier prévu (bibliothèque si le tri la range, `planned`, sinon dossier de sortie). `exact` = chemin constaté.
 */
export function rowDestination(
  b: Pick<TimelineBlock, "state">,
  f: { result?: { output_path?: string } | null },
  planned: string | null,
  outputDir: string,
): { dir: string; exact: boolean } | null {
  if (b.state === "done" && f.result?.output_path) return { dir: dirOf(f.result.output_path), exact: true };
  if (b.state === "run" || b.state === "next") {
    const dir = planned ?? outputDir;
    return dir ? { dir, exact: false } : null;
  }
  return null;
}

// ── Largeur des colonnes du tableau « Lot en cours » ──

export type RunColumn = "name" | "state" | "dur" | "size" | "gain" | "ctl" | "dest";

/** Colonnes dans l'ordre d'affichage : largeur minimale (contenu usuel lisible) et confortable, en px. */
const RUN_COLUMNS: readonly { id: RunColumn; min: number; max: number }[] = [
  { id: "name", min: 160, max: Infinity },
  { id: "state", min: 88, max: 120 },
  { id: "dur", min: 84, max: 96 },
  { id: "size", min: 128, max: 148 },
  { id: "gain", min: 60, max: 64 },
  { id: "ctl", min: 92, max: 128 },
  { id: "dest", min: 100, max: Infinity },
];
/** Colonnes masquées quand la place manque, la moins utile pendant l'encodage d'abord. */
const RUN_DROP_ORDER: readonly RunColumn[] = ["dest", "ctl", "dur"];

/**
 * Colonnes affichées et gabarit de grille pour `width` px disponibles : elles se resserrent jusqu'à leur minimum, puis
 * les moins utiles se masquent. `hasValue` = colonnes qui ont quelque chose à montrer. Largeur inconnue (0) = toutes.
 * La place libre va au nom du fichier, partagée avec Destination quand elle est affichée.
 */
export function runColumns(width: number, hasValue: ReadonlySet<RunColumn>): { shown: ReadonlySet<RunColumn>; template: string } {
  let cols = RUN_COLUMNS.filter((c) => hasValue.has(c.id));
  const need = () => cols.reduce((s, c) => s + c.min, 0);
  if (width > 0) {
    for (const id of RUN_DROP_ORDER) {
      if (need() <= width) break;
      cols = cols.filter((c) => c.id !== id);
    }
  }
  return {
    shown: new Set(cols.map((c) => c.id)),
    template: cols.map((c) => `minmax(${c.min}px, ${c.max === Infinity ? "1fr" : `${c.max}px`})`).join(" "),
  };
}

/** Onglet du « Lot en cours » où se range un fichier. Une vérification en échec ou en avertissement est « à vérifier ». */
export type RunTab = "run" | "next" | "done" | "check" | "error" | "skipped";
export function runTab(b: TimelineBlock, f: RFile): RunTab {
  if (b.state === "done") return ["warn", "err"].includes(rowState(b, f, false).tone) ? "check" : "done";
  return b.state === "cancelled" ? "skipped" : b.state;
}

// ── Bilan du lot terminé ──

export interface VerdictCounts {
  total: number;
  okCount: number;
  warningCount: number;
  errorCount: number;
  skippedCount: number;
  cancelledCount: number;
}

/** Verdict du bilan : ton (pire état), surtitre et titre. */
export function bilanVerdict(c: VerdictCounts): { tone: "ok" | "warn" | "err"; kicker: string; title: string } {
  const encoded = c.okCount + c.warningCount;
  const toSee = c.errorCount + c.warningCount + c.skippedCount;
  const tone = c.errorCount > 0 ? "err" : c.warningCount + c.skippedCount + c.cancelledCount > 0 ? "warn" : "ok";
  const s = (n: number) => (n > 1 ? "s" : "");
  const kicker =
    c.total > 0 && c.cancelledCount === c.total ? "Lot annulé"
    : `${c.cancelledCount > 0 ? "Lot interrompu" : "Lot terminé"}${toSee > 0 ? ` · ${toSee} point${s(toSee)} à voir` : c.cancelledCount > 0 ? "" : " sans anomalie"}`;
  const title =
    encoded === 0 ? "Aucun fichier encodé"
    : encoded === c.total ? `${c.total} fichier${s(c.total)} encodé${s(c.total)}`
    : `${encoded} fichier${s(encoded)} encodé${s(encoded)} sur ${c.total}`;
  return { tone, kicker, title };
}

/** Dossier de sortie commun d'une liste de fichiers produits (`multiple` : plusieurs dossiers sous ce parent). */
export function outputFolder(paths: readonly string[]): { dir: string; multiple: boolean } | null {
  const dirs = [...new Set(paths.filter(Boolean).map((p) => p.replace(/[\\/][^\\/]*$/, "")))];
  if (dirs.length === 0) return null;
  if (dirs.length === 1) return { dir: dirs[0], multiple: false };
  const split = dirs.map((d) => d.split(/[\\/]/));
  const common: string[] = [];
  for (let i = 0; split.every((p) => i < p.length && p[i].toLowerCase() === split[0][i].toLowerCase()); i++) common.push(split[0][i]);
  return common.length > 0 ? { dir: common.join("\\"), multiple: true } : null;
}
