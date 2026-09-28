import { invoke } from "@tauri-apps/api/core";
import { toasts } from "$lib/stores/toasts.svelte";
import { formatMb } from "./naming";
import type { EncodeJob } from "./types";

// ─── Types (miroir de services/disk_space.rs) ────────────────────────────────

export type DiskLevel = "ok" | "tight" | "insufficient" | "unknown";

export interface RatioEstimate {
  /** encodé / source, moyenne pondérée par le nombre de fichiers */
  expected:     number;
  /** scénario prudent (90ᵉ percentile pondéré, ≤ 1) */
  pessimistic:  number;
  sessions_used: number;
  files_used:   number;
  /** true = fichiers encodés avec le même CRF, preset et mode vidéo que le lot */
  exact_settings?: boolean;
}

export interface VolumeReport {
  volume:         string;
  dir:            string;
  free_bytes:     number | null;
  jobs:           number;
  source_bytes:   number;
  expected_bytes: number;
  worst_bytes:    number;
  level:          DiskLevel;
}

export interface DiskCheckReport {
  level:             DiskLevel;
  volumes:           VolumeReport[];
  ratio:             RatioEstimate | null;
  margin_bytes:      number;
  unreadable_inputs: number;
}

type LogLevel = "info" | "warn" | "error" | "success";
type LogFn    = (msg: string, level?: LogLevel) => void;
type AskFn    = (message: string, title: string) => Promise<boolean>;

// ─── Formatage ────────────────────────────────────────────────────────────────

const MB = 1_048_576;

export function formatBytes(bytes: number): string {
  return formatMb(bytes / MB);
}

const pct = (r: number) => `${Math.round(r * 100)} %`;

// ─── Résumé lisible ───────────────────────────────────────────────────────────

export interface DiskSummary {
  level:      DiskLevel;
  /** Une ligne par information (à logger telle quelle). */
  lines:      { text: string; level: LogLevel }[];
  /** Texte destiné à la boîte de dialogue / au toast. */
  headline:   string;
  details:    string[];
}

function volumeLine(v: VolumeReport, margin: number): string {
  const label = v.volume === "/" ? v.dir : `${v.volume} (${v.dir})`;
  if (v.free_bytes === null) {
    return `${label} : espace libre illisible — besoin estimé ≈ ${formatBytes(v.expected_bytes)}`;
  }
  const range =
    v.worst_bytes > v.expected_bytes
      ? ` (jusqu'à ${formatBytes(v.worst_bytes)})`
      : "";
  return (
    `${label} : ${formatBytes(v.free_bytes)} libres · ` +
    `besoin estimé ≈ ${formatBytes(v.expected_bytes)}${range} · ` +
    `marge ${formatBytes(margin)}`
  );
}

export function summarizeDiskReport(report: DiskCheckReport): DiskSummary {
  const lines: DiskSummary["lines"] = [];
  const details: string[] = [];

  const r = report.ratio;
  if (r) {
    const basis = r.exact_settings
      ? `Estimation d'après ${r.files_used} fichier${r.files_used > 1 ? "s" : ""} ` +
        `encodé${r.files_used > 1 ? "s" : ""} avec les mêmes réglages`
      : `Estimation d'après ${r.sessions_used} session${r.sessions_used > 1 ? "s" : ""} ` +
        `(${r.files_used} fichier${r.files_used > 1 ? "s" : ""}, réglages variés)`;
    lines.push({
      text:
        `${basis} : sortie ≈ ${pct(r.expected)} ` +
        `de la source, ${pct(r.pessimistic)} dans le pire des cas`,
      level: "info",
    });
  } else {
    lines.push({
      text: "Aucun historique d'encodage : estimation de taille impossible",
      level: "info",
    });
  }

  for (const v of report.volumes) {
    const text = volumeLine(v, report.margin_bytes);
    details.push(text);
    lines.push({
      text: `Espace disque — ${text}`,
      level: v.level === "insufficient" ? "error" : v.level === "tight" ? "warn" : "info",
    });
  }

  if (report.unreadable_inputs > 0) {
    const n = report.unreadable_inputs;
    lines.push({
      text: `${n} fichier${n > 1 ? "s" : ""} source illisible${n > 1 ? "s" : ""} ignoré${n > 1 ? "s" : ""} dans l'estimation`,
      level: "warn",
    });
  }

  let headline: string;
  switch (report.level) {
    case "insufficient":
      headline = "L'espace disque est probablement insuffisant pour ce lot.";
      break;
    case "tight":
      headline = "Espace disque juste : le lot passe en moyenne, mais pas dans le pire des cas.";
      break;
    case "unknown":
      headline = "Espace disque non vérifiable avec certitude.";
      break;
    default:
      headline = "Espace disque suffisant.";
  }

  return { level: report.level, lines, headline, details };
}

// ─── Confirmation ─────────────────────────────────────────────────────────────

async function defaultAsk(message: string, title: string): Promise<boolean> {
  const dialog = await import("@tauri-apps/plugin-dialog");
  return dialog.ask(message, {
    title,
    kind: "warning",
    okLabel: "Lancer quand même",
    cancelLabel: "Annuler",
  });
}

// ─── Pré-vérification ─────────────────────────────────────────────────────────

/**
 * Vérifie l'espace disque avant un lot.
 * Renvoie `true` si l'encodage peut démarrer, `false` si l'utilisateur a
 * renoncé après un avertissement « insuffisant ».
 *
 * Ne bloque jamais sur une erreur technique : si la vérification échoue, on
 * laisse l'encodage démarrer (comportement d'avant la fonctionnalité).
 */
export async function preflightDiskSpace(
  jobs: EncodeJob[],
  log: LogFn,
  ask: AskFn = defaultAsk,
): Promise<boolean> {
  let report: DiskCheckReport | null | undefined;
  try {
    report = await invoke<DiskCheckReport>("check_disk_space", {
      jobs: jobs.map((j) => ({
        input_path:  j.input_path,
        output_path: j.output_path,
        video_mode:  j.video_mode,
        crf:         j.crf,
        preset:      j.preset,
      })),
    });
  } catch (e) {
    log(`Vérification de l'espace disque impossible : ${e}`, "warn");
    return true;
  }
  if (!report || !Array.isArray(report.volumes)) return true;

  const summary = summarizeDiskReport(report);
  for (const l of summary.lines) log(l.text, l.level);

  if (summary.level === "tight") {
    toasts.warn(summary.details.join("\n"), { title: summary.headline, duration: 8000 });
    return true;
  }

  if (summary.level === "insufficient") {
    const message = `${summary.headline}\n\n${summary.details.join("\n")}\n\nLancer quand même ?`;
    let proceed = false;
    try {
      proceed = await ask(message, "Espace disque insuffisant");
    } catch (e) {
      // Dialogue indisponible : ne pas bloquer l'utilisateur, mais le dire
      // (typiquement : permission « dialog:allow-ask » absente des capabilities).
      log(`Confirmation impossible (${e}) — l'encodage démarre sans validation`, "warn");
      proceed = true;
    }
    if (!proceed) {
      log("── Encodage annulé : espace disque insuffisant ──", "warn");
    }
    return proceed;
  }

  return true;
}