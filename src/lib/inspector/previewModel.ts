// previewModel.ts — aperçu image de l'inspecteur (direction Studio), logique pure.
// Les images viennent de la commande existante `generate_thumbnail` (480 px, position à la seconde) : on raisonne donc
// en SECONDES entières. Avant / après seulement quand la sortie d'un fichier terminé est connue.
// Comparaison source / sortie : images pleine définition (`full`), à la milliseconde (`toPreciseTimestamp`).

import type { AppFile } from "#lib/stores/types";

export type PreviewMode = "none" | "source" | "compare";

/** Ce que l'aperçu peut montrer pour ce fichier. */
export function previewMode(file: Pick<AppFile, "status" | "duration_secs" | "result"> | null): PreviewMode {
  if (!file || file.status === "pending" || file.status === "analysing" || file.status === "error") return "none";
  if (file.status === "done" && file.result?.output_path) return "compare";
  return "source";
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Secondes → « HH:MM:SS » (format attendu par `generate_thumbnail`). */
export function toTimestamp(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/** Timecode affiché : « 17:42 », ou « 1:05:09 » au-delà d'une heure. */
export function shortTimecode(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/** Position de départ : vers 10 % de la durée (au moins 1 s, au plus durée − 1 s) ; 5 s si la durée est inconnue. */
export function startSecond(duration: number): number {
  if (!(duration > 0)) return 5;
  return Math.max(1, Math.min(Math.floor(duration * 0.1), Math.floor(duration) - 1));
}

/** Borne une position au fichier (0 → durée − 1 s ; la dernière seconde n'a souvent pas d'image). */
export function clampSecond(sec: number, duration: number): number {
  const max = duration > 1 ? Math.floor(duration) - 1 : 0;
  return Math.max(0, Math.min(max, Math.round(sec)));
}

// ── Loupe (lecteur, comparaison source / sortie) ─────────────────────────────

export interface Size2 { w: number; h: number }
export interface LensRect { sx: number; sy: number; sw: number; sh: number }

/**
 * Zone de l'image (en pixels de l'image d'origine) à dessiner dans la loupe, centrée sous le pointeur.
 * L'image est affichée en `object-fit: contain` dans le cadre ; `zoom` est relatif à la taille AFFICHÉE (×3 = trois fois
 * plus grand qu'à l'écran). `null` si le pointeur est hors de l'image (bandes noires) ou si une taille est inconnue.
 */
export function lensSource(frame: Size2, media: Size2, point: { x: number; y: number }, lensPx: number, zoom: number): LensRect | null {
  if (!(frame.w > 0 && frame.h > 0 && media.w > 0 && media.h > 0 && lensPx > 0 && zoom > 0)) return null;
  const scale = Math.min(frame.w / media.w, frame.h / media.h);
  const ox = (frame.w - media.w * scale) / 2;
  const oy = (frame.h - media.h * scale) / 2;
  const ix = (point.x - ox) / scale;
  const iy = (point.y - oy) / scale;
  if (ix < 0 || iy < 0 || ix > media.w || iy > media.h) return null;
  const side = lensPx / (scale * zoom);
  return { sx: ix - side / 2, sy: iy - side / 2, sw: side, sh: side };
}

/** Millisecondes → « HH:MM:SS.mmm » : position exacte d'une image pleine définition (`generate_thumbnail`, `full`). */
export function toPreciseTimestamp(ms: number): string {
  const t = Math.max(0, Math.round(ms));
  return `${toTimestamp(t / 1000)}.${String(t % 1000).padStart(3, "0")}`;
}

/** Réglages de la loupe enregistrés (index de zoom et de taille) ; défaut si absent, illisible ou hors bornes. */
export function parseLensPrefs(raw: string | null, zoomCount: number, sizeCount: number): { zoom: number; size: number } {
  const def = { zoom: 1, size: 1 };
  if (!raw) return def;
  try {
    const v = JSON.parse(raw) as { zoom?: unknown; size?: unknown };
    const ok = (n: unknown, max: number): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < max;
    return { zoom: ok(v.zoom, zoomCount) ? v.zoom : def.zoom, size: ok(v.size, sizeCount) ? v.size : def.size };
  } catch {
    return def;
  }
}
