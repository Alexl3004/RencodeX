// infosModel.ts — logique pure de l'onglet « Infos » de l'inspecteur (lot B1).
//
// Aucune dépendance Svelte / Tauri / store : tout ce qui dépend de l'état de l'application
// (préréglage effectif, type de contenu, avertissement de codec) arrive par `InfoContext`,
// construit par InfosTab. Les formateurs (`formatBitrate`, `videoCodecLabel`) sont partagés avec
// FileInfoModal, qui les importe d'ici : une seule définition.

import type { AppFile } from "$lib/stores/types";
import { formatSize } from "$lib/utils";
import { formatDuration } from "$lib/stores/naming";

// ── Formateurs partagés (extraits de FileInfoModal) ──────────────────────────

const VIDEO_CODEC_NAMES: Record<string, string> = {
  av1: "AV1",
  hevc: "HEVC (H.265)",
  h265: "HEVC (H.265)",
  h264: "AVC (H.264)",
  vp9: "VP9",
  vp8: "VP8",
  mpeg2video: "MPEG-2",
  mpeg4: "MPEG-4",
  vc1: "VC-1",
  wmv3: "WMV",
};

/** « HEVC (H.265) », « AVC (H.264) »… ; « ? » si le codec est inconnu. */
export function videoCodecLabel(name: string | undefined): string {
  if (!name) return "?";
  return VIDEO_CODEC_NAMES[name.toLowerCase()] ?? name.toUpperCase();
}

/** « 3,52 Mb/s » / « 640 kb/s » ; chaîne vide si le débit est absent ou nul. */
export function formatBitrate(bps: number | null | undefined): string {
  if (!bps || bps <= 0) return "";
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(2).replace(".", ",")} Mb/s`;
  return `${Math.round(bps / 1000)} kb/s`;
}

/** « 23,976 fps » / « 24 fps » ; chaîne vide si inconnu. */
export function formatFps(fps: number | null | undefined): string {
  if (!fps || fps <= 0) return "";
  return `${fps.toFixed(3).replace(/\.?0+$/, "").replace(".", ",")} fps`;
}

// ── Vue d'un fichier ─────────────────────────────────────────────────────────

/** Ce que le modèle ne peut pas savoir seul (état de l'application). */
export interface InfoContext {
  /** Libellé court du type de contenu (« Film », « Animé »…) — pour le badge. */
  kindBadge: string;
  /** Libellé complet du type (« Film d'animation »). */
  kindLabel: string;
  /** Préréglage effectif : celui du fichier, sinon le préréglage global actif. */
  presetLabel: string;
  /** Message d'avertissement de codec (copie recommandée), ou null. */
  warning: string | null;
}

export interface InfoRow {
  key: string;
  label: string;
  value: string;
}

export interface FileInfoView {
  path: string;
  filename: string;
  sizeMb: number;
  durationSecs: number;
  size: string;
  duration: string;
  container: string;
  /** « HEVC (H.265) » — sans résolution ni fps. */
  videoCodec: string;
  /** Lignes génériques affichées dans l'ordre : chemin, taille, durée, conteneur, vidéo, débit. */
  rows: InfoRow[];
  kindBadge: string;
  kindLabel: string;
  presetLabel: string;
  warning: string | null;
  /** Index de flux de la piste vidéo : cible du clic sur l'avertissement (onglet Pistes). */
  videoStreamIndex: number | null;
}

/** Vue structurée d'un fichier pour l'affichage mono (lecture seule). */
export function formatFileInfo(file: AppFile, ctx: InfoContext): FileInfoView {
  const video = file.streams.find((s) => s.codec_type === "video");
  const videoCodec = video ? videoCodecLabel(video.codec_name) : "";
  const resolution = video?.width && video?.height ? `${video.width}×${video.height}` : "";
  const videoLine = [videoCodec, resolution, formatFps(file.fps)].filter(Boolean).join(" · ");
  const size = formatSize(file.size_mb);
  const duration = formatDuration(file.duration_secs);
  const container = file.container ?? "";

  const rows: InfoRow[] = [
    { key: "path", label: "Chemin", value: file.path },
    { key: "size", label: "Taille", value: size },
    { key: "duration", label: "Durée", value: duration },
    { key: "container", label: "Conteneur", value: container },
    { key: "video", label: "Vidéo", value: videoLine },
    { key: "bitrate", label: "Débit", value: formatBitrate(file.bit_rate) },
  ].filter((r) => r.value);

  return {
    path: file.path,
    filename: file.filename,
    sizeMb: file.size_mb,
    durationSecs: file.duration_secs,
    size,
    duration,
    container,
    videoCodec,
    rows,
    kindBadge: ctx.kindBadge,
    kindLabel: ctx.kindLabel,
    presetLabel: ctx.presetLabel,
    warning: ctx.warning,
    videoStreamIndex: video ? video.index : null,
  };
}

// ── Agrégat multi-fichiers ───────────────────────────────────────────────────

export interface InfosAggregate {
  count: number;
  totalSizeMb: number;
  totalSize: string;
  totalDurationSecs: number;
  totalDuration: string;
  /** Codecs vidéo distincts, dans l'ordre d'apparition. */
  codecs: string[];
  /** Types de contenu distincts (libellés complets). */
  kinds: string[];
  /** Préréglages effectifs distincts. */
  presets: string[];
  /** Nombre de fichiers portant un avertissement. */
  warningCount: number;
}

function distinct(values: readonly string[]): string[] {
  const seen = new Set<string>();
  for (const v of values) if (v) seen.add(v);
  return [...seen];
}

export function aggregateInfos(views: readonly FileInfoView[]): InfosAggregate {
  const totalSizeMb = views.reduce((n, v) => n + (v.sizeMb || 0), 0);
  const totalDurationSecs = views.reduce((n, v) => n + (v.durationSecs || 0), 0);
  return {
    count: views.length,
    totalSizeMb,
    totalSize: formatSize(totalSizeMb),
    totalDurationSecs,
    totalDuration: formatDuration(totalDurationSecs),
    codecs: distinct(views.map((v) => v.videoCodec)),
    kinds: distinct(views.map((v) => v.kindLabel)),
    presets: distinct(views.map((v) => v.presetLabel)),
    warningCount: views.filter((v) => v.warning).length,
  };
}

/** Lignes de l'agrégat (libellé / valeur), dans l'ordre d'affichage ; les valeurs vides sont écartées. */
export function aggregateRows(agg: InfosAggregate): InfoRow[] {
  return [
    { key: "count", label: "Fichiers", value: String(agg.count) },
    { key: "size", label: "Taille totale", value: agg.totalSize },
    { key: "duration", label: "Durée totale", value: agg.totalDuration },
    { key: "codecs", label: "Codecs vidéo", value: agg.codecs.join(", ") },
    { key: "kinds", label: "Types", value: agg.kinds.join(", ") },
    { key: "presets", label: "Préréglages", value: agg.presets.join(", ") },
    { key: "warnings", label: "Avertissements", value: agg.warningCount > 0 ? String(agg.warningCount) : "" },
  ].filter((r) => r.value);
}

// ── Texte brut (bouton « Copier ») ───────────────────────────────────────────

/** Bloc texte d'un fichier : une ligne « Libellé : valeur » par information. */
export function fileInfoToPlainText(view: FileInfoView): string {
  const lines = view.rows.map((r) => `${r.label} : ${r.value}`);
  lines.push(`Type : ${view.kindLabel}`);
  lines.push(`Préréglage : ${view.presetLabel}`);
  if (view.warning) lines.push(`Avertissement : ${view.warning}`);
  return lines.join("\n");
}

/**
 * Texte brut de l'ensemble affiché : un fichier → son bloc ; plusieurs → l'agrégat, puis le bloc
 * complet de chaque fichier (titré par son nom), séparés par une ligne vide.
 */
export function infosToPlainText(views: readonly FileInfoView[]): string {
  if (views.length === 0) return "";
  if (views.length === 1) return fileInfoToPlainText(views[0]);
  const head = aggregateRows(aggregateInfos(views)).map((r) => `${r.label} : ${r.value}`).join("\n");
  const blocks = views.map((v) => `${v.filename}\n${fileInfoToPlainText(v)}`);
  return [head, ...blocks].join("\n\n");
}

// ── Avertissement de codec ───────────────────────────────────────────────────

/** Titre de l'avertissement « copie recommandée » (même formulation que la bannière de FileInfoModal). */
export function copyWarningMessage(codec: string, targetCodec: string): string {
  return `${codec}${targetCodec === "h264" ? " réencodé en H.264" : " à faible débit"} — copie recommandée`;
}
