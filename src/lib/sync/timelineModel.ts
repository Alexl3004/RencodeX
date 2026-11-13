// timelineModel.ts — frise temporelle du calage (logique pure, testée).
//
// Une fenêtre de temps centrée sur la tête de lecture (zoom 10 s, 30 s, 2 min ou tout le fichier), les graduations,
// les blocs de répliques visibles (en % de la fenêtre) et la conversion position du pointeur → instant.

export const ZOOMS = [
  { id: "10", label: "10 s", spanMs: 10_000 },
  { id: "30", label: "30 s", spanMs: 30_000 },
  { id: "120", label: "2 min", spanMs: 120_000 },
  { id: "all", label: "Tout", spanMs: 0 },
] as const;
export type ZoomId = (typeof ZOOMS)[number]["id"];

export interface TimeWindow {
  startMs: number;
  endMs: number;
}

/** Fenêtre visible : centrée sur `posMs`, bornée au fichier ; `spanMs` 0 (ou ≥ durée) = tout le fichier. */
export function windowFor(posMs: number, spanMs: number, durationMs: number): TimeWindow {
  const dur = Math.max(1, durationMs);
  if (spanMs <= 0 || spanMs >= dur) return { startMs: 0, endMs: dur };
  let start = posMs - spanMs / 2;
  start = Math.min(Math.max(0, start), dur - spanMs);
  return { startMs: Math.round(start), endMs: Math.round(start + spanMs) };
}

/** Position (0–100 %) d'un instant dans la fenêtre, bornée. */
export function pctOf(ms: number, w: TimeWindow): number {
  const span = w.endMs - w.startMs;
  if (span <= 0) return 0;
  return Math.min(100, Math.max(0, ((ms - w.startMs) / span) * 100));
}

/** Instant pointé : `x` dans une largeur `width` (px) de la fenêtre. */
export function msAt(x: number, width: number, w: TimeWindow): number {
  if (width <= 0) return w.startMs;
  const r = Math.min(1, Math.max(0, x / width));
  return Math.round(w.startMs + r * (w.endMs - w.startMs));
}

const STEPS_MS = [1_000, 2_000, 5_000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000, 900_000, 1_800_000];

/** Étiquette compacte d'une graduation : « 1:05 », « 1:02:30 ». */
export function tickLabel(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** Graduations : un pas « rond » donnant au plus ~`maxTicks` repères dans la fenêtre. */
export function ticksFor(w: TimeWindow, maxTicks = 8): { ms: number; pct: number; label: string }[] {
  const span = w.endMs - w.startMs;
  if (span <= 0) return [];
  const step = STEPS_MS.find((s) => span / s <= maxTicks) ?? STEPS_MS[STEPS_MS.length - 1];
  const out: { ms: number; pct: number; label: string }[] = [];
  for (let t = Math.ceil(w.startMs / step) * step; t <= w.endMs; t += step) {
    out.push({ ms: t, pct: pctOf(t, w), label: tickLabel(t) });
  }
  return out;
}

export interface CueBlock {
  /** Index de la réplique dans la piste. */
  index: number;
  left: number;
  width: number;
}

/** Blocs des répliques qui recoupent la fenêtre (largeur minimale visible de 0,4 %). */
export function blocksIn(cues: readonly { startMs: number; endMs: number }[], w: TimeWindow): CueBlock[] {
  const out: CueBlock[] = [];
  cues.forEach((c, index) => {
    if (c.endMs < w.startMs || c.startMs > w.endMs) return;
    const left = pctOf(c.startMs, w);
    const right = pctOf(c.endMs, w);
    out.push({ index, left, width: Math.max(0.4, right - left) });
  });
  return out;
}
