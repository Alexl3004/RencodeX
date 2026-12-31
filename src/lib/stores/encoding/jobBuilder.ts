// jobBuilder.ts — construction d'un `EncodeJob` à partir d'un fichier, des réglages
// effectifs et des sélections. Fonction pure : le store lui fournit des valeurs déjà
// lues (réglages, sélections), elle ne touche ni aux stores ni à Tauri.

import { avoidSource } from "./outputPath";
import { isCompactSource } from "../files/copyHint";
import type {
  AppFile,
  AudioCodec,
  EncodeJob,
  FileTrackEdits,
  LibrarySortConfig,
  SubtitleCodecRules,
  SubtitleTargetCodec,
} from "../types";
import type { EncodeSettings } from "./filePreset";
import { cloneDefaultAudioRules } from "./defaultAudio";
import { outputExtOf } from "../files/outputName";
import { resolveDetection } from "../files/resolveDetection";
import { detectProfileKey } from "./contentProfiles";
import { defaultSubLangFor } from "./autoDefaultSub";
import { cleanedTitleOf, sourceTitleOf } from "./outputMetadata";
import { cloneTrackEdits } from "./trackEdits";
import { customChaptersFor } from "./chapterEdits";
import { cutChapters, normalizeCuts, removedMs } from "#lib/sync/cutModel";
import { defaultLibrarySortConfig, libraryJobFor } from "./librarySort";

/** Identifiant de job (UUID v4, sans dépendance externe). */
export function newJobId(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

type AudioRule = { action: "copy" | "reencode"; targetCodec: AudioCodec };
type SubRule = { action: "copy" | "convert"; targetCodec: SubtitleTargetCodec };

/** Règle audio de chaque piste audio, d'après son codec source (règle `__default__` sinon). */
export function resolveAudioRules(
  streams: AppFile["streams"],
  rules: EncodeSettings["audioCodecRules"],
): Record<string, AudioRule> {
  const out: Record<string, AudioRule> = {};
  for (const s of streams) {
    if (s.codec_type !== "audio") continue;
    const src = s.codec_name.toLowerCase();
    out[s.index.toString()] =
      (rules as any)[src] ?? (rules as any)["__default__"] ?? { action: "reencode", targetCodec: "aac" };
  }
  return out;
}

/** Règle sous-titre de chaque piste, d'après son codec source (règle `__default__` sinon). */
export function resolveSubtitleRules(
  streams: AppFile["streams"],
  rules: SubtitleCodecRules,
): Record<string, SubRule> {
  const out: Record<string, SubRule> = {};
  for (const s of streams) {
    if (s.codec_type !== "subtitle") continue;
    const src = s.codec_name.toLowerCase();
    out[s.index.toString()] =
      (rules as any)[src] ?? (rules as any)["__default__"] ?? { action: "copy", targetCodec: "srt" as SubtitleTargetCodec };
  }
  return out;
}

/** Réglages globaux (hors préréglages) recopiés tels quels dans chaque job. */
export type GlobalJobSettings = Pick<
  EncodeJob,
  | "verify_enabled" | "verify_duration_tol_secs" | "verify_duration_tol_pct" | "verify_check_overrides"
  | "size_guard_mode" | "source_action" | "source_move_dir"
  | "quality_metric" | "quality_threshold_mode" | "quality_threshold" | "audio_check_enabled" | "subtitle_style"
>;

/** Sélections propres au fichier (langues cochées, overrides, corrections de pistes). */
export interface JobSelections {
  audioLangs: string[];
  subLangs: string[];
  audioOverrides: Record<string, string>;
  subOverrides: Record<string, string>;
  /** Régions corrigées à la main, audio et sous-titres (index de flux → "CA", "" = aucune). Absent = régions détectées. */
  regionOverrides?: Record<string, string>;
  trackEdits: FileTrackEdits | undefined;
}

/**
 * Flux envoyés au backend, avec les régions corrigées à la main appliquées (audio et sous-titres) : le backend
 * lit `region` pour le titre audio normalisé (« Français canadien 5.1 ») et les règles « audio par défaut ».
 * Même règle que le nommage (`effectiveLangs`) : une correction "" efface la région.
 */
export function streamsWithRegions(streams: AppFile["streams"], ov: Record<string, string> | undefined): AppFile["streams"] {
  if (!ov || Object.keys(ov).length === 0) return streams;
  return streams.map((s) => {
    if ((s.codec_type !== "audio" && s.codec_type !== "subtitle") || !(String(s.index) in ov)) return s;
    const region = ov[String(s.index)].trim().toUpperCase();
    const { region: _source, ...rest } = s;
    return region ? { ...rest, region } : rest;
  });
}

export interface JobInput {
  file: AppFile;
  jobId: string;
  outputDir: string;
  /** Réglages effectifs : globaux, surchargés par le préréglage du fichier. */
  eff: EncodeSettings;
  subtitleCodecRules: SubtitleCodecRules;
  selections: JobSelections;
  global: GlobalJobSettings;
  /** Réglages du tri en bibliothèque (Paramètres › Bibliothèque). Absent = désactivé (comportement historique). */
  libraryConfig?: LibrarySortConfig;
  /** Nom de sortie si la vidéo d'origine est gardée (garde-fou taille). Absent = même nom. */
  copyName?: string;
}

export function buildEncodeJob(i: JobInput): EncodeJob {
  const { file: f, eff, selections: sel } = i;
  const outExt = outputExtOf(eff.container);
  // Dossier propre au fichier (Configuration) sinon dossier global.
  const dir    = (f.output_dir?.trim() || i.outputDir).replace(/[\\\/]+$/, "");
  // Copie : le job ne partage rien avec le store.
  const edits  = cloneTrackEdits(sel.trackEdits);
  // Studio › Couper : passages retirés. Une coupe ré-encode la vidéo (même en préréglage « Copie »), raccourcit la
  // durée attendue (progression, vérification) et recale les chapitres envoyés au job.
  const cuts   = normalizeCuts(f.cuts, f.duration_secs * 1000);
  const cut    = cuts.length > 0;
  const chapters = customChaptersFor(f, eff.chaptersMode);
  const extAudio = (f.external_audios ?? []).map((a) => ({
    path: a.path, language: a.language || "und", title: a.title ?? "", codec: a.codec ?? "", offset_ms: a.offset_ms ?? 0,
  }));

  const outputPath = avoidSource(f.path, `${dir}\\${f.output_name}${outExt}`);
  // Ré-encodage relancé : l'ancienne copie est remplacée, seulement si la sortie est bien ce fichier-là.
  const samePath = (a: string, b: string) => a.replace(/\//g, "\\").toLowerCase() === b.replace(/\//g, "\\").toLowerCase();
  const replaces = f.replaces_output !== undefined && samePath(f.replaces_output, outputPath);
  return {
    job_id:             i.jobId,
    input_path:         f.path,
    output_path:        outputPath,
    audio_langs:        sel.audioLangs,
    sub_langs:          sel.subLangs,
    audio_overrides:    sel.audioOverrides,
    sub_overrides:      sel.subOverrides,
    streams:            streamsWithRegions(f.streams, sel.regionOverrides),
    stream_audio_rules:    resolveAudioRules(f.streams, eff.audioCodecRules),
    stream_subtitle_rules: resolveSubtitleRules(f.streams, i.subtitleCodecRules),
    duration_secs:      cut ? Math.max(0, f.duration_secs - removedMs(cuts) / 1000) : f.duration_secs,
    source_compact:          isCompactSource(f),
    fps:                     f.fps ?? 25,
    crf:                     f.crf_override ?? eff.crf,   // CQ propre au fichier (ré-encodage depuis le rapport)
    preset:                  eff.preset,
    video_mode:              cut ? "encode" : eff.videoMode,
    video_codec:             eff.videoCodec,
    audio_bitrate:           eff.audioBitrate,
    spatial_aq:              eff.spatialAq,
    temporal_aq:             eff.temporalAq,
    aq_strength:             eff.aqStrength,
    multipass:               eff.multipass,
    container:               eff.container,
    color_primaries:         f.color_primaries ?? "",
    color_transfer:          f.color_transfer  ?? "",
    color_space:             f.color_space     ?? "",
    hdr_tag:                 f.hdr_format      ?? "",
    preserve_dv:             eff.preserveDv,
    // Sous-titres « par défaut » : exception selon le type de contenu du fichier, sinon la valeur commune.
    default_sub_lang:        defaultSubLangFor(eff, f.streams, detectProfileKey(f)),
    media_kind:              resolveDetection(f).kind,
    default_audio:           cloneDefaultAudioRules(eff.defaultAudioRules),
    external_subs:           (f.external_subs ?? []).map((s) => ({ ...s, offset_ms: s.offset_ms ?? 0 })),
    // Métadonnées de sortie (globales, surchargées par le préréglage du fichier).
    title_mode:              eff.titleMode,
    cleaned_title:           cleanedTitleOf(f.output_name),
    encoder_tag:             eff.encoderTag,
    track_title_mode:        eff.trackTitleMode,
    chapters_mode:           eff.chaptersMode,
    // Chapitres édités à la main : copie (le job ne partage rien avec le store). « Supprimer les
    // chapitres » (réglage global ou préréglage) l'emporte : aucune édition n'est alors envoyée.
    custom_chapters:         cut && eff.chaptersMode !== "remove"
      ? cutChapters(chapters ?? f.chapters ?? [], cuts, f.duration_secs)
      : chapters,
    metadata_mode:           eff.metadataMode,
    source_title:            sourceTitleOf(f.format_tags),
    attachments_mode:        eff.attachmentsMode,
    // Corrections manuelles du panneau « Pistes » (vides = règles automatiques seules).
    track_edits:             edits.edits,
    audio_order:             edits.audio_order,
    sub_order:               edits.sub_order,
    // Tri du fichier encodé en bibliothèque : réglages globaux + faits propres au fichier (type, titre, saison, surcharge).
    library_sort:            libraryJobFor(f, i.libraryConfig ?? defaultLibrarySortConfig()),
    ...i.global,
    // Absents quand vides : le contrat EncodeJob (shared/encode_job_contract.json) reste inchangé.
    ...(cut ? { cuts } : {}),
    ...(replaces ? { replace_output: true } : {}),
    ...(i.copyName && i.global.size_guard_mode === "keep" ? { copy_output_name: i.copyName } : {}),
    ...(extAudio.length ? { external_audios: extAudio } : {}),
  };
}
