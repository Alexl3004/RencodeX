// infosModel.ts — logique pure de l'onglet « Infos » de l'inspecteur (lot B1).
//
// Aucune dépendance Svelte / Tauri / store : tout ce qui dépend de l'état de l'application
// (préréglage effectif, type de contenu, avertissement de codec) arrive par `InfoContext`,
// construit par InfosTab. Les formateurs (`formatBitrate`, `videoCodecLabel`) sont partagés avec
// FileInfoModal, qui les importe d'ici : une seule définition.

import type { AppFile } from "#lib/stores/types";
import { formatSize } from "#lib/utils";
import { formatDuration } from "#lib/stores/naming";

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
  /** Tag du préréglage : « Par défaut » (hérite du global), « Auto » (règles), « Personnalisé ». Absent = aucun. */
  presetTag?: string;
  /** Statut compact de la ligne de liste (multi) : libellé + ton du Badge. */
  statusLabel?: string;
  statusTone?: "muted" | "success" | "warn" | "danger" | "on";
  /** Codec vidéo court (« HEVC », « H.264 ») pour la liste. */
  codecShort?: string;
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
  presetTag: string;
  warning: string | null;
  statusLabel: string;
  statusTone: "muted" | "success" | "warn" | "danger" | "on";
  /** Codec court pour la liste (« HEVC »), « — » si inconnu. */
  codecShort: string;
  /** Index de flux de la piste vidéo : cible du clic sur l'avertissement (onglet Pistes). */
  videoStreamIndex: number | null;
}

/** Libellés des lignes génériques de la fiche mono (source unique : fiche réelle ET fantôme sans cible). */
export const INFO_ROW_LABELS = {
  path: "Chemin",
  size: "Taille",
  duration: "Durée",
  container: "Conteneur",
  video: "Vidéo",
  bitrate: "Débit",
} as const;

/** Libellés des lignes propres à l'onglet (hors `rows`) : type de contenu et préréglage effectif. */
export const INFO_KIND_LABEL = "Type";
export const INFO_PRESET_LABEL = "Préréglage";

/** Ordre exact des libellés affichés par la fiche mono complète ; le fantôme (aucune cible) les reprend. */
export const INFO_GHOST_LABELS: readonly string[] = [
  INFO_ROW_LABELS.path, INFO_ROW_LABELS.size, INFO_ROW_LABELS.duration, INFO_ROW_LABELS.container,
  INFO_ROW_LABELS.video, INFO_ROW_LABELS.bitrate, INFO_KIND_LABEL, INFO_PRESET_LABEL,
];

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
    { key: "path", label: INFO_ROW_LABELS.path, value: file.path },
    { key: "size", label: INFO_ROW_LABELS.size, value: size },
    { key: "duration", label: INFO_ROW_LABELS.duration, value: duration },
    { key: "container", label: INFO_ROW_LABELS.container, value: container },
    { key: "video", label: INFO_ROW_LABELS.video, value: videoLine },
    { key: "bitrate", label: INFO_ROW_LABELS.bitrate, value: formatBitrate(file.bit_rate) },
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
    presetTag: ctx.presetTag ?? "",
    warning: ctx.warning,
    statusLabel: ctx.statusLabel ?? "",
    statusTone: ctx.statusTone ?? "muted",
    codecShort: ctx.codecShort ?? (videoCodec || "—"),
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
    presets: distinct(views.map((v) => (v.presetTag ? `${v.presetLabel} · ${v.presetTag}` : v.presetLabel))),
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

// ── Affichage de l'agrégat (multi) ───────────────────────────────────────────

/** Au-delà, la liste des valeurs distinctes est tronquée (le détail passe en infobulle). */
export const MAX_SHOWN_DISTINCT = 3;

export interface DistinctSummary {
  /** Texte affiché ; vide si aucune valeur. */
  text: string;
  /** Liste complète (infobulle), seulement si le texte est tronqué. */
  title?: string;
}

/**
 * Résume des valeurs distinctes : une seule → la valeur telle quelle ; 2 à 3 → « 2 distincts (A, B) » ;
 * plus → « 5 distincts (A, B, C…) » avec la liste complète en infobulle.
 */
export function summarizeDistinct(values: readonly string[]): DistinctSummary {
  if (values.length === 0) return { text: "" };
  if (values.length === 1) return { text: values[0] };
  if (values.length <= MAX_SHOWN_DISTINCT) return { text: `${values.length} distincts (${values.join(", ")})` };
  return {
    text: `${values.length} distincts (${values.slice(0, MAX_SHOWN_DISTINCT).join(", ")}…)`,
    title: values.join("\n"),
  };
}

/** « 3 fichiers · 24,60 GB · 3h 42m 11s » (durée omise si inconnue). */
export function aggregateHeadline(agg: InfosAggregate): string {
  const n = `${agg.count} fichier${agg.count > 1 ? "s" : ""}`;
  return [n, agg.totalSize, agg.totalDuration].filter(Boolean).join(" · ");
}

/** « 1 fichier avec avertissement » / « 2 fichiers avec avertissements » ; vide à 0. */
export function warningsText(agg: InfosAggregate): string {
  const n = agg.warningCount;
  if (n <= 0) return "";
  return `${n} fichier${n > 1 ? "s" : ""} avec avertissement${n > 1 ? "s" : ""}`;
}

/** Lignes « distincts » de l'agrégat (codecs, types, préréglages), valeurs vides écartées. */
export function aggregateDistinctRows(agg: InfosAggregate): (InfoRow & { title?: string })[] {
  const rows: { key: string; label: string; values: string[] }[] = [
    { key: "codecs", label: "Codec", values: agg.codecs },
    { key: "kinds", label: "Type", values: agg.kinds },
    { key: "presets", label: "Préréglage", values: agg.presets },
  ];
  const out: (InfoRow & { title?: string })[] = [];
  for (const r of rows) {
    const d = summarizeDistinct(r.values);
    if (d.text) out.push({ key: r.key, label: r.label, value: d.text, title: d.title });
  }
  return out;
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
