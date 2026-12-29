// infosCards.ts — Avancé › Fichier source : la source en quatre lignes (chemin, conteneur, durée, vidéo) et une
// carte par piste (titre « AVC (H.264) High@L4.1 », mention « Défaut », lignes Image / Couleur / Format / Titre).
// Lecture seule, à partir des données ffprobe déjà chargées ; une information absente est simplement omise. Pur.

import type { AppFile, StreamExtra } from "#lib/stores/types";
import { formatSize } from "#lib/utils";
import { containerLabel } from "#lib/fileTable/rowModel";
import { codecShortLabel } from "#lib/fileTable/rowSignals";
import {
  audioCodecName, channelsLabel, formatBitrate, formatFps, subtitleCodecName, trackLanguageLabel, videoCodecLabel,
} from "./infosModel";
import { longClock } from "./inspectorSummary";

export interface InfoLine { label: string; value: string }
export interface TrackCard { key: string; index: number; title: string; aside: string; rows: InfoLine[] }
export interface TrackSection { kind: "video" | "audio" | "subtitle"; label: string; cards: TrackCard[] }

type Src = Pick<AppFile, "path" | "filename" | "container" | "size_mb" | "bit_rate" | "duration_secs" | "chapters" | "streams" | "stream_extras" | "fps" | "hdr_format">;

const join = (parts: readonly (string | undefined | false | null)[], sep = " · "): string => parts.filter(Boolean).join(sep);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

/** Niveau ffprobe lisible : H.264 41 → « 4.1 », HEVC 123 → « 4.1 » ; vide si inconnu. */
export function levelLabel(codec: string | undefined, level: number | null | undefined): string {
  if (level == null || level <= 0) return "";
  const c = (codec ?? "").toLowerCase();
  const v = c === "hevc" || c === "h265" ? level / 30 : c === "h264" ? level / 10 : NaN;
  return Number.isFinite(v) ? (Math.round(v * 10) / 10).toFixed(1) : "";
}

/** « H.264, 1920×1080, 23,976 i/s, 8 bits » ; vide sans piste vidéo. */
export function videoLine(f: Pick<Src, "streams" | "stream_extras" | "fps" | "hdr_format">): string {
  const v = (f.streams ?? []).find((s) => s.codec_type === "video");
  if (!v) return "";
  const depth = f.stream_extras?.find((e) => e.index === v.index)?.bit_depth;
  return join([codecShortLabel(f), v.width && v.height ? `${v.width}×${v.height}` : "", formatFps(f.fps).replace(" fps", " i/s"), depth ? `${depth} bits` : "", f.hdr_format], ", ");
}

/** Lignes du fichier : Chemin, Conteneur (format, taille, débit), Durée (et nombre de chapitres), Vidéo. */
export function sourceLines(f: Src): InfoLine[] {
  const chapters = f.chapters?.length ?? 0;
  return [
    { label: "Chemin", value: f.path },
    { label: "Conteneur", value: join([containerLabel(f), f.size_mb > 0 ? formatSize(f.size_mb) : "", formatBitrate(f.bit_rate)], ", ") },
    { label: "Durée", value: join([f.duration_secs > 0 ? longClock(f.duration_secs) : "", chapters > 0 ? plural(chapters, "chapitre") : ""], ", ") },
    { label: "Vidéo", value: videoLine(f) },
  ].filter((l) => l.value);
}

function flagsAside(x: StreamExtra | undefined): string {
  return join([x?.default_flag && "Défaut", x?.forced_flag && "Forcé", x?.hearing_impaired_flag && "SDH", x?.comment_flag && "Commentaire"]);
}

/** Sections Vidéo / Audio / Sous-titres, une carte par piste, dans l'ordre du fichier ; les sections vides sont omises. */
export function trackSections(f: Src): TrackSection[] {
  const extraOf = (i: number) => f.stream_extras?.find((e) => e.index === i);
  const card = (s: Src["streams"][number]): TrackCard => {
    const x = extraOf(s.index);
    const titleRow = s.title ? [{ label: "Titre", value: s.title }] : [];
    if (s.codec_type === "video") {
      const lvl = levelLabel(s.codec_name, x?.level);
      const profile = x?.profile ? ` ${x.profile}${lvl ? `@L${lvl}` : ""}` : "";
      const range = x?.color_range === "pc" ? "plage complète" : x?.color_range === "tv" ? "plage limitée" : "";
      const interlaced = x?.field_order && x.field_order !== "progressive" && x.field_order !== "unknown" ? "entrelacé" : "";
      return {
        key: `s${s.index}`, index: s.index, title: `${videoCodecLabel(s.codec_name)}${profile}`, aside: flagsAside(x),
        rows: [
          { label: "Image", value: join([s.width && s.height ? `${s.width}×${s.height}` : "", x?.display_aspect_ratio && x.display_aspect_ratio !== "0:1" ? x.display_aspect_ratio : "", formatFps(f.fps).replace(" fps", " i/s"), interlaced]) },
          { label: "Couleur", value: join([x?.bit_depth ? `${x.bit_depth} bits` : "", x?.pix_fmt, range, f.hdr_format]) },
          { label: "Débit", value: formatBitrate(x?.bit_rate) },
          ...titleRow,
        ].filter((r) => r.value),
      };
    }
    if (s.codec_type === "audio") {
      const codec = audioCodecName(s.codec_name);
      const profile = x?.profile && !codec.toLowerCase().includes(x.profile.toLowerCase()) ? ` ${x.profile}` : "";
      return {
        key: `s${s.index}`, index: s.index, title: join([trackLanguageLabel(s.language), `${codec}${profile}`]), aside: flagsAside(x),
        rows: [
          { label: "Format", value: join([channelsLabel(x?.channels ?? s.channels), x?.sample_rate ? `${String(x.sample_rate / 1000).replace(".", ",")} kHz` : "", formatBitrate(x?.bit_rate)]) },
          ...titleRow,
        ].filter((r) => r.value),
      };
    }
    return {
      key: `s${s.index}`, index: s.index, title: join([trackLanguageLabel(s.language), subtitleCodecName(s.codec_name)]), aside: flagsAside(x),
      rows: titleRow,
    };
  };
  const section = (kind: TrackSection["kind"], label: string): TrackSection =>
    ({ kind, label, cards: f.streams.filter((s) => s.codec_type === kind).map(card) });
  return [section("video", "Vidéo"), section("audio", "Audio"), section("subtitle", "Sous-titres")].filter((s) => s.cards.length > 0);
}

/** Pistes en texte brut, à la suite des infos copiées ; vide sans piste. */
export function tracksText(f: Src): string {
  const cards = trackSections(f).flatMap((s) => s.cards.map((c) => [`${s.label} : ${c.title}`, c.aside, ...c.rows.map((r) => (r.label === "Titre" ? `« ${r.value} »` : r.value))]));
  return cards.length ? `\n${cards.map((c) => c.filter(Boolean).join(", ")).join("\n")}` : "";
}
