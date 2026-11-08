// techLine.ts — ligne technique du fichier focalisé, pour la barre d'état (« MKV · H.264 720p · 23m 45s »).
//
// Pure : lit seulement ce que l'analyse a déjà fourni (conteneur, première piste vidéo, durée). Un champ inconnu
// est omis (jamais de « ? » ni de « 0 »). Même formateur de durée que l'en-tête de l'inspecteur et la liste.

import { formatDuration } from "#lib/stores/naming";
import type { AppFile } from "#lib/stores/types";

/** Noms de conteneur ffprobe (`format_name`, liste séparée par des virgules) → libellé court. */
function containerLabel(raw: string | undefined, filename: string): string {
  const names = (raw ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  if (names.includes("matroska") || names.includes("webm")) return names.includes("webm") && !names.includes("matroska") ? "WEBM" : "MKV";
  if (names.includes("mp4") || names.includes("mov")) return "MP4";
  if (names.length > 0) return names[0].toUpperCase();
  const ext = filename.includes(".") ? filename.slice(filename.lastIndexOf(".") + 1) : "";
  return ext.toUpperCase();
}

/** Codec vidéo en notation courante : h264 → « H.264 », hevc → « HEVC », le reste en majuscules. */
export function videoCodecLabel(codecName: string): string {
  const c = codecName.trim().toLowerCase();
  if (c === "h264") return "H.264";
  if (c === "hevc" || c === "h265") return "HEVC";
  return c.toUpperCase();
}

/** Résolution par la hauteur : « 720p », « 1080p », « 2160p » ; vide si inconnue. */
export function heightLabel(height: number | undefined): string {
  return height && height > 0 ? `${height}p` : "";
}

export function fileTechLine(file: Pick<AppFile, "filename" | "container" | "streams" | "duration_secs">): string {
  const video = file.streams.find((s) => s.codec_type === "video");
  const videoText = video ? [videoCodecLabel(video.codec_name), heightLabel(video.height)].filter(Boolean).join(" ") : "";
  return [containerLabel(file.container, file.filename), videoText, formatDuration(file.duration_secs)]
    .filter(Boolean)
    .join(" · ");
}
