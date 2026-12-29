// playerScrub.ts — barre de lecture du lecteur agrandi : chapitres en segments, position sous le pointeur, instant de la
// vignette de survol. Pur (aucun store) → testable seul.

import type { ChapterInfo } from "#lib/stores/types";

export interface ScrubSegment {
  /** Titre du chapitre ; vide quand le fichier n'en a pas (un seul segment). */
  title: string;
  startMs: number;
  endMs: number;
}

/**
 * Segments couvrant toute la durée. Chapitres triés, hors durée ignorés ; sans titre : « Chapitre n ». Début non couvert :
 * segment sans titre. Moins de deux débuts utiles : une barre d'un seul tenant (le titre unique est gardé).
 */
export function scrubSegments(chapters: readonly ChapterInfo[], totalMs: number): ScrubSegment[] {
  if (!(totalMs > 0)) return [{ title: "", startMs: 0, endMs: 0 }];
  const starts = chapters
    .map((c, i) => ({ title: c.title?.trim() || `Chapitre ${i + 1}`, startMs: Math.max(0, Math.round(c.start_secs * 1000)) }))
    .filter((c) => c.startMs < totalMs)
    .sort((a, b) => a.startMs - b.startMs)
    .filter((c, i, all) => i === all.length - 1 || all[i + 1].startMs > c.startMs);
  if (starts.length === 0) return [{ title: "", startMs: 0, endMs: totalMs }];
  if (starts[0].startMs > 0) starts.unshift({ title: "", startMs: 0 });
  return starts.map((c, i) => ({ ...c, endMs: starts[i + 1]?.startMs ?? totalMs }));
}

/** Segment lu à cette position (le premier avant le début, le dernier à la fin). */
export function segmentAt(segments: readonly ScrubSegment[], ms: number): ScrubSegment {
  return segments.findLast((s) => ms >= s.startMs) ?? segments[0];
}

/** Part lue d'un segment, de 0 à 100. */
export function segmentFill(s: ScrubSegment, ms: number): number {
  const len = s.endMs - s.startMs;
  return len > 0 ? Math.max(0, Math.min(100, ((ms - s.startMs) / len) * 100)) : 0;
}

/** Position (ms) sous le pointeur, bornée à la barre. */
export function timeAtPointer(x: number, left: number, width: number, totalMs: number): number {
  return width > 0 ? Math.max(0, Math.min(1, (x - left) / width)) * totalMs : 0;
}

/** Centre de la vignette de survol (px depuis la gauche de la barre), sans dépasser aux extrémités. */
export function previewCenter(ms: number, totalMs: number, width: number, cardWidth: number): number {
  const half = Math.min(cardWidth, width) / 2;
  return Math.max(half, Math.min(width - half, totalMs > 0 ? (ms / totalMs) * width : 0));
}

/** Instant de la vignette : arrondi à 5 s (10 s au-delà d'une heure), pour resservir les images déjà extraites. */
export function previewMs(ms: number, totalMs: number): number {
  const step = totalMs > 3_600_000 ? 10_000 : 5_000;
  return Math.max(0, Math.min(Math.floor(ms / step) * step, Math.max(0, totalMs - 1000)));
}
