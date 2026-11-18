// chapterEditorModel.ts — logique pure de l'édition des chapitres « avec la vidéo » (Studio, onglet Chapitres : StudioChaptersView).
// Aucun accès Svelte / Tauri / DOM : positions, pas d'image, repères de la frise. Les écritures de chapitres
// restent celles de `chapterEdits.ts` (`addChapter`, `shiftChapterStart`…), aucune règle métier n'est dupliquée ici.
//
// Les positions du lecteur sont en MILLISECONDES (réelles, comme `videoStore.currentTimeMs`) ; les chapitres sont en
// SECONDES (`ChapterInfo.start_secs`).

import type { ChapterInfo } from "../stores/types";

/** Cadence de repli quand la sonde n'en donne pas (ou une valeur absurde). */
export const DEFAULT_FPS = 24;
/** Pas « grand saut » des raccourcis (Maj + flèches) et des boutons ±5 s. */
export const BIG_STEP_MS = 5000;

const MIN_FPS = 1;
const MAX_FPS = 240;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** Cadence utilisable (finie, entre 1 et 240 i/s) ou la valeur par défaut. */
export function effectiveFps(fps: number | null | undefined): number {
  return typeof fps === "number" && Number.isFinite(fps) && fps >= MIN_FPS && fps <= MAX_FPS ? fps : DEFAULT_FPS;
}

/** Durée d'une image en ms (ex. 23,976 i/s → 41,708 ms). */
export const frameDurationMs = (fps: number | null | undefined): number => 1000 / effectiveFps(fps);

/** Ramène une position sur la grille d'images la plus proche (0 pour une valeur illisible). */
export function snapToFrame(ms: number, fps: number | null | undefined): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  const f = frameDurationMs(fps);
  return Math.round(ms / f) * f;
}

/** Position après `frames` images (négatif = en arrière), bornée à [0, dernière image]. */
export function stepFrames(ms: number, frames: number, fps: number | null | undefined, durationMs: number): number {
  const f = frameDurationMs(fps);
  const last = durationMs > f ? durationMs - f : 0;
  return clamp(snapToFrame(ms, fps) + frames * f, 0, last);
}

/** Position après un saut de `deltaMs`, bornée à [0, durée] (durée inconnue : seulement ≥ 0). */
export function jumpBy(ms: number, deltaMs: number, durationMs: number): number {
  const next = Math.max(0, (Number.isFinite(ms) ? ms : 0) + deltaMs);
  return durationMs > 0 ? Math.min(next, durationMs) : next;
}

/**
 * Position à demander à ffmpeg pour AFFICHER l'image `ms` : `-ss` renvoie la première image dont l'horodatage est
 * ≥ à la valeur, une demi-marge en dessous évite de tomber sur l'image suivante (arrondis de la milliseconde).
 */
export function frameRequestMs(ms: number, fps: number | null | undefined): number {
  return Math.max(0, snapToFrame(ms, fps) - frameDurationMs(fps) / 4);
}

/** Argument `-ss` à la milliseconde : « HH:MM:SS.mmm ». */
export function thumbTimestampMs(ms: number): string {
  const total = Math.max(0, Math.round(Number.isFinite(ms) ? ms : 0));
  const h = Math.floor(total / 3_600_000);
  const m = Math.floor((total % 3_600_000) / 60_000);
  const s = Math.floor((total % 60_000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(total % 1000, 3)}`;
}

/** Index du chapitre en cours à `secs` (le dernier dont le début est atteint), ou -1 avant le premier. */
export function chapterIndexAt(list: readonly ChapterInfo[], secs: number): number {
  let found = -1;
  for (let i = 0; i < list.length; i++) {
    if (list[i].start_secs <= secs + 0.0005 && (found === -1 || list[i].start_secs >= list[found].start_secs)) found = i;
  }
  return found;
}

/**
 * Index du chapitre dont le début précède strictement `secs` (de plus d'`tolSecs`), ou -1 s'il n'y en a pas.
 * La tolérance (une image) évite de « rester » sur le chapitre qu'on vient de rejoindre quand l'image affichée
 * tombe un peu après son début.
 */
export function previousChapterIndex(list: readonly ChapterInfo[], secs: number, tolSecs = 0.0005): number {
  let found = -1;
  for (let i = 0; i < list.length; i++) {
    if (list[i].start_secs < secs - tolSecs && (found === -1 || list[i].start_secs > list[found].start_secs)) found = i;
  }
  return found;
}

/** Index du chapitre dont le début suit strictement `secs` (de plus d'`tolSecs`), ou -1 s'il n'y en a pas. */
export function nextChapterIndex(list: readonly ChapterInfo[], secs: number, tolSecs = 0.0005): number {
  let found = -1;
  for (let i = 0; i < list.length; i++) {
    if (list[i].start_secs > secs + tolSecs && (found === -1 || list[i].start_secs < list[found].start_secs)) found = i;
  }
  return found;
}

/** Abscisse (0 à 100 %) d'un instant sur la frise ; 0 si la durée est inconnue. */
export function markerPercent(secs: number, durationSecs: number): number {
  if (!(durationSecs > 0) || !Number.isFinite(secs)) return 0;
  return clamp((secs / durationSecs) * 100, 0, 100);
}

/** Instant (ms) correspondant à un point de la frise (`ratio` 0 à 1). */
export function msFromRatio(ratio: number, durationMs: number): number {
  if (!(durationMs > 0) || !Number.isFinite(ratio)) return 0;
  return clamp(ratio, 0, 1) * durationMs;
}

/** Durée utilisable : celle du fichier, sinon celle de la sonde (secondes → ms), sinon 0. */
export function editorDurationMs(fileDurationSecs: number, probeDurationSecs: number | null | undefined): number {
  const secs = fileDurationSecs > 0 ? fileDurationSecs : (probeDurationSecs ?? 0);
  return secs > 0 && Number.isFinite(secs) ? Math.round(secs * 1000) : 0;
}
