// reset.ts — remises à zéro des réglages (formats de nommage, retour au préréglage par défaut).
// Reçoit l'état en paramètre (voir prefsState.svelte.ts).

import { ESSENTIAL_OVERRIDES } from "../encoding/verifyLevels";
import { defaultLangTagMapping } from "../files/langTags";
import { DEFAULT_SUBTITLE_STYLE } from "../../subtitles/subtitleStyle";
import { DEFAULT_TAG_ORDER, DEFAULT_TEMPLATES, LANG_ORDER } from "../naming";
import { cloneDefaultAudioRules, defaultAudioRules as makeDefaultAudioRules } from "../encoding/defaultAudio";
import { DEFAULT_VERIFY_TOL_PCT, DEFAULT_VERIFY_TOL_SECS } from "../encoding/verify";
import { DEFAULT_SIZE_GUARD_MODE } from "../encoding/sizeGuard";
import { DEFAULT_QUALITY_METRIC, DEFAULT_QUALITY_THRESHOLD_MODE } from "../encoding/qualityMetric";
import { DEFAULT_SOURCE_ACTION, DEFAULT_SOURCE_MOVE_DIR } from "../encoding/sourceAction";
import { defaultLibrarySortConfig } from "../encoding/librarySort";
import { defaultLibraryProfiles } from "../encoding/libraryProfiles";
import {
  DEFAULT_ATTACHMENTS_MODE, DEFAULT_CHAPTERS_MODE, DEFAULT_ENCODER_TAG, DEFAULT_METADATA_MODE,
  DEFAULT_TITLE_MODE, DEFAULT_TRACK_TITLE_MODE,
} from "../encoding/outputMetadata";
import { defaultAutoRules } from "../encoding/autoPreset";
import { defaultTrackRules } from "../encoding/autoTracks";
import { defaultDefaultSubRules } from "../encoding/autoDefaultSub";
import type { EncodePreset, TagId } from "../types";
import { normalizeVideoCodec } from "../types";
import { BUILTIN_PRESETS, FACTORY_DEFAULT_PRESET_ID, SUB_RULES_DEFAULT } from "./builtinPresets";
import { persistActivePresetId } from "./persistence";
import { pushLangTagMapping } from "./serialization.svelte";
import type { PrefsState } from "./prefsState.svelte";

export function createResetMethods(
  s: PrefsState,
  io: {
    schedule: () => void;
    flush: () => Promise<boolean>;
    allEncodePresets: () => EncodePreset[];
  },
) {
  function resetFormatOptions() {
    s.resolutionCase      = "upper";
    s.titleCase           = "original";
    s.titleSource         = "file";
    s.tmdbIdInName        = false;
    s.tmdbYearFallback    = true;
    s.codecFormat         = "H265";
    s.sourceCase          = "original";
    s.yearFormat          = "parentheses";
    s.webSourceFormat     = "WEB-DL";
    s.dcpSourceFormat     = "DCP";
    s.tagSeparator        = " ";
    s.providerCase        = "original";
    s.seasonEpisodeFormat = "S01E01";
    s.episodeFormat       = "EP1180";
    s.stripAccents        = false;
    s.bitDepthFormat      = "10bit";
    s.audioCodecStyle     = "codec";
    io.schedule();
  }

  /**
   * Remet les réglages d'encodage, de nommage et de langues à leurs valeurs de départ.
   * - `factory = false` (défaut) : point de départ = préréglage marqué « par défaut »
   *   (personnalisable ; « Équilibré » tant qu'il n'a pas été changé) ;
   * - `factory = true` : point de départ = préréglage d'usine, quoi qu'ait fait l'utilisateur.
   */
  function resetToDefault(factory = false) {
    const factoryPreset = BUILTIN_PRESETS.find((p) => p.id === FACTORY_DEFAULT_PRESET_ID)!;
    const base: EncodePreset = factory
      ? factoryPreset
      : io.allEncodePresets().find((p) => p.id === s.defaultPresetId) ?? factoryPreset;

    s.crf                = base.crf;
    s.preset             = base.preset;
    s.videoMode          = base.videoMode;
    s.videoCodec         = normalizeVideoCodec(base.videoCodec);
    s.audioCodecRules    = { ...base.audioCodecRules };
    s.subtitleCodecRules = { ...SUB_RULES_DEFAULT };
    s.audioBitrate       = base.audioBitrate;
    s.spatialAq          = base.spatialAq;
    s.temporalAq         = base.temporalAq;
    s.aqStrength         = base.aqStrength;
    s.multipass          = base.multipass;
    s.containerDefault   = "mkv";
    s.container          = base.container ?? s.containerDefault;
    s.titleMode          = base.titleMode  ?? DEFAULT_TITLE_MODE;
    s.encoderTag         = base.encoderTag ?? DEFAULT_ENCODER_TAG;
    s.trackTitleMode     = base.trackTitleMode ?? DEFAULT_TRACK_TITLE_MODE;
    s.chaptersMode       = base.chaptersMode   ?? DEFAULT_CHAPTERS_MODE;
    s.metadataMode       = base.metadataMode    ?? DEFAULT_METADATA_MODE;
    s.attachmentsMode    = base.attachmentsMode ?? DEFAULT_ATTACHMENTS_MODE;
    s.verifyEnabled         = true;
    s.verifyDurationTolSecs = DEFAULT_VERIFY_TOL_SECS;
    s.verifyDurationTolPct  = DEFAULT_VERIFY_TOL_PCT;
    s.verifyCheckOverrides  = { ...ESSENTIAL_OVERRIDES };
    s.sizeGuardMode         = DEFAULT_SIZE_GUARD_MODE;
    s.sourceAction          = DEFAULT_SOURCE_ACTION;
    s.sourceMoveDir         = DEFAULT_SOURCE_MOVE_DIR;
    s.librarySort           = defaultLibrarySortConfig();
    s.libraryProfiles       = defaultLibraryProfiles();
    s.qualityMetric         = DEFAULT_QUALITY_METRIC;
    s.qualityThresholdMode  = DEFAULT_QUALITY_THRESHOLD_MODE;
    s.qualityThreshold      = 0;
    s.audioCheckEnabled     = false;
    s.subtitleStyle         = { ...DEFAULT_SUBTITLE_STYLE };

    s.seasonEpisodeFormat  = "S01E01";
    s.episodeFormat        = "EP1180";
    s.tagOrder             = [...DEFAULT_TAG_ORDER];
    s.disabledTags         = new Set<TagId>(["japver"]);
    s.team                 = "";
    s.keepJapaneseVer      = false;
    s.stripAccents         = false;
    s.bitDepthFormat       = "10bit";
    s.audioCodecStyle      = "codec";
    s.preserveDv           = false;
    s.onOutputExists       = "skip";
    s.subExtractFormat     = "srt";
    s.subExtractNaming     = "source";
    s.subExtractPathMode   = "source";
    s.subExtractCustomPath = "";
    s.showExtractButton    = true;
    s.batchSummaryAuto     = true;
    s.batchRunAuto         = true;
    s.startRecapAuto       = true;
    s.nativeNotifyFile     = true;
    s.nativeNotifyBatch    = true;
    s.autoPresetEnabled    = true;
    s.autoPresetRules      = defaultAutoRules();
    s.autoFallbackPresetId = null;
    s.autoTracksEnabled    = false;
    s.autoTrackRules       = defaultTrackRules();
    s.defaultSubRules      = defaultDefaultSubRules();
    s.resolutionCase       = "upper";
    s.titleCase            = "original";
    s.titleSource          = "file";
    s.tmdbIdInName         = false;
    s.tmdbYearFallback     = true;
    s.codecFormat          = "H265";
    s.sourceCase           = "original";
    s.yearFormat           = "parentheses";
    s.webSourceFormat      = "WEB-DL";
    s.dcpSourceFormat      = "DCP";
    s.tagSeparator         = " ";
    s.providerCase         = "original";
    s.activePresetId       = base.id;
    s.langOrder            = [...LANG_ORDER];
    s.defaultAudioLangs    = base.defaultAudioLangs ? [...base.defaultAudioLangs] : ["fre", "eng", "jpn"];
    s.defaultSubLangs      = base.defaultSubLangs ? [...base.defaultSubLangs] : ["fre"];
    s.keepUnmatchedSubs    = true;
    s.defaultSubLang       = base.defaultSubLang ?? "";
    s.defaultAudio         = base.defaultAudioRules ? cloneDefaultAudioRules(base.defaultAudioRules) : makeDefaultAudioRules();
    s.langTagMapping       = defaultLangTagMapping();
    pushLangTagMapping(s.langTagMapping);
    s.namingTemplates      = base.namingTemplates ? { ...base.namingTemplates } : { ...DEFAULT_TEMPLATES };
    s.useTemplate          = true;   // plus d'« Ordre des tags » : le nom vient toujours des gabarits
    persistActivePresetId(base.id);
    io.flush();
  }

  return { resetFormatOptions, resetToDefault };
}
