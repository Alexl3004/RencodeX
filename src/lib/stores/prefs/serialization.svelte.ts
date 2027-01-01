// serialization.ts — passage de l'état des préférences vers/depuis le backend Tauri
// (`save_encoding_prefs` / `load_encoding_prefs`). Reçoit l'état en paramètre.

import { invoke } from "@tauri-apps/api/core";
import { sanitizeSubtitleStyle, type SubtitleStyle } from "../../subtitles/subtitleStyle";
import type {
  AudioCodec, AudioCodecRules, CodecFormat, EpisodeOnlyFormat, MediaKind, NamingTemplate,
  OutputExistsPolicy, ProviderCase, SeasonEpisodeFormat, SourceCase,
  SubtitleCodecRules, SubtitleTargetCodec, TagId, TagSeparator, TitleCaseMode, TitleSource, WebSourceFormat, DcpSourceFormat,
  LangTagMapping, LibrarySortConfig,
} from "../types";
import { isTitleSource } from "../tmdbNaming";
import { OUTPUT_EXISTS_POLICIES, normalizeVideoCodec } from "../types";
import { sanitizeLangTagMapping } from "../files/langTags";
import {
  DEFAULT_TAG_ORDER,
  DEFAULT_TEMPLATES,
  EPISODE_ONLY_FORMATS,
  SEASON_EPISODE_FORMATS,
  templatesFromTagOrder,
} from "../naming";
import { sanitizeDefaultAudioRules } from "../encoding/defaultAudio";
import {
  DEFAULT_VERIFY_TOL_PCT,
  DEFAULT_VERIFY_TOL_SECS,
  sanitizeCheckOverrides,
  sanitizeTolerance,
} from "../encoding/verify";
import { DEFAULT_SIZE_GUARD_MODE, needsSizeGuardUpgrade, sanitizeSizeGuardMode, SIZE_GUARD_VERSION } from "../encoding/sizeGuard";
import {
  sanitizeQualityMetric,
  sanitizeQualityThreshold,
  sanitizeQualityThresholdMode,
} from "../encoding/qualityMetric";
import { sanitizeSourceAction, sanitizeSourceMoveDir } from "../encoding/sourceAction";
import { sanitizeLibrarySortConfig, cloneLibrarySortConfig } from "../encoding/librarySort";
import { cloneLibraryProfiles, sanitizeLibraryProfiles, type LibraryProfilesState } from "../encoding/libraryProfiles";
import {
  sanitizeAttachmentsMode,
  sanitizeChaptersMode,
  sanitizeEncoderTag,
  sanitizeMetadataMode,
  sanitizeTitleMode,
  sanitizeTrackTitleMode,
} from "../encoding/outputMetadata";
import { defaultAutoRules, migrateLegacyProfiles, sanitizeAutoFallback, sanitizeAutoRules, serializeAutoRules } from "../encoding/autoPreset";
import { defaultTrackRules, readTrackRules, trackRulesElement } from "../encoding/autoTracks";
import { defaultDefaultSubRules, defaultSubRulesElement, readDefaultSubRules } from "../encoding/autoDefaultSub";
import { sanitizeContentProfiles } from "../encoding/contentProfiles";
import type { PrefsState } from "./prefsState.svelte";
import { appLogFail } from "#lib/stores/app/appLog";

/** Transmet le mapping au backend (tag suggéré, détection de région, nettoyage des titres). */
export function pushLangTagMapping(mapping: LangTagMapping): void {
  invoke("set_lang_tag_mapping", { mapping })
    .catch((e) => appLogFail(e, "Correspondance des langues non transmise au moteur"));
}

/** Forme brute des préférences telles que renvoyées par `load_encoding_prefs`. */
export type LoadedPrefs = {
  /** Conteneur choisi pour les préréglages qui n'en imposent pas ; absent = `container`. */
  container_default?: string | null;
  crf: number;
  preset: string;
  se_format: string;
  ep_format?: string;
  tag_order: string[];
  team: string;
  video_mode?: string;
  /** « hevc » | « h264 » ; absent dans les anciennes sauvegardes → HEVC. */
  video_codec?: string;
  audio_codec_rules?: Record<string, { action: string; targetCodec: string }>;
  subtitle_codec_rules?: Record<string, { action: string; targetCodec: string }>;
  audio_bitrate: number;
  spatial_aq: boolean;
  temporal_aq: boolean;
  aq_strength: number;
  multipass: string;
  container: string;
  title_mode?: string;
  encoder_tag?: string;
  track_title_mode?: string;
  chapters_mode?: string;
  metadata_mode?: string;
  attachments_mode?: string;
  verify_enabled?: boolean;
  verify_duration_tol_secs?: number;
  verify_duration_tol_pct?: number;
  verify_check_overrides?: unknown;
  size_guard_mode?: string;
  size_guard_version?: number;
  source_action?: string;
  source_move_dir?: string;
  library_sort?: unknown;
  library_profiles?: unknown;
  quality_metric?: string;
  quality_threshold_mode?: string;
  quality_threshold?: number;
  audio_check_enabled?: boolean;
  subtitle_style?: SubtitleStyle;
  sub_extract_format?: string;
  sub_extract_naming?: string;
  sub_extract_path_mode?: string;
  sub_extract_custom_path?: string;
  show_extract_button?: boolean;
  batch_summary_auto?: boolean;
  batch_run_auto?: boolean;
  start_recap_auto?: boolean;
  native_notify_file?: boolean;
  native_notify_batch?: boolean;
  auto_preset_enabled?: boolean;
  auto_preset_rules?: unknown;
  content_profiles_enabled?: boolean;
  content_profiles_first?: boolean;
  content_profiles?: unknown;
  disabled_tags?: string[];
  resolution_case?: string;
  title_case?: string;
  title_source?: string;
  tmdb_id_in_name?: boolean;
  tmdb_year_fallback?: boolean;
  codec_format?: string;
  source_case?: string;
  year_format?: string;
  year_parentheses?: boolean;
  web_source_format?: string;
  dcp_source_format?: string;
  tag_separator?: string;
  provider_case?: string;
  keep_japanese_ver?: boolean;
  strip_accents?: boolean;
  keep_unmatched_subs?: boolean;
  bit_depth_format?: string;
  audio_codec_style?: string;
  preserve_dv?: boolean;
  on_output_exists?: string;
  lang_order?: string[];
  default_audio_langs?: string[];
  default_sub_langs?: string[];
  default_sub_lang?: string;
  default_audio_rules?: unknown;
  lang_tag_mapping?: unknown;
  naming_templates?: Record<string, unknown>;
  use_template?: boolean;
  audio_presets?: unknown[] | null;
};

/** Instantané sérialisable envoyé à `save_encoding_prefs`. */
export function snapshotPrefs(s: PrefsState) {
  return {
    crf:                     s.crf,
    preset:                  s.preset,
    se_format:               s.seasonEpisodeFormat,
    ep_format:               s.episodeFormat,
    tag_order:               s.tagOrder,
    disabled_tags:           [...s.disabledTags],
    resolution_case:         s.resolutionCase,
    title_case:              s.titleCase,
    title_source:            s.titleSource,
    tmdb_id_in_name:         s.tmdbIdInName,
    tmdb_year_fallback:      s.tmdbYearFallback,
    codec_format:            s.codecFormat,
    source_case:             s.sourceCase,
    year_format:             s.yearFormat,
    web_source_format:       s.webSourceFormat,
    dcp_source_format:       s.dcpSourceFormat,
    tag_separator:           s.tagSeparator,
    provider_case:           s.providerCase,
    team:                    s.team,
    keep_japanese_ver:       s.keepJapaneseVer,
    strip_accents:           s.stripAccents,
    bit_depth_format:        s.bitDepthFormat,
    audio_codec_style:       s.audioCodecStyle,
    preserve_dv:             s.preserveDv,
    on_output_exists:        s.onOutputExists,
    lang_order:              s.langOrder,
    default_audio_langs:     s.defaultAudioLangs,
    default_sub_langs:       s.defaultSubLangs,
    keep_unmatched_subs:     s.keepUnmatchedSubs,
    default_sub_lang:        s.defaultSubLang,
    default_audio_rules:     s.defaultAudio,
    lang_tag_mapping:        s.langTagMapping,
    naming_templates:        s.namingTemplates,
    use_template:            s.useTemplate,
    video_mode:              s.videoMode,
    video_codec:             s.videoCodec,
    audio_codec_rules:       s.audioCodecRules,
    subtitle_codec_rules:    s.subtitleCodecRules,
    audio_bitrate:           s.audioBitrate,
    spatial_aq:              s.spatialAq,
    temporal_aq:             s.temporalAq,
    aq_strength:             s.aqStrength,
    multipass:               s.multipass,
    container:               s.container,
    container_default:       s.containerDefault,
    title_mode:              s.titleMode,
    encoder_tag:             s.encoderTag,
    track_title_mode:        s.trackTitleMode,
    chapters_mode:           s.chaptersMode,
    metadata_mode:           s.metadataMode,
    attachments_mode:        s.attachmentsMode,
    verify_enabled:          s.verifyEnabled,
    verify_duration_tol_secs: s.verifyDurationTolSecs,
    verify_duration_tol_pct:  s.verifyDurationTolPct,
    verify_check_overrides:  $state.snapshot(s.verifyCheckOverrides),
    size_guard_mode:         s.sizeGuardMode,
    size_guard_version:      SIZE_GUARD_VERSION,
    source_action:           s.sourceAction,
    source_move_dir:         s.sourceMoveDir,
    library_sort:            cloneLibrarySortConfig($state.snapshot(s.librarySort) as LibrarySortConfig),
    library_profiles:        cloneLibraryProfiles($state.snapshot(s.libraryProfiles) as LibraryProfilesState),
    quality_metric:          s.qualityMetric,
    quality_threshold_mode:  s.qualityThresholdMode,
    quality_threshold:       s.qualityThreshold,
    audio_check_enabled:     s.audioCheckEnabled,
    subtitle_style:          $state.snapshot(s.subtitleStyle),
    sub_extract_format:      s.subExtractFormat,
    sub_extract_naming:      s.subExtractNaming,
    sub_extract_path_mode:   s.subExtractPathMode,
    sub_extract_custom_path: s.subExtractCustomPath,
    show_extract_button:     s.showExtractButton,
    batch_summary_auto:      s.batchSummaryAuto,
    batch_run_auto:          s.batchRunAuto,
    start_recap_auto:        s.startRecapAuto,
    native_notify_file:      s.nativeNotifyFile,
    native_notify_batch:     s.nativeNotifyBatch,
    auto_preset_enabled:     s.autoPresetEnabled,
    // Les règles de pistes voyagent dans la même liste (élément marqué `tracks`, ignoré par les règles de
    // préréglage) : les réglages Rust ne connaissent que ce champ JSON libre.
    auto_preset_rules:       [
      ...serializeAutoRules(s.autoPresetRules, s.autoFallbackPresetId),
      trackRulesElement({ enabled: s.autoTracksEnabled, rules: s.autoTrackRules }),
      defaultSubRulesElement(s.defaultSubRules),
    ],
    // Anciens profils par type : migrés dans `auto_preset_rules` au chargement. Écrits vides (et
    // désactivés explicitement : le défaut côté Rust est « activé ») pour que la migration ne rejoue pas.
    content_profiles_enabled: false,
    content_profiles_first:   true,
    content_profiles:         {},
    // null = pas encore migré/lu : le backend garde « jamais migré » (None).
    audio_presets: s.audioPresetsReady
      ? s.customAudioPresets.map((p) => ({ id: p.id, label: p.label, rules: { ...p.rules } }))
      : null,
  };
}

/**
 * Applique les préférences lues sur disque à l'état (valeurs absentes ou invalides :
 * l'état courant est conservé). Ne gère PAS les préréglages audio custom (voir `load()`).
 */
/** « Ouvrir au lancement » du panneau Lot, gardé dans le WebView avant d'être un réglage d'encodage (vrai par défaut). */
function legacyRunAuto(): boolean {
  try { return typeof localStorage === "undefined" || localStorage.getItem("rencodex.renderView.autoOpen") !== "0"; } catch { return true; }
}

export function applyLoadedPrefs(s: PrefsState, p: LoadedPrefs): void {
  if (typeof p.crf === "number") s.crf = p.crf;
  if (p.preset) s.preset = p.preset;
  if (p.se_format && SEASON_EPISODE_FORMATS.some((f) => f.value === p.se_format))
    s.seasonEpisodeFormat = p.se_format as SeasonEpisodeFormat;
  if (p.ep_format && EPISODE_ONLY_FORMATS.some((f) => f.value === p.ep_format))
    s.episodeFormat = p.ep_format as EpisodeOnlyFormat;

  if (Array.isArray(p.tag_order)) {
    const saved = (p.tag_order as string[]).filter((id) =>
      DEFAULT_TAG_ORDER.includes(id as TagId),
    ) as TagId[];
    const missing = DEFAULT_TAG_ORDER.filter((id) => !saved.includes(id));
    s.tagOrder = [...saved, ...missing];
  }
  if (Array.isArray(p.disabled_tags)) {
    const valid = (p.disabled_tags as string[]).filter((id) =>
      DEFAULT_TAG_ORDER.includes(id as TagId),
    );
    s.disabledTags = new Set(valid as TagId[]);
  }
  if (p.resolution_case === "upper" || p.resolution_case === "lower")
    s.resolutionCase = p.resolution_case;
  if (["original", "upper", "lower", "title", "title_small"].includes(p.title_case ?? ""))
    s.titleCase = p.title_case as TitleCaseMode;
  if (isTitleSource(p.title_source)) s.titleSource = p.title_source as TitleSource;
  if (typeof p.tmdb_id_in_name === "boolean") s.tmdbIdInName = p.tmdb_id_in_name;
  if (typeof p.tmdb_year_fallback === "boolean") s.tmdbYearFallback = p.tmdb_year_fallback;
  if (["H265", "H.265", "HEVC"].includes(p.codec_format ?? ""))
    s.codecFormat = p.codec_format as CodecFormat;
  if (["original", "upper", "lower"].includes(p.source_case ?? ""))
    s.sourceCase = p.source_case as SourceCase;
  if (p.year_format === "parentheses" || p.year_format === "plain" || p.year_format === "brackets")
    s.yearFormat = p.year_format;
  else if (typeof p.year_parentheses === "boolean")
    s.yearFormat = p.year_parentheses ? "parentheses" : "plain";
  if (["WEB-DL", "WEBDL", "Web-DL"].includes(p.web_source_format ?? ""))
    s.webSourceFormat = p.web_source_format as WebSourceFormat;
  if (["DCP", "dcp", "DCPRip", "DCP-Rip"].includes(p.dcp_source_format ?? ""))
    s.dcpSourceFormat = p.dcp_source_format as DcpSourceFormat;
  if ([" ", ".", "_", "-"].includes(p.tag_separator ?? ""))
    s.tagSeparator = p.tag_separator as TagSeparator;
  if (["original", "upper", "lower", "hidden"].includes(p.provider_case ?? ""))
    s.providerCase = p.provider_case as ProviderCase;
  if (typeof p.team === "string") s.team = p.team;
  if (typeof p.keep_japanese_ver === "boolean") s.keepJapaneseVer = p.keep_japanese_ver;
  if (typeof p.strip_accents === "boolean") s.stripAccents = p.strip_accents;
  if (p.bit_depth_format === "10bit" || p.bit_depth_format === "10-bit" || p.bit_depth_format === "10Bit")
    s.bitDepthFormat = p.bit_depth_format;
  if (p.audio_codec_style === "codec" || p.audio_codec_style === "dolby") s.audioCodecStyle = p.audio_codec_style;
  if (typeof p.preserve_dv === "boolean") s.preserveDv = p.preserve_dv;
  if ((OUTPUT_EXISTS_POLICIES as readonly string[]).includes(p.on_output_exists ?? ""))
    s.onOutputExists = p.on_output_exists as OutputExistsPolicy;
  if (
    Array.isArray(p.lang_order) &&
    (p.lang_order as string[]).every((c) => typeof c === "string" && c.length > 0)
  )
    s.langOrder = p.lang_order as string[];
  if (Array.isArray(p.default_audio_langs) && (p.default_audio_langs as string[]).length > 0)
    s.defaultAudioLangs = p.default_audio_langs as string[];
  if (Array.isArray(p.default_sub_langs))
    s.defaultSubLangs = p.default_sub_langs as string[];
  if (typeof p.keep_unmatched_subs === "boolean") s.keepUnmatchedSubs = p.keep_unmatched_subs;
  if (typeof p.default_sub_lang === "string")
    s.defaultSubLang = p.default_sub_lang;
  // Ancienne config sans le champ → réglage d'usine (désactivé : comportement inchangé).
  s.defaultAudio = sanitizeDefaultAudioRules(p.default_audio_rules);
  // Ancienne config sans mapping (ou mapping corrompu) → mapping par défaut,
  // ce qui reproduit exactement l'ancien comportement des tags.
  s.langTagMapping = sanitizeLangTagMapping(p.lang_tag_mapping);
  pushLangTagMapping(s.langTagMapping);
  if (p.naming_templates && typeof p.naming_templates === "object") {
    const next: NamingTemplate = { ...DEFAULT_TEMPLATES };
    for (const kind of ["movie", "series", "anime"] as MediaKind[]) {
      const v = p.naming_templates[kind];
      if (typeof v === "string" && v.trim().length > 0) next[kind] = v;
    }
    s.namingTemplates = next;
  }
  // L'ancien mode « Ordre des tags » n'existe plus : une config qui l'utilisait (use_template à false, ou config
  // antérieure aux gabarits mais avec un ordre des tags) est convertie une fois en gabarits donnant les mêmes noms.
  // Ensuite `use_template` est enregistré à true et la conversion ne se refait pas.
  if (p.use_template === false || (p.use_template === undefined && Array.isArray(p.tag_order))) {
    s.namingTemplates = templatesFromTagOrder(s.tagOrder, s.disabledTags, s.tmdbIdInName);
  }
  s.useTemplate = true;
  if (p.video_mode === "encode" || p.video_mode === "copy")
    s.videoMode = p.video_mode;
  s.videoCodec = normalizeVideoCodec(p.video_codec);

  if (p.audio_codec_rules && typeof p.audio_codec_rules === "object") {
    const validActions = new Set(["copy", "reencode"]);
    const validCodecs  = new Set(["aac", "ac3", "opus"]);
    const sanitized: AudioCodecRules = {};
    for (const [k, v] of Object.entries(p.audio_codec_rules)) {
      if (validActions.has(v.action) && validCodecs.has(v.targetCodec)) {
        sanitized[k] = {
          action:      v.action as "copy" | "reencode",
          targetCodec: v.targetCodec as AudioCodec,
        };
      }
    }
    if (Object.keys(sanitized).length > 0) s.audioCodecRules = sanitized;
  }

  if (p.subtitle_codec_rules && typeof p.subtitle_codec_rules === "object") {
    const validActions = new Set(["copy", "convert"]);
    const validCodecs  = new Set(["srt", "ass", "mov_text"]);
    const sanitized: SubtitleCodecRules = {};
    for (const [k, v] of Object.entries(p.subtitle_codec_rules as Record<string, { action: string; targetCodec: string }>)) {
      if (validActions.has(v.action) && validCodecs.has(v.targetCodec)) {
        sanitized[k] = {
          action:      v.action as "copy" | "convert",
          targetCodec: v.targetCodec as SubtitleTargetCodec,
        };
      }
    }
    if (Object.keys(sanitized).length > 0) s.subtitleCodecRules = sanitized;
  }

  if (typeof p.audio_bitrate === "number") s.audioBitrate = p.audio_bitrate;
  if (typeof p.spatial_aq === "boolean") s.spatialAq = p.spatial_aq;
  if (typeof p.temporal_aq === "boolean") s.temporalAq = p.temporal_aq;
  if (typeof p.aq_strength === "number") s.aqStrength = p.aq_strength;
  if (
    p.multipass === "disabled" ||
    p.multipass === "qres" ||
    p.multipass === "fullres"
  )
    s.multipass = p.multipass;
  if (p.container === "mkv" || p.container === "mp4") s.container = p.container;
  // Absent (config d'avant ce réglage) : le conteneur en vigueur devient le choix général.
  s.containerDefault = p.container_default === "mkv" || p.container_default === "mp4" ? p.container_default : s.container;
  // Absent (ancienne config) ou inconnu → comportement historique.
  s.titleMode  = sanitizeTitleMode(p.title_mode);
  s.encoderTag = sanitizeEncoderTag(p.encoder_tag);
  s.trackTitleMode = sanitizeTrackTitleMode(p.track_title_mode);
  s.chaptersMode   = sanitizeChaptersMode(p.chapters_mode);
  s.metadataMode    = sanitizeMetadataMode(p.metadata_mode);
  s.attachmentsMode = sanitizeAttachmentsMode(p.attachments_mode);
  s.verifyEnabled         = p.verify_enabled === true;
  s.verifyDurationTolSecs = sanitizeTolerance(p.verify_duration_tol_secs, DEFAULT_VERIFY_TOL_SECS);
  s.verifyDurationTolPct  = sanitizeTolerance(p.verify_duration_tol_pct, DEFAULT_VERIFY_TOL_PCT);
  s.verifyCheckOverrides  = sanitizeCheckOverrides(p.verify_check_overrides);
  s.sizeGuardMode         = needsSizeGuardUpgrade(p) ? DEFAULT_SIZE_GUARD_MODE : sanitizeSizeGuardMode(p.size_guard_mode);
  s.sourceAction          = sanitizeSourceAction(p.source_action);
  s.sourceMoveDir         = sanitizeSourceMoveDir(p.source_move_dir);
  s.librarySort           = sanitizeLibrarySortConfig(p.library_sort);
  // Absent (version d'avant) : la config actuelle devient le profil « Principal », inchangée.
  s.libraryProfiles       = sanitizeLibraryProfiles(p.library_profiles);
  s.qualityMetric         = sanitizeQualityMetric(p.quality_metric);
  s.qualityThresholdMode  = sanitizeQualityThresholdMode(p.quality_threshold_mode);
  s.qualityThreshold      = sanitizeQualityThreshold(p.quality_threshold);
  s.audioCheckEnabled     = p.audio_check_enabled === true;
  s.subtitleStyle         = sanitizeSubtitleStyle(p.subtitle_style);
  if (p.sub_extract_format === "srt" || p.sub_extract_format === "ass")
    s.subExtractFormat = p.sub_extract_format;
  if (p.sub_extract_naming === "source" || p.sub_extract_naming === "cleaned")
    s.subExtractNaming = p.sub_extract_naming;
  if (
    p.sub_extract_path_mode === "source" ||
    p.sub_extract_path_mode === "downloads" ||
    p.sub_extract_path_mode === "custom"
  )
    s.subExtractPathMode = p.sub_extract_path_mode;
  if (typeof p.sub_extract_custom_path === "string")
    s.subExtractCustomPath = p.sub_extract_custom_path;
  if (typeof p.show_extract_button === "boolean")
    s.showExtractButton = p.show_extract_button;
  if (typeof p.batch_summary_auto === "boolean")
    s.batchSummaryAuto = p.batch_summary_auto;
  // Ancienne préférence locale du panneau Lot (« Ouvrir au lancement », WebView seulement) : reprise une fois.
  if (typeof p.batch_run_auto === "boolean") s.batchRunAuto = p.batch_run_auto;
  else s.batchRunAuto = legacyRunAuto();
  if (typeof p.start_recap_auto === "boolean")
    s.startRecapAuto = p.start_recap_auto;
  if (typeof p.native_notify_file === "boolean")
    s.nativeNotifyFile = p.native_notify_file;
  if (typeof p.native_notify_batch === "boolean")
    s.nativeNotifyBatch = p.native_notify_batch;
  {
    // null/absent = jamais personnalisées → règles par défaut. Les règles « Type » de la v1
    // (`contentKind` : movie / series / anime) restent valides telles quelles.
    const rules = sanitizeAutoRules(p.auto_preset_rules) ?? defaultAutoRules();
    // Les anciens « profils par type » (mode séparé) rejoignent la liste unique sans changer
    // le préréglage obtenu ; l'interrupteur unique reprend l'ancien mode actif.
    const merged = migrateLegacyProfiles({
      rules,
      rulesEnabled: typeof p.auto_preset_enabled === "boolean" ? p.auto_preset_enabled : s.autoPresetEnabled,
      profiles: sanitizeContentProfiles(p.content_profiles) ?? {},
      profilesEnabled: p.content_profiles_enabled === true,
      profilesFirst: p.content_profiles_first !== false,
    });
    s.autoPresetRules = merged.rules;
    s.autoPresetEnabled = merged.enabled;
    s.autoFallbackPresetId = sanitizeAutoFallback(p.auto_preset_rules);
    // Absent (préférences d'avant la fonctionnalité) : règles d'exemple, interrupteur coupé.
    const tracks = readTrackRules(p.auto_preset_rules);
    s.autoTracksEnabled = tracks?.enabled ?? false;
    s.autoTrackRules = tracks?.rules ?? defaultTrackRules();
    // Sous-titres par défaut selon le type : absent → exemple, interrupteur coupé.
    s.defaultSubRules = readDefaultSubRules(p.auto_preset_rules) ?? defaultDefaultSubRules();
  }
}
