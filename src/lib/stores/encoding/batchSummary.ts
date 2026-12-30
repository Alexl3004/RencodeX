// ─────────────────────────────────────────────────────────────────────────────
// batchSummary.ts — synthèse de fin de lot (logique pure, sans Svelte ni Tauri).
// Alimente la revue de fin de lot (EndReview) ; testée seule (voir tests/batchSummary.test.ts).
// ─────────────────────────────────────────────────────────────────────────────
import type { EncodeSummary, FileResult } from "../types";
import { summarizeFailure } from "./errorExplain";
import { isOptimized, isTruncated, isUsable, TRUNCATED_HINT } from "./resultVerdict";
import { videoKeptReason } from "./sizeGuard";
import { VERIFY_CHECK_LABEL } from "./verify";

/**
 * Catégorie d'un fichier dans la synthèse.
 * - ok       : encodé, vérification OK (ou désactivée)
 * - warning  : encodé, vérification avec avertissement(s)
 * - suspect  : fichier produit mais vérification en échec (coupé, piste manquante…) : ni réussi, ni gain
 * - optimized : réencoder n'allégeait pas la vidéo, l'originale est gardée (compté à part)
 * - error    : échec d'encodage
 * - skipped / cancelled : non encodés (garde-fou taille, sortie existante, annulation)
 */
export type BatchRowKind = "ok" | "optimized" | "warning" | "suspect" | "error" | "skipped" | "cancelled";

export interface BatchRow {
  path: string;
  name: string;
  kind: BatchRowKind;
  /** Raison lisible (critères en avertissement, message d'erreur…). Vide pour un fichier OK. */
  detail: string;
  /** Mo gagnés sur ce fichier (0 si non encodé ; négatif si la sortie est plus lourde). */
  savedMb: number;
  /** Un rapport de vérification existe : la ligne peut ouvrir le rapport détaillé. */
  hasReport: boolean;
}

export interface BatchSummaryView {
  total: number;
  okCount: number;
  warningCount: number;
  suspectCount: number;
  optimizedCount: number;
  errorCount: number;
  skippedCount: number;
  cancelledCount: number;
  /** Mo économisés sur le lot (négatif si le lot a grossi). */
  savedMb: number;
  /** % de réduction du lot ; null si la taille d'origine est inconnue. */
  gainPct: number | null;
  totalSecs: number;
  /** Triées par gravité : erreurs, avertissements, ignorés, annulés, puis OK. */
  rows: BatchRow[];
}

const ORDER: Record<BatchRowKind, number> = { error: 0, suspect: 1, warning: 2, skipped: 3, cancelled: 4, optimized: 5, ok: 6 };

/** Première ligne d'un message d'erreur (les sorties FFmpeg font souvent plusieurs lignes). */
export function firstLine(msg: string | undefined | null): string {
  if (!msg) return "";
  return msg.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) ?? "";
}

function checkLabels(r: FileResult, status: "warning" | "failed"): string {
  const labels = (r.verify?.checks ?? [])
    .filter((c) => c.status === status)
    .map((c) => VERIFY_CHECK_LABEL[c.id] ?? c.id);
  return labels.join(", ");
}

export function classifyResult(r: FileResult): { kind: BatchRowKind; detail: string } {
  switch (r.status) {
    case "ok": {
      const v = r.verify?.status;
      if (v === "warning") return { kind: "warning", detail: checkLabels(r, "warning") || "Avertissement de vérification" };
      if (isTruncated(r)) return { kind: "suspect", detail: TRUNCATED_HINT };
      if (v === "failed") {
        const labels = checkLabels(r, "failed");
        return { kind: "suspect", detail: labels ? `Vérification échouée : ${labels}` : "Vérification échouée" };
      }
      if (isOptimized(r)) return { kind: "optimized", detail: videoKeptReason(r.size_guard!) };
      return { kind: "ok", detail: "" };
    }
    case "error":
      return { kind: "error", detail: r.error_msg ? summarizeFailure(r.error_msg).short : "Erreur d'encodage" };
    case "skipped":
      return { kind: "skipped", detail: firstLine(r.error_msg) };
    default:
      return { kind: "cancelled", detail: "" };
  }
}

/**
 * Construit la vue du récapitulatif. `nameOf` permet d'afficher le nom de sortie
 * courant (celui du tableau) plutôt que le nom brut renvoyé par le backend.
 */
export function buildBatchSummary(
  s: EncodeSummary,
  nameOf: (r: FileResult) => string = (r) => r.name,
): BatchSummaryView {
  const rows: BatchRow[] = s.files.map((r) => {
    const { kind, detail } = classifyResult(r);
    return {
      path: r.path,
      name: nameOf(r),
      kind,
      detail,
      savedMb: isUsable(r) ? r.original_mb - r.encoded_mb : 0,
      hasReport: !!r.verify,
    };
  });
  // Tri stable : à gravité égale, l'ordre de la file est conservé.
  const sorted = rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => ORDER[a.row.kind] - ORDER[b.row.kind] || a.i - b.i)
    .map((x) => x.row);

  const count = (k: BatchRowKind) => rows.filter((r) => r.kind === k).length;
  return {
    total: rows.length,
    okCount: count("ok"),
    warningCount: count("warning"),
    suspectCount: count("suspect"),
    optimizedCount: count("optimized"),
    errorCount: count("error"),
    skippedCount: count("skipped"),
    cancelledCount: count("cancelled"),
    savedMb: s.total_original_mb - s.total_encoded_mb,
    gainPct:
      s.total_original_mb > 0
        ? ((s.total_original_mb - s.total_encoded_mb) / s.total_original_mb) * 100
        : null,
    totalSecs: s.total_secs,
    rows: sorted,
  };
}
