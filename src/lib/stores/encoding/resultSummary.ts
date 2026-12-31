// Résumé du résultat d'un fichier terminé (helpers purs, sans store ni Tauri).
// Remplace le panneau de pistes en lecture seule pour un fichier « done » ou « error ».
import type { AppFile, FileResult, SourceActionOutcome } from "../types";
import { formatSize, formatTime, frNum, gainPct } from "../../utils";
import { sizeDeltaText } from "./sizeGuard";
import { explainError, summarizeFfmpegError } from "./errorExplain";

/** Nombre de lignes ffmpeg conservées pour un fichier en erreur. */
export const FAILURE_TAIL_LINES = 12;

export type ResultSummaryKind = "done" | "error";

/** Quel résumé afficher à la place du panneau de pistes ; null = panneau de pistes habituel. */
export function resultSummaryKind(file: Pick<AppFile, "status">): ResultSummaryKind | null {
  return file.status === "done" || file.status === "error" ? file.status : null;
}

export interface SizeSummary {
  before: string;
  /** Vide quand la taille de sortie n'est pas connue. */
  after: string;
  /** « -35.2% » / « +4.1% » ; « — » si non calculable. */
  delta: string;
  /** Gain en % (positif = plus léger) ; « -- » si non calculable. */
  gain: string;
  /** Sortie plus lourde que la source. */
  heavier: boolean;
  /** « 350.0 MB économisés » / « 50.0 MB de plus » ; vide si non calculable. */
  saved: string;
}

/** Tailles avant / après d'un fichier encodé. */
export function sizeSummary(
  file: Pick<AppFile, "size_mb" | "result">,
): SizeSummary {
  const before = file.result?.original_mb || file.size_mb;
  const encoded = file.result?.encoded_mb;
  const known = typeof encoded === "number" && Number.isFinite(encoded) && encoded > 0;
  return {
    before: formatSize(before),
    after: known ? formatSize(encoded) : "",
    delta: known ? sizeDeltaText(before, encoded) : "—",
    gain: known ? gainPct(before, encoded) : "--",
    heavier: known && before > 0 && encoded > before,
    saved: known && before > 0
      ? encoded <= before
        ? `${formatSize(before - encoded)} économisés`
        : `${formatSize(encoded - before)} de plus`
      : "",
  };
}

/**
 * Dernières lignes de la sortie stderr ffmpeg (`error_msg`) : les retours chariot de la
 * progression deviennent de vrais sauts de ligne, les lignes vides sont retirées.
 */
export function failureTail(raw?: string | null, max = FAILURE_TAIL_LINES): string[] {
  const lines = (raw ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() !== "");
  return max > 0 ? lines.slice(-max) : [];
}

/** Message d'erreur du fichier : celui du fichier, à défaut celui de son résultat. */
export function failureRaw(file: Pick<AppFile, "error_msg" | "result">): string {
  return file.error_msg ?? file.result?.error_msg ?? "";
}

export interface EncodeStats {
  /** Durée réelle de l'encodage (« 12m 03s ») ; « --:-- » si inconnue. */
  encodeTime: string;
  /** Durée du média (« 01h 32m 10s »). */
  mediaDuration: string;
  /** Vitesse relative au temps réel (« 2.4× temps réel ») ; vide si non calculable. */
  speed: string;
}

/** Durée d'encodage, durée du média et vitesse moyenne d'un fichier encodé. */
export function encodeStats(file: Pick<AppFile, "duration_secs" | "result">): EncodeStats {
  const r = file.result;
  const media = r?.duration_secs || file.duration_secs || 0;
  const enc = r?.encode_secs ?? 0;
  const ok = enc > 0 && media > 0 && Number.isFinite(enc) && Number.isFinite(media);
  return {
    encodeTime: enc > 0 ? formatTime(enc) : "--:--",
    mediaDuration: media > 0 ? formatTime(media) : "--:--",
    speed: ok ? `${frNum(media / enc, media / enc >= 10 ? 0 : 1)}× temps réel` : "",
  };
}

/** Les tailles sont en Mo de 1024² octets, les débits en millions de bits (comme ffprobe). */
const MIB_IN_MEGABITS = (1_048_576 * 8) / 1_000_000;

/** Débit moyen global (conteneur compris) en Mb/s : « 8,4 Mb/s » ; « — » si non calculable. */
export function avgBitrate(mb: number, durationSecs: number): string {
  if (!(mb > 0) || !(durationSecs > 0) || !Number.isFinite(mb) || !Number.isFinite(durationSecs)) return "—";
  return `${frNum((mb * MIB_IN_MEGABITS) / durationSecs, 1)} Mb/s`;
}

export interface BitrateSummary { before: string; after: string }

/** Débits moyens avant / après ; `after` vide quand la sortie n'est pas connue. */
export function bitrateSummary(file: Pick<AppFile, "size_mb" | "duration_secs" | "result">): BitrateSummary {
  const dur = file.result?.duration_secs || file.duration_secs;
  const before = file.result?.original_mb || file.size_mb;
  const enc = file.result?.encoded_mb;
  return {
    before: avgBitrate(before, dur),
    after: typeof enc === "number" && enc > 0 ? avgBitrate(enc, dur) : "",
  };
}

export const SOURCE_OUTCOME_LABEL: Record<SourceActionOutcome, string> = {
  moved: "Déplacée",
  trashed: "À la corbeille",
  kept: "Conservée",
  failed: "Action impossible",
};

export interface SourceSummary {
  label: string;
  /** Phrase lisible fournie par le backend. */
  message: string;
  target?: string;
  failed: boolean;
}

/** Sort de la source ; null si aucune action n'a été configurée / exécutée. */
export function sourceSummary(result: Pick<FileResult, "source_action"> | null | undefined): SourceSummary | null {
  const a = result?.source_action;
  if (!a) return null;
  return {
    label: SOURCE_OUTCOME_LABEL[a.outcome] ?? a.outcome,
    message: a.message,
    target: a.target,
    failed: a.outcome === "failed",
  };
}

/** Action suggérée pour un échec ffmpeg (undefined si la cause n'est pas reconnue). */
export function failureHint(raw?: string | null): string | undefined {
  const line = summarizeFfmpegError((raw ?? "").replace(/\r\n?/g, "\n"));
  return line ? explainError(line).hint : undefined;
}
