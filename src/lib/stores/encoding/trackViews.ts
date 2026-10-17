// trackViews.ts
// Textes des deux vues du panneau de pistes :
//   « Avant » = le fichier source tel qu'il a été importé ;
//   « Après » = ce que donnera la sortie une fois le préréglage appliqué.
// Pur (aucune dépendance Svelte / Tauri) → testable seul.

import type { AppFile, DolbyVisionInfo, StreamExtra, StreamInfo } from "../types";
import type { EncodeSettings } from "./filePreset";
import { profileRecap } from "./profileRecap";
import { CHANNELS } from "./trackTitles";
import { formatBitrate, formatSampleRate, type DetailLine } from "./trackEdits";
import { formatDuration } from "../naming";
import { formatSize } from "../../utils";

const VIDEO_LABELS = ["Vidéo", "Vitesse", "AQ", "Multipass", "Dolby Vision"];

/** « Profil 8.1 · niveau 6 · RPU » — vide si le fichier n'est pas Dolby Vision. */
export function dolbyVisionLine(dv: DolbyVisionInfo | null | undefined): string {
  if (!dv) return "";
  const profile =
    dv.profile != null ? `Profil ${dv.profile}${dv.bl_compat_id != null ? `.${dv.bl_compat_id}` : ""}` : "Détecté";
  return [
    profile,
    dv.level != null ? `niveau ${dv.level}` : "",
    dv.rpu_present ? "RPU" : "",
    dv.el_present ? "couche EL" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** « 1 vidéo · 3 audio · 4 sous-titres » (les types absents sont omis). */
export function streamCounts(streams: readonly StreamInfo[]): string {
  const n = (t: string) => streams.filter((s) => s.codec_type === t).length;
  const parts: string[] = [];
  if (n("video")) parts.push(`${n("video")} vidéo`);
  if (n("audio")) parts.push(`${n("audio")} audio`);
  if (n("subtitle")) parts.push(`${n("subtitle")} sous-titre${n("subtitle") > 1 ? "s" : ""}`);
  return parts.join(" · ");
}

/** Informations générales du fichier source ; seules les valeurs connues sont listées. */
export function sourceOverview(
  file: Pick<
    AppFile,
    "container" | "size_mb" | "duration_secs" | "bit_rate" | "fps" | "hdr_format" | "dolby_vision" | "chapters" | "streams"
  >,
): DetailLine[] {
  const out: DetailLine[] = [];
  const add = (label: string, value: string | null | undefined) => {
    if (value) out.push({ label, value });
  };
  add("Conteneur", file.container);
  if (file.size_mb > 0) add("Taille", formatSize(file.size_mb));
  add("Durée", formatDuration(file.duration_secs));
  add("Débit global", formatBitrate(file.bit_rate));
  if (file.fps > 0) add("Images/s", String(Math.round(file.fps * 1000) / 1000).replace(".", ","));
  add("HDR", file.hdr_format);
  add("Dolby Vision", dolbyVisionLine(file.dolby_vision));
  if (file.chapters?.length) add("Chapitres", String(file.chapters.length));
  add("Pistes", streamCounts(file.streams));
  return out;
}

/** Résumé d'une piste source sur une ligne : « EAC3 · 5.1 · 48 kHz · 640 kb/s ». */
export function sourceStreamSummary(s: StreamInfo, x: StreamExtra | undefined): string {
  const parts: (string | null | undefined)[] = [s.codec_name.toUpperCase() + (x?.profile ? ` ${x.profile}` : "")];
  if (s.codec_type === "video") {
    parts.push(s.width && s.height ? `${s.width}×${s.height}` : null);
    parts.push(x?.bit_depth ? `${x.bit_depth} bits` : null);
  } else if (s.codec_type === "audio") {
    const ch = x?.channels ?? s.channels;
    parts.push(ch ? (CHANNELS[ch] ?? `${ch} ch`) : null);
    parts.push(formatSampleRate(x?.sample_rate));
  }
  parts.push(formatBitrate(x?.bit_rate));
  return parts.filter(Boolean).join(" · ");
}

/** Réglages vidéo + conteneur qui seront appliqués (CRF propre au fichier compris). */
export function videoOutputLines(settings: EncodeSettings, crfOverride?: number): DetailLine[] {
  const eff = crfOverride !== undefined ? { ...settings, crf: crfOverride } : settings;
  const items = profileRecap(eff).filter((i) => VIDEO_LABELS.includes(i.label) || i.label === "Conteneur");
  return items.map((i) => ({ label: i.label, value: i.value }));
}

/** Format d'une piste audio en sortie : copie (codec source conservé) ou ré-encodage. */
export function audioOutputFormat(
  source: StreamInfo,
  eff: { action: "copy" | "reencode"; targetCodec: string },
  bitrateKbps: number,
  codecLabel: (c: string) => string,
): string {
  if (eff.action === "copy") return `Copie · ${source.codec_name.toUpperCase()}`;
  return `${codecLabel(eff.targetCodec)} ${bitrateKbps} kb/s`;
}
