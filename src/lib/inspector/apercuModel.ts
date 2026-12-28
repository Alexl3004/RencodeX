// apercuModel.ts — logique pure de l'onglet « Aperçu » de l'inspecteur (sans Svelte, sans Tauri).
//
//  · Mono : « Source → Sortie » (nom de sortie), taille estimée avec variation en %, alertes.
//  · Multi : résumé du lot (nombre, taille source, estimation de sortie) + tableau des renommages,
//    avec les collisions de noms mises en évidence.
//
// Les estimations (taille / durée) et les contrôles de collision viennent de commandes Tauri déjà
// existantes (`estimate_batch`, `check_output_collisions`) : ce module ne fait que mettre en forme.
// Testé seul : voir tests/apercuModel.test.ts.

import { LOW_GAIN_LABEL } from "#lib/fileTable/outputEstimate";
import type { AppFile, OutputExistsPolicy } from "../stores/types";
import {
  collisionOutcome,
  type BlockReason,
  type CollisionOutcome,
  type OutputCollisionReport,
} from "../stores/encoding/preflight";
import { formatBytes, formatApproxDuration, type BatchEstimate } from "../stores/encoding/diskSpace";

const MB = 1_048_576;

// ── Nom de sortie ────────────────────────────────────────────────────────────

/** Nom complet du fichier de sortie (extension comprise). */
export function outputFileName(f: Pick<AppFile, "output_name" | "output_ext">): string {
  return f.output_name + f.output_ext;
}

/** Vrai si le nom de sortie diffère du nom source (sinon : rien n'est renommé). */
export function isRenamed(f: Pick<AppFile, "filename" | "output_name" | "output_ext">): boolean {
  return outputFileName(f).toLowerCase() !== f.filename.toLowerCase();
}

/** Clé de comparaison d'un nom de sortie : Windows ignore la casse. */
function nameKey(f: Pick<AppFile, "output_name" | "output_ext">): string {
  return outputFileName(f).toLowerCase();
}

/**
 * Chemins dont le nom de sortie est aussi visé par un AUTRE fichier prêt de la liste.
 * Calcul local, instantané (le backend confirme ensuite, et ajoute « le fichier existe déjà »).
 */
export function localDuplicates(files: readonly AppFile[]): Set<string> {
  const byName = new Map<string, string[]>();
  for (const f of files) {
    if (f.status !== "ready" || !f.output_name) continue;
    const k = nameKey(f);
    const list = byName.get(k);
    if (list) list.push(f.path);
    else byName.set(k, [f.path]);
  }
  const out = new Set<string>();
  for (const paths of byName.values()) if (paths.length > 1) for (const p of paths) out.add(p);
  return out;
}

// ── Collisions ───────────────────────────────────────────────────────────────

export interface NameIssue {
  outcome: CollisionOutcome;
  reason: BlockReason;
  /** Phrase courte, prête à afficher. */
  label: string;
}

const LABELS: Record<CollisionOutcome, Record<BlockReason, string>> = {
  blocked: {
    duplicate: "Même nom qu'un autre fichier du lot : ne sera pas encodé",
    source: "La sortie est le fichier source : ne sera pas encodé",
    exists: "Le fichier de sortie existe déjà : sera ignoré",
  },
  overwritten: {
    duplicate: "Même nom qu'un autre fichier du lot",
    source: "La sortie est le fichier source",
    exists: "Le fichier de sortie existe déjà : sera écrasé",
  },
  renamed: {
    duplicate: "Même nom qu'un autre fichier du lot : sera numéroté",
    source: "La sortie est le fichier source : sera numérotée",
    exists: "Le fichier de sortie existe déjà : sera numéroté",
  },
};

export interface NameIssueInput {
  /** Doublons détectés localement (voir `localDuplicates`). */
  duplicates: ReadonlySet<string>;
  /** Rapport du backend (`job_id` = chemin source) ; `null` = indisponible. */
  collisions: readonly OutputCollisionReport[] | null;
  /** Chemin source → chemin de sortie, pour repérer « la sortie est la source ». */
  outputPaths?: ReadonlyMap<string, string>;
  policy: OutputExistsPolicy;
}

const normalize = (p: string) => p.replace(/\//g, "\\").toLowerCase();

/** Problème de nom de sortie de chaque fichier concerné (les autres sont absents de la table). */
export function nameIssues(paths: readonly string[], input: NameIssueInput): Map<string, NameIssue> {
  const byId = new Map((input.collisions ?? []).map((c) => [c.job_id, c] as const));
  const out = new Map<string, NameIssue>();
  for (const path of paths) {
    const remote = byId.get(path);
    const outPath = input.outputPaths?.get(path);
    const r = collisionOutcome(
      input.policy,
      {
        duplicate: input.duplicates.has(path) || !!remote?.duplicate,
        already_exists: !!remote?.already_exists,
      },
      outPath !== undefined && normalize(outPath) === normalize(path),
    );
    if (r) out.set(path, { ...r, label: LABELS[r.outcome][r.reason] });
  }
  return out;
}

/** Nombre de fichiers par conséquence (pour l'en-tête du tableau). */
export function countOutcomes(issues: ReadonlyMap<string, NameIssue>): Record<CollisionOutcome, number> {
  const c: Record<CollisionOutcome, number> = { blocked: 0, overwritten: 0, renamed: 0 };
  for (const i of issues.values()) c[i.outcome]++;
  return c;
}

// ── Taille estimée ───────────────────────────────────────────────────────────

export interface SizeView {
  sourceLabel: string;
  /** « ≈ 1.80 GB » ; null = taille non estimable. */
  outputLabel: string | null;
  /** « −57 % » / « +3 % » ; null si inconnu. */
  deltaLabel: string | null;
  /** Négatif (gain) → true. */
  smaller: boolean;
  /** « jusqu'à 2.10 GB » (pire cas) ; null si identique à l'attendu. */
  worstLabel: string | null;
  /** « ≈ 45 min » ; null si non estimable. */
  timeLabel: string | null;
  /** true = taille tirée du codec et du CQ (aucun historique d'encodage) : à présenter comme un ordre de grandeur. */
  indicative: boolean;
}

/** Variation en % entre la source et la sortie estimée (arrondie, signe typographique). */
export function deltaPercent(sourceBytes: number, outputBytes: number): string | null {
  if (!(sourceBytes > 0) || !Number.isFinite(outputBytes) || outputBytes < 0) return null;
  const pct = Math.round(((outputBytes - sourceBytes) / sourceBytes) * 100);
  if (pct === 0) return "≈ 0 %";
  return `${pct < 0 ? "−" : "+"}${Math.abs(pct)} %`;
}

/** Met en forme l'estimation d'un fichier ou d'un lot. `sourceMb` = taille source (Mo). */
export function describeSize(sourceMb: number, est: BatchEstimate | null): SizeView {
  const sourceBytes = sourceMb * MB;
  const sourceLabel = formatBytes(sourceBytes);
  if (!est || est.expected_bytes === null) {
    return {
      sourceLabel,
      outputLabel: null,
      deltaLabel: null,
      smaller: false,
      worstLabel: null,
      timeLabel: est?.time ? `≈ ${formatApproxDuration(est.time.expected_secs)}` : null,
      indicative: false,
    };
  }
  // Source(s) déjà compacte(s) : pas de chiffre, seulement ce qui est probable.
  if (est.ratio?.low_gain) {
    return {
      sourceLabel, outputLabel: LOW_GAIN_LABEL, deltaLabel: null, smaller: false, worstLabel: null,
      timeLabel: est.time ? `≈ ${formatApproxDuration(est.time.expected_secs)}` : null,
      indicative: false,
    };
  }
  const worst = est.worst_bytes !== null && est.worst_bytes > est.expected_bytes ? est.worst_bytes : null;
  return {
    sourceLabel,
    outputLabel: `≈ ${formatBytes(est.expected_bytes)}`,
    deltaLabel: deltaPercent(sourceBytes, est.expected_bytes),
    smaller: est.expected_bytes < sourceBytes,
    worstLabel: worst !== null ? `jusqu'à ${formatBytes(worst)}` : null,
    timeLabel: est.time ? `≈ ${formatApproxDuration(est.time.expected_secs)}` : null,
    indicative: est.ratio?.from_defaults === true,
  };
}

/** Taille RÉELLE d'un fichier déjà encodé (résultat), à la place d'une estimation. */
export function describeActualSize(originalMb: number, encodedMb: number): SizeView {
  const sourceBytes = originalMb * MB;
  const outBytes = encodedMb * MB;
  return {
    sourceLabel: formatBytes(sourceBytes),
    outputLabel: formatBytes(outBytes),
    deltaLabel: deltaPercent(sourceBytes, outBytes),
    smaller: outBytes < sourceBytes,
    worstLabel: null,
    timeLabel: null,
    indicative: false,
  };
}

// ── Lot (multi-sélection) ────────────────────────────────────────────────────

export interface BatchSummary {
  count: number;
  /** Fichiers qui seront réellement encodés (statut « prêt »). */
  readyCount: number;
  /** Fichiers déjà terminés / en cours / en erreur : hors estimation. */
  otherCount: number;
  totalMb: number;
  /** Taille des seuls fichiers prêts (base de l'estimation). */
  readyMb: number;
  totalDurationSecs: number;
  /** Nombre de fichiers dont le nom change. */
  renamedCount: number;
}

export function summarizeBatch(files: readonly AppFile[]): BatchSummary {
  let readyCount = 0, totalMb = 0, readyMb = 0, totalDurationSecs = 0, renamedCount = 0;
  for (const f of files) {
    totalMb += f.size_mb;
    totalDurationSecs += f.duration_secs > 0 ? f.duration_secs : 0;
    if (f.status === "ready") {
      readyCount++;
      readyMb += f.size_mb;
    }
    if (f.output_name && isRenamed(f)) renamedCount++;
  }
  return {
    count: files.length,
    readyCount,
    otherCount: files.length - readyCount,
    totalMb,
    readyMb,
    totalDurationSecs,
    renamedCount,
  };
}

// ── Tableau des renommages ───────────────────────────────────────────────────

export interface RenameRow {
  path: string;
  source: string;
  output: string;
  renamed: boolean;
  /** Le nom de sortie n'est pas encore calculé (fichier en analyse…). */
  pending: boolean;
  issue: NameIssue | null;
}

/** Une ligne par fichier, dans l'ordre reçu. Les fichiers à problème ne sont pas réordonnés. */
export function renameRows(files: readonly AppFile[], issues: ReadonlyMap<string, NameIssue>): RenameRow[] {
  return files.map((f) => ({
    path: f.path,
    source: f.filename,
    output: outputFileName(f),
    renamed: isRenamed(f),
    pending: !f.output_name,
    issue: issues.get(f.path) ?? null,
  }));
}

/** Texte brut du tableau (bouton « Copier ») : « source → sortie », un fichier par ligne. */
export function renameRowsToText(rows: readonly RenameRow[]): string {
  return rows.map((r) => (r.pending ? `${r.source} → (en attente)` : `${r.source} → ${r.output}`)).join("\n");
}

// ── Alertes ──────────────────────────────────────────────────────────────────

export type AlertTone = "warn" | "error" | "info";

export interface ApercuAlert {
  id: string;
  tone: AlertTone;
  text: string;
  /** Si renseigné, le clic ouvre l'onglet Pistes filtré sur cette piste (index de flux). */
  trackIndex?: number | null;
}

const RANK: Record<AlertTone, number> = { error: 0, warn: 1, info: 2 };

/** Tri stable : erreurs, avertissements, informations. */
export function sortAlerts(alerts: readonly ApercuAlert[]): ApercuAlert[] {
  return alerts
    .map((a, i) => ({ a, i }))
    .sort((x, y) => RANK[x.a.tone] - RANK[y.a.tone] || x.i - y.i)
    .map((x) => x.a);
}

// ── Barres de comparaison source / sortie (onglet Sortie) ───────────────────

export interface SizeBars {
  /** Largeurs en fraction (0–1) de la plus grande des trois valeurs. */
  source: number;
  output: number;
  /** Pire cas (au-delà de la sortie attendue) ; null si inconnu ou identique. */
  worst: number | null;
}

/** Largeurs des barres « Source » et « Sortie » ; null si la sortie n'est pas connue. */
export function sizeBars(sourceBytes: number, outputBytes: number | null, worstBytes: number | null = null): SizeBars | null {
  if (!(sourceBytes > 0) || outputBytes === null || !Number.isFinite(outputBytes) || outputBytes < 0) return null;
  const worst = worstBytes !== null && worstBytes > outputBytes ? worstBytes : null;
  const max = Math.max(sourceBytes, outputBytes, worst ?? 0);
  return { source: sourceBytes / max, output: outputBytes / max, worst: worst !== null ? worst / max : null };
}

/** Chemin découpé en segments pour un fil d'Ariane (« D: › Anime › Encoder »). */
export function pathCrumbs(dir: string): string[] {
  return dir.split(/[\\/]+/).filter(Boolean);
}
