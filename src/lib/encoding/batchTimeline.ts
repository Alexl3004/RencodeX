// batchTimeline.ts — frise horaire du lot en cours (affichage seul, rien n'est décidé ici).
//   · un bloc par fichier du lot, dans l'ordre de la file, LARGE EN PROPORTION DE SON TEMPS D'ENCODAGE : réel pour un
//     fichier terminé (`result.encode_secs`), écoulé + restant pour le fichier en cours, estimé pour les suivants ;
//   · estimation des suivants : le restant du lot (hors fichier en cours) réparti au prorata de leur durée ;
//   · axe horaire linéaire du démarrage à la fin prévue, graduations adaptées à la longueur, position de « maintenant ».
// Restant du lot inconnu (début d'encodage) : blocs au prorata de la durée des vidéos, sans heures ni graduations.

import type { AppFile } from "#lib/stores/types";

export type BlockState = "done" | "run" | "next" | "error" | "cancelled" | "skipped";

export type TimelineFile = Pick<AppFile, "path" | "status" | "duration_secs" | "output_name"> & {
  cleaned?: { season_episode?: string } | null;
  result?: { original_mb: number; encoded_mb: number; encode_secs: number } | null;
};

export interface TimelineInput {
  files: readonly TimelineFile[];
  currentPath: string | null;
  /** Avancement du fichier en cours (0–100). */
  percent: number;
  /** Secondes restantes du fichier en cours / du lot (0 = inconnu). */
  remainingFile: number;
  remainingTotal: number;
  nowMs: number;
}

export interface TimelineBlock {
  path: string;
  /** Étiquette courte : « E03 », sinon le début du nom. */
  label: string;
  name: string;
  state: BlockState;
  /** Largeur relative (somme = 1). */
  frac: number;
  /** Fichier en cours : avancement 0–1. */
  progress: number;
  /** Gain de taille d'un fichier terminé (« −12 % ») ; `null` sinon. */
  gain: string | null;
  /** Début / fin (horloge, ms) ; `null` quand l'heure n'est pas connue. */
  startMs: number | null;
  endMs: number | null;
}

export interface Timeline {
  blocks: TimelineBlock[];
  /** Heures connues (restant du lot connu) : axe, graduations et « maintenant » valides. */
  timed: boolean;
  startMs: number | null;
  endMs: number | null;
  /** Position de « maintenant » (0–1). */
  nowFrac: number;
  ticks: { frac: number; label: string }[];
}

const DONE = new Set(["done"]);

function stateOf(f: TimelineFile, currentPath: string | null): BlockState {
  if (f.path === currentPath) return "run";
  if (DONE.has(f.status)) return "done";
  if (f.status === "error" || f.status === "cancelled") return f.status;
  if (f.status === "skipped") return "skipped";
  return "next";
}

export function shortLabel(f: Pick<TimelineFile, "output_name" | "cleaned">): string {
  const m = /E(\d+)$/i.exec(f.cleaned?.season_episode?.trim() ?? "");
  if (m) return `E${m[1].padStart(2, "0")}`;
  return f.output_name.length > 14 ? `${f.output_name.slice(0, 13)}…` : f.output_name;
}

export function gainLabel(r: TimelineFile["result"]): string | null {
  if (!r || !(r.original_mb > 0) || !(r.encoded_mb > 0)) return null;
  const pct = Math.round((100 * (r.original_mb - r.encoded_mb)) / r.original_mb);
  return pct > 0 ? `−${pct} %` : pct < 0 ? `+${-pct} %` : "0 %";
}

export function clock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

const STEPS_MIN = [1, 2, 5, 10, 15, 30, 60, 120, 240];

/** Graduations horaires : pas le plus fin qui en donne 8 au plus, posées sur des multiples ronds de l'horloge. */
export function ticks(startMs: number, endMs: number, max = 8): { frac: number; label: string }[] {
  const span = endMs - startMs;
  if (!(span > 0)) return [];
  const step = (STEPS_MIN.find((m) => span / (m * 60_000) <= max) ?? 240) * 60_000;
  const tz = new Date(startMs).getTimezoneOffset() * 60_000;
  const first = Math.ceil((startMs - tz) / step) * step + tz;
  const out: { frac: number; label: string }[] = [];
  for (let t = first; t <= endMs; t += step) out.push({ frac: (t - startMs) / span, label: clock(t) });
  return out;
}

export function batchTimeline(i: TimelineInput): Timeline {
  const states = i.files.map((f) => stateOf(f, i.currentPath));
  const pct = Math.min(1, Math.max(0, i.percent / 100));
  const known = i.remainingTotal > 0 || (i.currentPath === null && states.every((s) => s !== "next"));

  // Temps (s) de chaque fichier sur la frise.
  const nextDur = i.files.reduce((s, f, k) => s + (states[k] === "next" ? Math.max(1, f.duration_secs) : 0), 0);
  const runFile = i.files.find((f) => f.path === i.currentPath);
  const runElapsed = runFile && i.remainingFile > 0 && pct > 0 ? (i.remainingFile * pct) / (1 - Math.min(pct, 0.999)) : 0;
  const nextBudget = Math.max(0, i.remainingTotal - i.remainingFile);
  const secs = i.files.map((f, k) => {
    const s = states[k];
    if (!known) return Math.max(1, f.duration_secs);
    if (s === "done" || s === "error" || s === "cancelled") return Math.max(0, f.result?.encode_secs ?? 0);
    if (s === "run") return runElapsed + Math.max(0, i.remainingFile);
    if (s === "next") return nextDur > 0 ? (nextBudget * Math.max(1, f.duration_secs)) / nextDur : 0;
    return 0;
  });
  // Un fichier ignoré ou sans durée garde une fine présence (repérable, cliquable).
  const total = secs.reduce((a, b) => a + b, 0) || 1;
  const minFrac = 0.004;
  const raw = secs.map((s) => Math.max(minFrac, s / total));
  const rawSum = raw.reduce((a, b) => a + b, 0);
  const fracs = raw.map((r) => r / rawSum);

  const endMs = known ? i.nowMs + Math.max(0, i.remainingTotal) * 1000 : null;
  // Début de l'axe = fin prévue − somme des temps : les blocs et « maintenant » tombent exactement sur l'horloge.
  const startMs = known && endMs !== null ? endMs - total * 1000 : null;
  const span = startMs !== null && endMs !== null ? endMs - startMs : 0;

  // Horloge de chaque bloc : posée bout à bout depuis le démarrage, mise à l'échelle de l'axe.
  let acc = 0;
  const blocks = i.files.map((f, k): TimelineBlock => {
    const a = acc;
    acc += fracs[k];
    return {
      path: f.path,
      label: shortLabel(f),
      name: `${f.output_name}`,
      state: states[k],
      frac: fracs[k],
      progress: states[k] === "run" ? pct : states[k] === "done" ? 1 : 0,
      gain: states[k] === "done" ? gainLabel(f.result) : null,
      startMs: startMs !== null ? startMs + a * span : null,
      endMs: startMs !== null ? startMs + acc * span : null,
    };
  });

  // « Maintenant » : fin des blocs terminés + avancement du fichier en cours.
  let nowFrac = 0;
  for (const b of blocks) {
    if (b.state === "run") { nowFrac += b.frac * b.progress; break; }
    if (b.state === "next") break;
    nowFrac += b.frac;
  }
  if (startMs !== null && endMs !== null && span > 0) nowFrac = Math.min(1, Math.max(0, (i.nowMs - startMs) / span));

  return { blocks, timed: known, startMs, endMs, nowFrac, ticks: startMs !== null && endMs !== null ? ticks(startMs, endMs) : [] };
}

/** Heure prévue de début de chaque fichier en attente (pour la file : « vers 23:15 »). */
export function etaByPath(t: Timeline): Map<string, number> {
  const out = new Map<string, number>();
  if (!t.timed) return out;
  for (const b of t.blocks) if (b.state === "next" && b.startMs !== null) out.set(b.path, b.startMs);
  return out;
}
