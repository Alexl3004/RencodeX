// previewModel.ts — aperçu image de l'inspecteur (direction Studio), logique pure.
// Les images viennent de la commande existante `generate_thumbnail` (480 px, position à la seconde) : on raisonne donc
// en SECONDES entières. Avant / après seulement quand la sortie d'un fichier terminé est connue.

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
