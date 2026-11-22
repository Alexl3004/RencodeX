// sampleEncode.ts — « Tester 30 s » : forme du résultat renvoyé par Rust (`sample_encode`) et textes de la carte de
// l'inspecteur. Fonctions pures (testées) ; l'état et les appels sont dans sampleEncode.svelte.ts.

import { formatSize, frNum } from "#lib/utils";

/** Résultat de la commande Rust `sample_encode` (octets, secondes, millisecondes). */
export interface SampleEncodeResult {
  path: string;
  startSecs: number;
  clipSecs: number;
  /** Passages encodés (un seul par défaut), dans l'ordre de l'extrait. */
  passes: { startSecs: number; clipSecs: number }[];
  sampleBytes: number;
  sourceClipBytes: number;
  sourceBytes: number;
  estimatedBytes: number;
  encodeMs: number;
  speed: number;
}

const MB = 1_048_576;
const mb = (bytes: number) => bytes / MB;

/** « 1:23:45 » ou « 23:45 » : position de l'extrait dans le fichier. */
export function clock(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Gain en % (négatif = plus petit) ; `null` si la source est inconnue. */
export function gainPercent(before: number, after: number): number | null {
  if (!(before > 0)) return null;
  return Math.round(((after - before) / before) * 100);
}

/** « −77 % » / « +12 % » (signe moins typographique). */
export function gainLabel(pct: number | null): string {
  if (pct === null) return "";
  if (pct === 0) return "0 %";
  return `${pct < 0 ? "−" : "+"}${Math.abs(pct)} %`;
}

export interface SampleSummary {
  /** « Extrait de 0:44:12 à 0:44:42 ». */
  window: string;
  /** « 44:12 – 44:42 » : version courte, à côté du titre de la section. */
  range: string;
  /** Ligne de l'inspecteur : « Extrait 44:12 – 44:42 » ou « 3 passages : 5:55 · 11:51 · 17:46 ». */
  where: string;
  /** « 412 Mo → 96 Mo » (les mêmes secondes dans la source, puis l'extrait). */
  clip: string;
  /** « ≈ 1,9 Go » : fichier complet estimé. */
  full: string;
  /** Gain estimé sur le fichier complet (« −77 % »), vide si inconnu. */
  gain: string;
  /** Le fichier encodé serait plus gros que la source. */
  bigger: boolean;
  /** « ×4,2 temps réel · 7 s ». */
  speed: string;
  /** « ×4,2 » : version courte, dans la ligne de résultat. */
  speedShort: string;
}

export function sampleSummary(r: SampleEncodeResult): SampleSummary {
  const pct = gainPercent(r.sourceBytes, r.estimatedBytes);
  const secs = Math.max(1, Math.round(r.encodeMs / 1000));
  const passes = r.passes?.length ? r.passes : [{ startSecs: r.startSecs, clipSecs: r.clipSecs }];
  const multi = passes.length > 1;
  const starts = passes.map((p) => clock(p.startSecs));
  return {
    window: multi
      ? `${passes.length} passages de ${frNum(passes[0].clipSecs, 0)} s : ${starts.slice(0, -1).join(", ")} et ${starts[starts.length - 1]}`
      : `Extrait de ${clock(r.startSecs)} à ${clock(r.startSecs + r.clipSecs)}`,
    range: `${clock(r.startSecs)} – ${clock(r.startSecs + r.clipSecs)}`,
    where: multi ? `${passes.length} passages : ${starts.join(" · ")}` : `Extrait ${clock(r.startSecs)} – ${clock(r.startSecs + r.clipSecs)}`,
    clip: `${formatSize(mb(r.sourceClipBytes))} → ${formatSize(mb(r.sampleBytes))}`,
    full: `≈ ${formatSize(mb(r.estimatedBytes))}`,
    gain: gainLabel(pct),
    bigger: pct !== null && pct >= 0,
    speed: `×${frNum(r.speed, 1)} temps réel · ${secs} s`,
    speedShort: `×${frNum(r.speed, 1)}`,
  };
}

// ── Choix des passages ────────────────────────────────────────────────────────

/** Passages de l'essai : milieu (défaut, 30 s), 3 répartis (3 × 10 s) ou choisis (1 à 3 positions, en s). */
export type SampleMode = { kind: "middle" } | { kind: "spread" } | { kind: "custom"; starts: number[] };

export const MAX_SAMPLE_PASSES = 3;
/** Durée d'un passage quand il y en a plusieurs (même valeur que `MULTI_PASS_SECS` côté Rust). */
const PASS_SECS = 10;

/** Débuts à envoyer à Rust (`sample_encode`) ; `null` = défaut (30 s au milieu, décidé par Rust). */
export function modeStarts(mode: SampleMode, durationSecs: number): number[] | null {
  switch (mode.kind) {
    case "middle":
      return null;
    case "spread":
      return [0.25, 0.5, 0.75].map((f) => Math.max(0, f * durationSecs - PASS_SECS / 2));
    case "custom":
      return mode.starts.length ? mode.starts.slice(0, MAX_SAMPLE_PASSES) : null;
  }
}

/** Libellé court (à côté du titre de la section) : « 30 s », « 3 × 10 s », « 30 s à 5:00 ». */
export function modeLabel(mode: SampleMode): string {
  if (mode.kind === "spread") return `3 × ${PASS_SECS} s`;
  if (mode.kind === "custom" && mode.starts.length > 1) return `${Math.min(mode.starts.length, MAX_SAMPLE_PASSES)} × ${PASS_SECS} s`;
  if (mode.kind === "custom" && mode.starts.length === 1) return `30 s à ${clock(mode.starts[0])}`;
  return "30 s";
}

/** Saisie d'une position : « 5:00 », « 1:02:03 » ou des secondes (« 300 »). `null` si illisible. */
export function parseClock(text: string): number | null {
  const t = text.trim();
  if (!/^\d+(:\d{1,2}){0,2}$/.test(t)) return null;
  const parts = t.split(":").map(Number);
  if (parts.slice(1).some((n) => n >= 60)) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}
