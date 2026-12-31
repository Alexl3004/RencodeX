// ─────────────────────────────────────────────────────────────────────────────
// progressView.ts — logique d'affichage pure (sans Svelte, sans Tauri).
// Issue de l'ancien ProgressPanel.svelte ; partagée par ProgressStrip
// et MenuBar, et testable seule (voir tests/progressView.test.ts).
// ─────────────────────────────────────────────────────────────────────────────
import type {
  AppFile,
  EncodeSummary,
  FileResult,
  ProgressEvent,
  SubExtractProgress,
} from "../types";
import { isOptimized, isSuspect, isUsable } from "./resultVerdict";
import { BUILTIN_PRESETS } from "../prefs/builtinPresets";

// ── Sélection ────────────────────────────────────────────────────────────────

export interface SelectionState {
  encodeMode: boolean;
  encodeSelected: ReadonlySet<string>;
  extractMode: boolean;
  extractSelected: ReadonlySet<string>;
}

export function isSelectionActive(sel: SelectionState): boolean {
  return (
    (sel.encodeMode && sel.encodeSelected.size > 0) ||
    (sel.extractMode && sel.extractSelected.size > 0)
  );
}

/** Fichiers concernés par le lot : sélection d'encodage > sélection d'extraction > tous. */
export function selectActiveFiles(files: AppFile[], sel: SelectionState): AppFile[] {
  if (sel.encodeMode && sel.encodeSelected.size > 0)
    return files.filter((f) => sel.encodeSelected.has(f.path));
  if (sel.extractMode && sel.extractSelected.size > 0)
    return files.filter((f) => sel.extractSelected.has(f.path));
  return files;
}

// ── Progression ──────────────────────────────────────────────────────────────

/** En dessous, la vitesse n'est pas fiable : l'UI affiche « — ». */
export const SPEED_MIN = 0.05;

export function isSpeedKnown(p: ProgressEvent | null): boolean {
  return p ? p.speed > SPEED_MIN : false;
}

/** Progression globale du lot (0–100). */
export function computeTotalPercent(p: ProgressEvent | null): number {
  if (!p || p.file_total <= 0) return 0;
  const v = ((p.file_index + p.percent / 100) / p.file_total) * 100;
  return Math.min(100, Math.max(0, v));
}

/** Progression globale de l'extraction de sous-titres (0–100). */
export function computeExtractPercent(sp: SubExtractProgress | null): number {
  if (!sp || sp.file_total <= 0) return 0;
  return Math.min(100, Math.max(0, (sp.file_index / sp.file_total) * 100));
}

export function outputName(f: Pick<AppFile, "output_name" | "output_ext">): string {
  return f.output_name + f.output_ext;
}

/** Retrouve le fichier correspondant au nom envoyé par le backend. */
export function findByProgressName(files: AppFile[], name: string): AppFile | null {
  return files.find((f) => f.filename === name || f.path.endsWith(name)) ?? null;
}

// ── Gain estimé du lot (en cours d'encodage) ─────────────────────────────────

export interface BatchGainEstimate {
  avgRatio: number;
  estimatedTotalMb: number;
  /** En % de réduction (positif = gain). */
  gainPct: number;
}

export function estimateBatchGain(activeFiles: AppFile[]): BatchGainEstimate | null {
  const done = activeFiles.filter(
    (f) => f.status === "done" && isUsable(f.result) && f.result!.original_mb > 0,
  );
  if (done.length === 0) return null;

  const avgRatio =
    done.reduce((s, f) => s + f.result!.encoded_mb / f.result!.original_mb, 0) / done.length;
  const totalOriginalMb = activeFiles.reduce((s, f) => s + f.size_mb, 0);
  if (totalOriginalMb === 0) return null;

  const realEncodedMb = done.reduce((s, f) => s + f.result!.encoded_mb, 0);
  const remainingOriginalMb = activeFiles
    .filter((f) => f.status !== "done" && f.status !== "error")
    .reduce((s, f) => s + f.size_mb, 0);
  const estimatedTotalMb = realEncodedMb + remainingOriginalMb * avgRatio;

  return {
    avgRatio,
    estimatedTotalMb,
    gainPct: ((totalOriginalMb - estimatedTotalMb) / totalOriginalMb) * 100,
  };
}

// ── Résumé de fin ────────────────────────────────────────────────────────────

export interface SummaryView {
  total: number;
  okCount: number;
  /** Écrits mais à vérifier (`resultVerdict.ts`). */
  suspect: FileResult[];
  /** Vidéo d'origine gardée : comptés à part, pas dans `okCount`. */
  optimizedCount: number;
  cancelledCount: number;
  skippedCount: number;
  /** Uniquement les vrais échecs (status "error"). */
  failed: FileResult[];
  /** « Annulé » seulement si aucun succès et au moins une annulation. */
  wasCancelled: boolean;
  allOk: boolean;
}

export function summarize(s: EncodeSummary): SummaryView {
  const optimizedCount = s.files.filter(isOptimized).length;
  const okCount = s.files.filter(isUsable).length - optimizedCount;
  const suspect = s.files.filter(isSuspect);
  const cancelledCount = s.files.filter((f) => f.status === "cancelled").length;
  const skippedCount = s.files.filter((f) => f.status === "skipped").length;
  const failed = s.files.filter((f) => f.status === "error");
  return {
    total: s.files.length,
    okCount,
    suspect,
    optimizedCount,
    cancelledCount,
    skippedCount,
    failed,
    wasCancelled: cancelledCount > 0 && okCount + optimizedCount === 0 && suspect.length === 0,
    allOk: s.files.length > 0 && okCount + optimizedCount === s.files.length,
  };
}

/** « 3 sur 5 réussis · 1 déjà optimisée » ; rien que des vidéos déjà optimisées : « 2 déjà optimisées » (pas « 0 réussi »). */
export function lotResultText(ok: number, total: number, optimized: number, suspect = 0): string {
  const kept = optimized > 0 ? `${optimized} déjà optimisée${optimized > 1 ? "s" : ""}` : "";
  return [
    ok === 0 && optimized > 0 ? "" : `${ok} sur ${total} réussis`,
    kept,
    suspect > 0 ? `${suspect} à vérifier` : "",
  ].filter(Boolean).join(" · ");
}

// ── Agrégats de la liste (ProgressStrip, au repos) ────────────────────────────

export interface Aggregates {
  count: number;
  totalMb: number;
  /** Taille des seuls fichiers prêts : le point de départ de l'estimation, qui ne porte que sur eux. */
  readyMb: number;
  readyCount: number;
  errorCount: number;
  subCount: number;
}

export function aggregateFiles(files: AppFile[]): Aggregates {
  return {
    count: files.length,
    totalMb: files.reduce((s, f) => s + f.size_mb, 0),
    readyMb: files.reduce((s, f) => (f.status === "ready" ? s + f.size_mb : s), 0),
    readyCount: files.filter((f) => f.status === "ready").length,
    errorCount: files.filter((f) => f.status === "error").length,
    subCount: files.reduce((s, f) => s + f.sub_langs.length + (f.external_subs?.length ?? 0), 0),
  };
}

// ── Résumé des réglages ──────────────────────────────────────────────────────

// Libellés lus dans la liste des préréglages intégrés : une copie à part se désynchronisait
// (« Haute qualité » affiché « Qualité », « Copie / Remux » affiché « Personnalisé »).
const BUILTIN_PRESET_LABELS: ReadonlyMap<string, string> = new Map(BUILTIN_PRESETS.map((p) => [p.id, p.label]));

export function presetLabel(
  id: string | null | undefined,
  customPresets: ReadonlyArray<{ id: string; label: string }>,
): string | null {
  if (!id) return null;
  return BUILTIN_PRESET_LABELS.get(id) ?? customPresets.find((p) => p.id === id)?.label ?? null;
}

export function audioSummary(
  rules: Record<string, { action: string; targetCodec: string }>,
  bitrate: number | string,
): string {
  const values = Object.values(rules);
  const allCopy = values.every((r) => r.action === "copy");
  if (allCopy || rules["__default__"]?.action === "copy") return "Copie";
  const targets = new Set(
    values.filter((r) => r.action === "reencode").map((r) => r.targetCodec.toUpperCase()),
  );
  const targetStr = targets.size > 0 ? [...targets].sort().join("/") : "AAC";
  return `${targetStr} · ${bitrate}k`;
}