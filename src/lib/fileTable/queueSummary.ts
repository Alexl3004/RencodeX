// queueSummary.ts — résumé de la file pour la colonne Vues : volume, durée, définitions et codecs vidéo des sources.
// Lecture seule : rien n'est filtré ni modifié ici.

import type { AppFile } from "#lib/stores/types";
import { resolutionCell } from "./rowModel";
import { compactSize } from "./gridModel";

export interface QueueSummary {
  size: string;
  /** « 5 h 14 min », « 47 min » ; vide si aucune durée connue. */
  duration: string;
  /** « 1080p ×12 · 720p ×1 », du plus fréquent au moins fréquent ; vide si inconnu. */
  resolutions: string;
  /** « HEVC ×13 » ; vide si inconnu. */
  codecs: string;
}

const CODEC_LABEL: Record<string, string> = { hevc: "HEVC", h264: "H.264", av1: "AV1", vp9: "VP9", mpeg4: "MPEG-4", mpeg2video: "MPEG-2" };

function tally(values: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v} ×${n}`).join(" · ");
}

export function longDuration(secs: number): string {
  if (!(secs > 0)) return "";
  if (secs < 60) return `${Math.max(1, Math.round(secs))} s`;
  const min = Math.round(secs / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m > 0 ? `${h} h ${String(m).padStart(2, "0")} min` : `${h} h`;
}

export function queueSummary(files: readonly Pick<AppFile, "streams" | "duration_secs" | "size_mb">[]): QueueSummary {
  const mb = files.reduce((s, f) => s + (f.size_mb > 0 ? f.size_mb : 0), 0);
  const secs = files.reduce((s, f) => s + (f.duration_secs > 0 ? f.duration_secs : 0), 0);
  const res = files.map((f) => resolutionCell(f)).map((r) => (r === "—" ? "" : r));
  const codecs = files.map((f) => {
    const c = (f.streams ?? []).find((s) => s.codec_type === "video")?.codec_name ?? "";
    return CODEC_LABEL[c] ?? c.toUpperCase();
  });
  return { size: compactSize(mb), duration: longDuration(secs), resolutions: tally(res), codecs: tally(codecs) };
}
