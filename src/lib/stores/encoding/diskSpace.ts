import { invoke } from "@tauri-apps/api/core";
import { formatMb } from "../naming";
import type { EncodeJob, VideoCodec } from "../types";

// ─── Types (miroir de services/disk_space.rs) ────────────────────────────────

export type DiskLevel = "ok" | "tight" | "insufficient" | "unknown";

export interface RatioEstimate {
  /** encodé / source, moyenne pondérée par le nombre de fichiers */
  expected:     number;
  /** scénario prudent (90ᵉ percentile pondéré, ≤ 1) */
  pessimistic:  number;
  sessions_used: number;
  files_used:   number;
  /** true = fichiers encodés avec le même CQ, preset et mode vidéo que le lot */
  exact_settings?: boolean;
  /** true = aucune mesure : valeur indicative tirée du codec et du CQ (absent avec un ancien backend) */
  from_defaults?: boolean;
  /** true = source déjà compacte, sans mesure comparable : aucun gain annoncé */
  low_gain?: boolean;
}

/** Libellé court d'une estimation sans historique (infobulles, journal). */
export const DEFAULT_ESTIMATE_BASIS = "estimation indicative d'après le codec et le CQ (aucun historique d'encodage)";

export interface TimeEstimate {
  /** durée attendue du lot (secondes d'horloge) */
  expected_secs:    number;
  /** scénario prudent (90ᵉ percentile pondéré, ≥ +15 %) */
  pessimistic_secs: number;
  files_used:       number;
  /** true = fichiers encodés avec le même CQ, preset et mode vidéo que le lot */
  exact_settings:   boolean;
  jobs_counted:     number;
  /** jobs exclus : mode copie ou durée inconnue */
  jobs_skipped:     number;
}

/** Aperçu du lot avant lancement (miroir de `BatchEstimate` côté Rust). */
export interface BatchEstimate {
  source_bytes:   number;
  /** null = pas d'historique pour estimer la taille */
  expected_bytes: number | null;
  worst_bytes:    number | null;
  ratio:          RatioEstimate | null;
  time:           TimeEstimate | null;
  /** Fichiers déjà compacts comptés sans aucun gain (absent avec un ancien backend). */
  low_gain_jobs?: number;
}

/** Ce que l'interface envoie pour l'aperçu : tailles et durées déjà connues. */
export interface EstimateJobInput {
  size_mb:       number;
  video_mode:    string;
  crf:           number;
  preset:        string;
  /** Codec cible : l'historique d'estimation est filtré par codec (H.264 ≫ HEVC en taille). */
  video_codec:   VideoCodec;
  duration_secs: number;
  /** HEVC / AV1 à faible débit (`isCompactSource`) : estimé à part. */
  source_compact: boolean;
  /** Taille mesurée sur ce fichier avec ces réglages (essai ou encodage déjà fait) : remplace la moyenne. */
  measured_mb?: number | null;
}

export interface VolumeReport {
  volume:         string;
  dir:            string;
  free_bytes:     number | null;
  /** Capacité du volume (absent / null = illisible). */
  total_bytes?:   number | null;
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
  /** Noms des fichiers source illisibles (absent avec un ancien backend). */
  unreadable_names?: string[];
  /** absent / null = pas assez d'historique pour estimer la durée */
  time?:             TimeEstimate | null;
}

type LogLevel = "info" | "warn" | "error" | "success";
export type LogFn = (msg: string, level?: LogLevel) => void;
export type AskFn = (message: string, title: string) => Promise<boolean>;

// ─── Formatage ────────────────────────────────────────────────────────────────

const MB = 1_048_576;

export function formatBytes(bytes: number): string {
  return formatMb(bytes / MB);
}

const pct = (r: number) => `${Math.round(r * 100)} %`;

/**
 * Durée approximative lisible : « environ 3 h 20 », « environ 45 min »,
 * « moins d'une minute ». Arrondie à 5 min au-delà d'une heure, à la minute
 * en dessous : une fausse précision à la seconde n'aurait aucun sens.
 */
export function formatApproxDuration(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return "";
  if (secs < 60) return "moins d'une minute";
  const totalMin = Math.round(secs / 60);
  if (totalMin < 60) return `${totalMin} min`;
  const rounded = Math.round(totalMin / 5) * 5;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, "0")}`;
}

// ─── Aperçu du lot (avant lancement) ──────────────────────────────────────────

export interface BatchEstimateView {
  /** « ≈ 3 h 20 » ou null si la durée n'est pas estimable */
  timeLabel: string | null;
  /** Durée attendue en secondes (heure de fin de la revue) ; null si elle n'est pas estimable. */
  timeSecs: number | null;
  timeTitle: string;
  /** « ≈ 12.40 GB » ou null si la taille n'est pas estimable */
  sizeLabel: string | null;
  sizeTitle: string;
  /** true si tous les fichiers à réencoder sont déjà compacts : « gain faible probable », sans chiffre. */
  lowGain: boolean;
  /** true si la taille estimée est (à 2 % près) celle de la source : copie / remux. L'interface le dit au lieu d'afficher une flèche vers le même nombre. */
  sizeUnchanged: boolean;
}

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

/** Textes affichés dans le panneau « Prêt » : libellés courts + infobulles détaillées. */
export function describeBatchEstimate(b: BatchEstimate): BatchEstimateView {
  let timeLabel: string | null = null;
  let timeTitle = "Durée non estimée : il faut au moins 3 fichiers déjà encodés pour la calculer";
  const t = b.time;
  if (t) {
    timeLabel = `≈ ${formatApproxDuration(t.expected_secs)}`;
    const basis = t.exact_settings
      ? `d'après ${t.files_used} ${plural(t.files_used, "fichier", "fichiers")} aux mêmes réglages`
      : `d'après ${t.files_used} ${plural(t.files_used, "fichier", "fichiers")}, réglages variés`;
    const parts = [`Jusqu'à ${formatApproxDuration(t.pessimistic_secs)} dans le pire des cas`, basis];
    if (t.jobs_skipped > 0) {
      parts.push(
        `${t.jobs_skipped} ${plural(t.jobs_skipped, "fichier non compté", "fichiers non comptés")} (copie ou durée inconnue)`,
      );
    }
    timeTitle = parts.join(" · ");
  }

  let sizeLabel: string | null = null;
  let sizeTitle = "Taille non estimée : aucun historique d'encodage";
  if (b.expected_bytes !== null) {
    sizeLabel = `≈ ${formatBytes(b.expected_bytes)}`;
    const parts: string[] = [];
    if (b.worst_bytes !== null && b.worst_bytes > b.expected_bytes) {
      parts.push(`Jusqu'à ${formatBytes(b.worst_bytes)} dans le pire des cas`);
    }
    const r = b.ratio;
    if (r?.low_gain) {
      parts.push("vidéos déjà compactes : les réencoder ne fera presque rien gagner");
    } else if (r?.from_defaults) {
      parts.push(DEFAULT_ESTIMATE_BASIS);
    } else if (r) {
      parts.push(
        r.exact_settings
          ? `d'après ${r.files_used} ${plural(r.files_used, "fichier", "fichiers")} aux mêmes réglages`
          : `d'après ${r.sessions_used} ${plural(r.sessions_used, "session", "sessions")}, réglages variés`,
      );
    }
    const low = b.low_gain_jobs ?? 0;
    if (low > 0 && !r?.low_gain) parts.push(`${low} ${plural(low, "fichier déjà compact compté", "fichiers déjà compacts comptés")} sans gain`);
    sizeTitle = parts.join(" · ") || "Estimation de la taille de sortie";
  }

  const lowGain = b.ratio?.low_gain === true && (b.low_gain_jobs ?? 0) > 0;
  const sizeUnchanged =
    !lowGain && b.expected_bytes !== null && b.source_bytes > 0 && Math.abs(b.expected_bytes / b.source_bytes - 1) < 0.02;

  return { timeLabel, timeSecs: t?.expected_secs ?? null, timeTitle, sizeLabel, sizeTitle, lowGain, sizeUnchanged };
}

/**
 * Demande l'aperçu du lot au backend. Renvoie `null` en cas d'erreur : c'est
 * un simple confort d'affichage, il ne doit jamais gêner l'utilisateur.
 */
export async function estimateBatch(jobs: EstimateJobInput[]): Promise<BatchEstimate | null> {
  if (jobs.length === 0) return null;
  try {
    const r = await invoke<BatchEstimate>("estimate_batch", { jobs });
    return r && typeof r.source_bytes === "number" ? r : null;
  } catch (e) {
    console.warn("[estimate_batch]", e);
    return null;
  }
}

// ─── Résumé lisible ───────────────────────────────────────────────────────────

export interface DiskSummary {
  level:      DiskLevel;
  /** Une ligne par information (à logger telle quelle). */
  lines:      { text: string; level: LogLevel }[];
  /** Texte destiné à la boîte de dialogue. */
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
  if (r?.low_gain) {
    lines.push({ text: "Vidéos déjà compactes : gain faible probable, sortie comptée à la taille de la source", level: "info" });
  } else if (r?.from_defaults) {
    lines.push({
      text:
        `${DEFAULT_ESTIMATE_BASIS[0].toUpperCase()}${DEFAULT_ESTIMATE_BASIS.slice(1)} : sortie ≈ ${pct(r.expected)} ` +
        `de la source, ${pct(r.pessimistic)} dans le pire des cas`,
      level: "info",
    });
  } else if (r) {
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

  const t = report.time;
  if (t) {
    const basis = t.exact_settings
      ? `d'après ${t.files_used} fichier${t.files_used > 1 ? "s" : ""} aux mêmes réglages`
      : `d'après ${t.files_used} fichier${t.files_used > 1 ? "s" : ""}, réglages variés`;
    const skipped = t.jobs_skipped > 0
      ? ` · ${t.jobs_skipped} fichier${t.jobs_skipped > 1 ? "s" : ""} non compté${t.jobs_skipped > 1 ? "s" : ""} (copie ou durée inconnue)`
      : "";
    lines.push({
      text:
        `Durée estimée : environ ${formatApproxDuration(t.expected_secs)} ` +
        `(jusqu'à ${formatApproxDuration(t.pessimistic_secs)}) ${basis}${skipped}`,
      level: "info",
    });
  } else {
    lines.push({
      text: "Durée estimée : pas assez d'historique (3 fichiers encodés minimum)",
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
    const names = report.unreadable_names ?? [];
    const MAX_NAMES = 3;
    const shown = names.slice(0, MAX_NAMES).join(", ");
    // Les noms peuvent être moins nombreux que `n` : on complète par « +N autre(s) ».
    const more = n - Math.min(names.length, MAX_NAMES);
    const who = shown
      ? ` : ${shown}${more > 0 ? ` (+${more} autre${more > 1 ? "s" : ""})` : ""}`
      : "";
    lines.push({
      text: `${n} fichier${n > 1 ? "s" : ""} source illisible${n > 1 ? "s" : ""} ignoré${n > 1 ? "s" : ""} dans l'estimation${who}`,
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

/** Dialogue « Lancer quand même / Annuler » (aussi utilisé par le test NVENC avant un lot). */
export async function defaultAsk(message: string, title: string): Promise<boolean> {
  const dialog = await import("@tauri-apps/plugin-dialog");
  return dialog.ask(message, {
    title,
    kind: "warning",
    okLabel: "Lancer quand même",
    cancelLabel: "Annuler",
  });
}

/** Ce que `check_disk_space` attend pour chaque job. */
export function diskJobsPayload(jobs: EncodeJob[], written?: ReadonlyMap<string, number>) {
  return jobs.map((j) => ({
    input_path:  j.input_path,
    output_path: j.output_path,
    video_mode:  j.video_mode,
    crf:         j.crf,
    preset:      j.preset,
    video_codec: j.video_codec,
    duration_secs: j.duration_secs,
    source_compact: j.source_compact === true,
    // Rangement prévu : l'encodage écrit directement dans la bibliothèque, c'est ce volume que Rust contrôle.
    library_sort: j.library_sort,
    // Part déjà écrite (0 à 1), pendant le lot seulement : Rust ne compte que le reste sur le disque d'écriture.
    written_fraction: written?.get(j.input_path) ?? 0,
  }));
}

/** Rapport d'espace disque sans interaction (aperçu « contrôles », espace libre en direct). `null` si la vérification échoue. */
export async function fetchDiskReport(jobs: EncodeJob[], written?: ReadonlyMap<string, number>): Promise<DiskCheckReport | null> {
  if (jobs.length === 0) return null;
  try {
    const r = await invoke<DiskCheckReport>("check_disk_space", { jobs: diskJobsPayload(jobs, written) });
    return r && Array.isArray(r.volumes) ? r : null;
  } catch (e) {
    console.warn("[check_disk_space]", e);
    return null;
  }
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
    report = await invoke<DiskCheckReport>("check_disk_space", { jobs: diskJobsPayload(jobs) });
  } catch (e) {
    log(`Vérification de l'espace disque impossible : ${e}`, "warn");
    return true;
  }
  if (!report || !Array.isArray(report.volumes)) return true;

  const summary = summarizeDiskReport(report);
  for (const l of summary.lines) log(l.text, l.level);

  // « Juste » : avertissement seul (lignes ci-dessus + contrôles avant encodage), le lot démarre.
  if (summary.level === "tight") return true;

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