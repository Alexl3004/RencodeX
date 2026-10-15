import { invoke } from "@tauri-apps/api/core";
import type { VideoMode, OutputExistsPolicy, SizeGuardMode, SourceAction, QualityMetric, QualityThresholdMode, VerifyCheckId, VerifyCheckOverride, VerifyCheckOverrides } from "../types";
import { OUTPUT_EXISTS_POLICIES } from "../types";
import type {
  YearFormat,
  SeasonEpisodeFormat,
  EpisodeOnlyFormat,
  TagId,
  ResolutionCase,
  TitleCaseMode,
  CodecFormat,
  SourceCase,
  WebSourceFormat,
  TagSeparator,
  ProviderCase,
  AudioCodec,
  AudioCodecRules,
  MultipassMode,
  ContainerFormat,
  TitleMode,
  EncoderTagMode,
  TrackTitleMode,
  ChaptersMode,
  MetadataMode,
  AttachmentsMode,
  SubExtractFormat,
  SubExtractNaming,
  SubExtractPathMode,
  EncodePreset,
  AudioPreset,
  SubtitleCodecRules,
  SubtitleTargetCodec,
  MediaKind,
  NamingTemplate,
  LangTagMapping,
} from "../types";
import {
  defaultLangTagMapping,
  sanitizeLangTagMapping,
} from "../files/langTags";
import {
  DEFAULT_TAG_ORDER,
  DEFAULT_TEMPLATES,
  LANG_ORDER,
  SEASON_EPISODE_FORMATS,
  EPISODE_ONLY_FORMATS,
} from "../naming";
import {
  mergePresets,
  type ConflictStrategy,
  type MergeResult,
} from "./configTransfer";
import {
  defaultAudioRules as makeDefaultAudioRules,
  sanitizeDefaultAudioRules,
  cloneDefaultAudioRules,
  type DefaultAudioRules,
} from "../encoding/defaultAudio";
import { overlayPreset, type EncodeSettings } from "../encoding/filePreset";
import {
  DEFAULT_VERIFY_TOL_PCT,
  DEFAULT_VERIFY_TOL_SECS,
  sanitizeTolerance,
  sanitizeCheckOverrides,
  withCheckOverride,
} from "../encoding/verify";
import { DEFAULT_SIZE_GUARD_MODE, isSizeGuardMode, sanitizeSizeGuardMode } from "../encoding/sizeGuard";
import {
  DEFAULT_QUALITY_METRIC, sanitizeQualityMetric, isQualityMetric,
  DEFAULT_QUALITY_THRESHOLD_MODE, sanitizeQualityThresholdMode, isQualityThresholdMode, sanitizeQualityThreshold,
} from "../encoding/qualityMetric";
import {
  DEFAULT_SOURCE_ACTION, DEFAULT_SOURCE_MOVE_DIR,
  isSourceAction, sanitizeSourceAction, sanitizeSourceMoveDir,
} from "../encoding/sourceAction";
import {
  DEFAULT_CHAPTERS_MODE,
  DEFAULT_METADATA_MODE,
  DEFAULT_ATTACHMENTS_MODE,
  DEFAULT_ENCODER_TAG,
  DEFAULT_TITLE_MODE,
  DEFAULT_TRACK_TITLE_MODE,
  hasMetadataSettings,
  isChaptersMode,
  isMetadataMode,
  isAttachmentsMode,
  isEncoderTagMode,
  isTitleMode,
  isTrackTitleMode,
  sanitizeChaptersMode,
  sanitizeMetadataMode,
  sanitizeAttachmentsMode,
  sanitizeEncoderTag,
  sanitizeTitleMode,
  sanitizeTrackTitleMode,
} from "../encoding/outputMetadata";
import {
  defaultAutoRules,
  sanitizeAutoRules,
  type AutoPresetRule,
} from "../encoding/autoPreset";
import {
  pickPreset,
  sanitizeContentProfiles,
  profilesFromLegacyRules,
  stripLegacyKindRules,
  defaultContentProfiles,
  type ContentProfiles,
  type ProfileKey,
} from "../encoding/contentProfiles";

// ─── Persistance localStorage ─────────────────────────────────────────────────

const ACTIVE_PRESET_KEY   = "rencodeX:activePresetId";
const DEFAULT_PRESET_KEY  = "rencodeX:defaultEncodePresetId";
const AUDIO_PRESETS_KEY   = "rencodeX:audioPresets";
const ENCODE_PRESETS_KEY  = "rencodeX:encodePresets";

/** Préréglage d'origine utilisé si l'utilisateur n'a jamais personnalisé le défaut. */
export const FACTORY_DEFAULT_PRESET_ID = "balanced";

/** Valeur de `defaultSubLang` : aucune piste de sous-titres marquée « par défaut ». */
export const DEFAULT_SUB_NONE = "__none__";
/** @deprecated Supprimé — les prefs de nommage sont désormais gérées exclusivement par Tauri. */
const _LEGACY_RENAMING_KEY = "rencodeX:renaming";

// ─── Règles audio réutilisables ───────────────────────────────────────────────

/**
 * Tout copier sans réencodage — idéal pour une passe rapide ou une archive
 * lorsque tous les codecs sources sont déjà compatibles avec le conteneur cible.
 */
export const AUDIO_RULES_COPY_ALL: AudioCodecRules = {
  __default__: { action: "copy", targetCodec: "aac" },
};

/**
 * Mode intelligent : copie les codecs natifs (AAC, AC3, E-AC3, OPUS) et
 * réencode en AAC les formats lourds ou incompatibles (DTS, TrueHD, FLAC…).
 * C'est le comportement recommandé pour la majorité des fichiers.
 */
export const AUDIO_RULES_SMART: AudioCodecRules = {
  __default__: { action: "reencode", targetCodec: "aac" },
  aac:         { action: "copy",     targetCodec: "aac" },
  ac3:         { action: "copy",     targetCodec: "ac3" },
  eac3:        { action: "copy",     targetCodec: "ac3" },
  opus:        { action: "copy",     targetCodec: "opus" },
  dts:         { action: "reencode", targetCodec: "aac" },
  truehd:      { action: "reencode", targetCodec: "aac" },
  flac:        { action: "reencode", targetCodec: "aac" },
  mp3:         { action: "reencode", targetCodec: "aac" },
  vorbis:      { action: "reencode", targetCodec: "aac" },
  pcm_s16le:   { action: "reencode", targetCodec: "aac" },
  pcm_s24le:   { action: "reencode", targetCodec: "aac" },
};

/**
 * Tout réencoder en AAC — utile pour normaliser l'audio de fichiers hétérogènes
 * ou forcer une compatibilité maximale avec les lecteurs.
 */
export const AUDIO_RULES_REENCODE_ALL: AudioCodecRules = {
  __default__: { action: "reencode", targetCodec: "aac" },
  aac:         { action: "reencode", targetCodec: "aac" },
  ac3:         { action: "reencode", targetCodec: "aac" },
  eac3:        { action: "reencode", targetCodec: "aac" },
  opus:        { action: "reencode", targetCodec: "aac" },
  dts:         { action: "reencode", targetCodec: "aac" },
  truehd:      { action: "reencode", targetCodec: "aac" },
  flac:        { action: "reencode", targetCodec: "aac" },
  mp3:         { action: "reencode", targetCodec: "aac" },
  vorbis:      { action: "reencode", targetCodec: "aac" },
  pcm_s16le:   { action: "reencode", targetCodec: "aac" },
  pcm_s24le:   { action: "reencode", targetCodec: "aac" },
};

// ─── Préréglages d'encodage intégrés ─────────────────────────────────────────

export const BUILTIN_PRESETS: EncodePreset[] = [
  {
    id:              "fast",
    label:           "Rapide",
    crf:             30,
    preset:          "p3",
    videoMode:       "encode",
    audioCodecRules: AUDIO_RULES_COPY_ALL,   // tout copier = passe rapide
    audioBitrate:    192,
    spatialAq:       false,
    temporalAq:      false,
    aqStrength:      8,
    multipass:       "disabled",
  },
  {
    id:              "balanced",
    label:           "Équilibré",
    crf:             28,
    preset:          "p5",
    videoMode:       "encode",
    audioCodecRules: AUDIO_RULES_SMART,      // copie AAC/AC3, réencode DTS/FLAC
    audioBitrate:    192,
    spatialAq:       false,
    temporalAq:      false,
    aqStrength:      8,
    multipass:       "disabled",
  },
  {
    id:              "quality",
    label:           "Haute qualité",
    crf:             24,
    preset:          "p7",
    videoMode:       "encode",
    audioCodecRules: AUDIO_RULES_SMART,
    audioBitrate:    320,
    spatialAq:       true,
    temporalAq:      true,
    aqStrength:      8,
    multipass:       "qres",
  },
  {
    id:              "archive",
    label:           "Archive",
    crf:             20,
    preset:          "p7",
    videoMode:       "encode",
    audioCodecRules: AUDIO_RULES_COPY_ALL,   // archive = copie sans perte
    audioBitrate:    192,
    spatialAq:       true,
    temporalAq:      true,
    aqStrength:      8,
    multipass:       "fullres",
  },
  {
    id:              "remux",
    label:           "Copie / Remux",
    crf:             28,             // ignoré : videoMode = "copy"
    preset:          "p5",           // ignoré : videoMode = "copy"
    videoMode:       "copy",         // vidéo copiée telle quelle, sans réencodage
    audioCodecRules: AUDIO_RULES_COPY_ALL, // audio copié telle quelle
    audioBitrate:    192,
    spatialAq:       false,
    temporalAq:      false,
    aqStrength:      8,
    multipass:       "disabled",
    description:     "Ni la vidéo ni l'audio ne sont réencodés : n'est utile que pour changer de conteneur, retirer des pistes ou renommer en masse.",
  },
  {
    id:              "remux_audio",
    label:           "Vidéo copiée · audio réencodé",
    crf:             28,             // ignoré : videoMode = "copy"
    preset:          "p5",           // ignoré : videoMode = "copy"
    videoMode:       "copy",         // vidéo copiée telle quelle, sans réencodage
    audioCodecRules: AUDIO_RULES_REENCODE_ALL, // toutes les pistes audio réencodées en AAC
    audioBitrate:    192,
    spatialAq:       false,
    temporalAq:      false,
    aqStrength:      8,
    multipass:       "disabled",
    description:     "La vidéo est copiée sans perte, seul l'audio est réencodé en AAC (DTS, TrueHD, FLAC… → AAC 192k). Rapide, et idéal pour rendre l'audio compatible ou plus léger.",
  },
];

// ─── Préréglages audio intégrés (AudioPreset) ─────────────────────────────────

export const BUILTIN_AUDIO_PRESETS: AudioPreset[] = [
  {
    id:      "audio_copy_all",
    label:   "Tout copier",
    builtin: true,
    rules:   AUDIO_RULES_COPY_ALL,
  },
  {
    id:      "audio_smart",
    label:   "Intelligent",
    builtin: true,
    rules:   AUDIO_RULES_SMART,
  },
  {
    id:      "audio_reencode_all",
    label:   "Tout réencoder",
    builtin: true,
    rules:   AUDIO_RULES_REENCODE_ALL,
  },
];

// ─── Helpers de persistance préréglages audio ─────────────────────────────────

/** Ne garde que les entrées qui ressemblent à un AudioPreset custom valide (et les normalise). */
function sanitizeAudioPresets(parsed: unknown): AudioPreset[] {
  if (!Array.isArray(parsed)) return [];
  const out: AudioPreset[] = [];
  const seen = new Set<string>(BUILTIN_AUDIO_PRESETS.map((b) => b.id));
  for (const p of parsed) {
    if (
      !p ||
      typeof p.id !== "string" || !p.id || seen.has(p.id) ||
      typeof p.label !== "string" || !p.label.trim() ||
      !p.rules || typeof p.rules !== "object" || Array.isArray(p.rules)
    ) continue;
    seen.add(p.id);
    out.push({ id: p.id, label: p.label.trim(), builtin: false, rules: { ...p.rules } });
  }
  return out;
}

/**
 * Ancien stockage des presets audio custom (localStorage). Lu uniquement pour la
 * migration unique vers `encoding_prefs.json` (voir `load()`).
 */
function readLegacyAudioPresets(): AudioPreset[] {
  try {
    const raw = localStorage.getItem(AUDIO_PRESETS_KEY);
    if (!raw) return [];
    return sanitizeAudioPresets(JSON.parse(raw));
  } catch { return []; }
}

function removeLegacyAudioPresets(): void {
  try { localStorage.removeItem(AUDIO_PRESETS_KEY); } catch { /* storage indisponible */ }
}

// ─── Store préférences ────────────────────────────────────────────────────────

// ─── Helpers de persistance préréglages d'encodage custom ────────────────────

const VALID_MULTIPASS = new Set(["disabled", "qres", "fullres"]);

// ─── Personnalisation des préréglages intégrés ───────────────────────────────
// Les préréglages "intégrés" (par défaut) peuvent désormais être modifiés,
// dupliqués (→ nouveau préréglage perso) ou masqués ("supprimés") au même
// titre que les préréglages créés par l'utilisateur. Une modification est
// stockée comme un "patch" appliqué par-dessus la définition d'origine ; un
// masquage retire simplement l'id de la liste affichée. Rien n'altère jamais
// le tableau BUILTIN_PRESETS lui-même, ce qui permet de tout restaurer.

const BUILTIN_HIDDEN_KEY     = "rencodeX:hiddenBuiltinPresets";
const BUILTIN_OVERRIDES_KEY  = "rencodeX:builtinPresetOverrides";

/** Ne garde que les champs reconnus et valides d'un EncodePreset (patch partiel). */
function _sanitizePresetPatch(p: any): Partial<EncodePreset> {
  const out: Partial<EncodePreset> = {};
  if (!p || typeof p !== "object") return out;
  if (typeof p.label === "string" && p.label.trim()) out.label = p.label.trim().slice(0, 40);
  if (typeof p.crf === "number") out.crf = Math.min(51, Math.max(0, Math.round(p.crf)));
  if (typeof p.preset === "string") out.preset = p.preset;
  if (p.videoMode === "copy" || p.videoMode === "encode") out.videoMode = p.videoMode;
  if (p.audioCodecRules && typeof p.audioCodecRules === "object") out.audioCodecRules = { ...p.audioCodecRules };
  if (typeof p.audioBitrate === "number") out.audioBitrate = p.audioBitrate;
  if (typeof p.spatialAq === "boolean") out.spatialAq = p.spatialAq;
  if (typeof p.temporalAq === "boolean") out.temporalAq = p.temporalAq;
  if (typeof p.aqStrength === "number") out.aqStrength = p.aqStrength;
  if (VALID_MULTIPASS.has(p.multipass)) out.multipass = p.multipass;
  if (typeof p.preserveDv === "boolean") out.preserveDv = p.preserveDv;
  if (p.container === "mkv" || p.container === "mp4") out.container = p.container;
  if (isTitleMode(p.titleMode)) out.titleMode = p.titleMode;
  if (isEncoderTagMode(p.encoderTag)) out.encoderTag = p.encoderTag;
  if (isTrackTitleMode(p.trackTitleMode)) out.trackTitleMode = p.trackTitleMode;
  if (isChaptersMode(p.chaptersMode)) out.chaptersMode = p.chaptersMode;
  if (isMetadataMode(p.metadataMode)) out.metadataMode = p.metadataMode;
  if (isAttachmentsMode(p.attachmentsMode)) out.attachmentsMode = p.attachmentsMode;
  if (Array.isArray(p.defaultAudioLangs))
    out.defaultAudioLangs = p.defaultAudioLangs.filter((l: unknown) => typeof l === "string");
  if (Array.isArray(p.defaultSubLangs))
    out.defaultSubLangs = p.defaultSubLangs.filter((l: unknown) => typeof l === "string");
  if (typeof p.defaultSubLang === "string") out.defaultSubLang = p.defaultSubLang;
  if (p.defaultAudioRules && typeof p.defaultAudioRules === "object")
    out.defaultAudioRules = sanitizeDefaultAudioRules(p.defaultAudioRules);
  if (typeof p.useTemplate === "boolean") out.useTemplate = p.useTemplate;
  if (p.namingTemplates && typeof p.namingTemplates === "object") out.namingTemplates = { ...p.namingTemplates };
  if (typeof p.description === "string") out.description = p.description.slice(0, 160);
  if (isPresetIconKey(p.icon)) out.icon = p.icon;
  return out;
}

function loadHiddenBuiltinIds(): Set<string> {
  try {
    const raw = localStorage.getItem(BUILTIN_HIDDEN_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return new Set();
    return new Set(
      arr.filter((x): x is string => typeof x === "string" && BUILTIN_PRESETS.some((b) => b.id === x)),
    );
  } catch {
    return new Set();
  }
}

function saveHiddenBuiltinIds(ids: Set<string>): void {
  try {
    localStorage.setItem(BUILTIN_HIDDEN_KEY, JSON.stringify([...ids]));
  } catch { /* storage indisponible */ }
}

function loadBuiltinOverrides(): Record<string, Partial<EncodePreset>> {
  try {
    const raw = localStorage.getItem(BUILTIN_OVERRIDES_KEY);
    if (!raw) return {};
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== "object") return {};
    const out: Record<string, Partial<EncodePreset>> = {};
    for (const b of BUILTIN_PRESETS) {
      if (obj[b.id]) out[b.id] = _sanitizePresetPatch(obj[b.id]);
    }
    return out;
  } catch {
    return {};
  }
}

function saveBuiltinOverrides(overrides: Record<string, Partial<EncodePreset>>): void {
  try {
    localStorage.setItem(BUILTIN_OVERRIDES_KEY, JSON.stringify(overrides));
  } catch { /* storage indisponible */ }
}

/** Clé d'icône de préréglage (voir presetIcons.ts) : simple slug ; une clé inconnue est ignorée à l'affichage. */
function isPresetIconKey(v: unknown): v is string {
  return typeof v === "string" && /^[a-z0-9-]{1,24}$/.test(v);
}

/** Ne garde que les entrées qui ressemblent à un EncodePreset valide (et les normalise). */
function sanitizeEncodePresets(parsed: unknown): EncodePreset[] {
  if (!Array.isArray(parsed)) return [];
  const out: EncodePreset[] = [];
  const seen = new Set<string>(BUILTIN_PRESETS.map((b) => b.id));
  for (const p of parsed) {
    if (
      !p ||
      typeof p.id !== "string" || !p.id || p.id === "custom" || seen.has(p.id) ||
      typeof p.label !== "string" || !p.label.trim() ||
      typeof p.crf !== "number" ||
      typeof p.preset !== "string"
    ) continue;
    seen.add(p.id);
    out.push({
      id:              p.id,
      label:           p.label.trim().slice(0, 40),
      crf:             Math.min(51, Math.max(0, Math.round(p.crf))),
      preset:          p.preset,
      videoMode:       p.videoMode === "copy" ? "copy" : "encode",
      audioCodecRules: p.audioCodecRules && typeof p.audioCodecRules === "object"
                         ? { ...p.audioCodecRules }
                         : { ...AUDIO_RULES_SMART },
      audioBitrate:    typeof p.audioBitrate === "number" ? p.audioBitrate : 192,
      spatialAq:       !!p.spatialAq,
      temporalAq:      !!p.temporalAq,
      aqStrength:      typeof p.aqStrength === "number" ? p.aqStrength : 8,
      multipass:       VALID_MULTIPASS.has(p.multipass) ? p.multipass : "disabled",
      preserveDv:      typeof p.preserveDv === "boolean" ? p.preserveDv : undefined,
      container:       p.container === "mp4" || p.container === "mkv" ? p.container : undefined,
      titleMode:       isTitleMode(p.titleMode) ? p.titleMode : undefined,
      encoderTag:      isEncoderTagMode(p.encoderTag) ? p.encoderTag : undefined,
      trackTitleMode:  isTrackTitleMode(p.trackTitleMode) ? p.trackTitleMode : undefined,
      chaptersMode:    isChaptersMode(p.chaptersMode) ? p.chaptersMode : undefined,
      metadataMode:    isMetadataMode(p.metadataMode) ? p.metadataMode : undefined,
      attachmentsMode: isAttachmentsMode(p.attachmentsMode) ? p.attachmentsMode : undefined,
      defaultAudioLangs: Array.isArray(p.defaultAudioLangs)
        ? p.defaultAudioLangs.filter((l: unknown) => typeof l === "string")
        : undefined,
      defaultSubLangs: Array.isArray(p.defaultSubLangs)
        ? p.defaultSubLangs.filter((l: unknown) => typeof l === "string")
        : undefined,
      defaultSubLang:  typeof p.defaultSubLang === "string" ? p.defaultSubLang : undefined,
      defaultAudioRules: p.defaultAudioRules && typeof p.defaultAudioRules === "object"
        ? sanitizeDefaultAudioRules(p.defaultAudioRules)
        : undefined,
      useTemplate:     typeof p.useTemplate === "boolean" ? p.useTemplate : undefined,
      namingTemplates: p.namingTemplates && typeof p.namingTemplates === "object"
        ? { ...p.namingTemplates }
        : undefined,
      description:     typeof p.description === "string" ? p.description.slice(0, 160) : undefined,
      icon:            isPresetIconKey(p.icon) ? p.icon : undefined,
    });
  }
  return out;
}

function loadCustomEncodePresets(): EncodePreset[] {
  try {
    const raw = localStorage.getItem(ENCODE_PRESETS_KEY);
    if (!raw) return [];
    return sanitizeEncodePresets(JSON.parse(raw));
  } catch { return []; }
}

function saveCustomEncodePresets(presets: EncodePreset[]): void {
  try {
    localStorage.setItem(ENCODE_PRESETS_KEY, JSON.stringify(presets));
  } catch { /* storage indisponible */ }
}

/** Lit le préréglage marqué comme "par défaut" (point de départ des nouvelles sessions et de la réinitialisation). */
function _readDefaultPresetId(): string {
  if (typeof localStorage === "undefined") return FACTORY_DEFAULT_PRESET_ID;
  try {
    const v = localStorage.getItem(DEFAULT_PRESET_KEY);
    if (!v) return FACTORY_DEFAULT_PRESET_ID;
    const known =
      (BUILTIN_PRESETS.some((p) => p.id === v) && !loadHiddenBuiltinIds().has(v)) ||
      loadCustomEncodePresets().some((p) => p.id === v);
    return known ? v : FACTORY_DEFAULT_PRESET_ID;
  } catch {
    return FACTORY_DEFAULT_PRESET_ID;
  }
}

function _readActivePreset(fallbackId: string): string | null {
  if (typeof localStorage === "undefined") return fallbackId;
  try {
    const v = localStorage.getItem(ACTIVE_PRESET_KEY);
    if (v === null) return fallbackId;
    if (v === "custom") return null;
    const known =
      (BUILTIN_PRESETS.some((p) => p.id === v) && !loadHiddenBuiltinIds().has(v)) ||
      loadCustomEncodePresets().some((p) => p.id === v);
    return known ? v : null;
  } catch {
    return fallbackId;
  }
}

let _uidCounter = 0;
/** Identifiant court, unique dans la session (évite les collisions `Date.now()` lors d'un import en rafale). */
function _uid(): string {
  return `${Date.now().toString(36)}${(_uidCounter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

function createPrefsStore() {
  // Encodage
  let crf    = $state(28);
  let preset = $state("p5");

  // Préréglage utilisé comme point de départ (nouvelle session, bouton « Réinitialiser »).
  // Personnalisable par l'utilisateur ; "balanced" ("Équilibré") par défaut d'origine.
  const _initialDefaultPresetId = _readDefaultPresetId();
  let defaultPresetId = $state<string>(_initialDefaultPresetId);

  // Personnalisation des préréglages intégrés : ids masqués ("supprimés") et
  // patchs appliqués ("modifiés"). Les préréglages créés (customPresets) et les
  // préréglages intégrés partagent ainsi les mêmes actions (modifier, dupliquer,
  // supprimer, définir par défaut).
  let hiddenBuiltinIds = $state<Set<string>>(loadHiddenBuiltinIds());
  let builtinOverrides = $state<Record<string, Partial<EncodePreset>>>(loadBuiltinOverrides());

  // Préréglage actif (null = paramètres personnalisés)
  // Valeur stockée : absente = jamais choisi (utilise le préréglage par défaut ci-dessus),
  // "custom" = paramètres avancés, sinon id d'un préréglage intégré.
  let activePresetId = $state<string | null>(_readActivePreset(_initialDefaultPresetId));

  // Nommage
  let seasonEpisodeFormat = $state<SeasonEpisodeFormat>("S01E01");
  // Format des épisodes SANS saison détectée (ex: "One Piece EP1180").
  // Indépendant de seasonEpisodeFormat ci-dessus.
  let episodeFormat       = $state<EpisodeOnlyFormat>("EP1180");
  let tagOrder            = $state<TagId[]>([...DEFAULT_TAG_ORDER]);
  let disabledTags        = $state<Set<TagId>>(new Set());
  let resolutionCase      = $state<ResolutionCase>("upper");
  let titleCase           = $state<TitleCaseMode>("original");
  let codecFormat         = $state<CodecFormat>("H265");
  let sourceCase          = $state<SourceCase>("original");
  let yearFormat          = $state<YearFormat>("parentheses");
  let webSourceFormat     = $state<WebSourceFormat>("WEB-DL");
  let tagSeparator        = $state<TagSeparator>(" ");
  let providerCase        = $state<ProviderCase>("original");
  let team                = $state("");
  let keepJapaneseVer     = $state<boolean>(false);
  let preserveDv          = $state<boolean>(false);
  // Sortie déjà existante : ignorer (défaut) | écraser | numéroter « nom (1).mkv ».
  let onOutputExists      = $state<OutputExistsPolicy>("skip");
  let langOrder           = $state<string[]>([...LANG_ORDER]);
  let defaultAudioLangs   = $state<string[]>(["fre", "eng", "jpn"]);
  let defaultSubLangs     = $state<string[]>(["fre"]);
  // Piste de sous-titres marquée « par défaut » dans la sortie : "" = inchangé, "__none__" = aucune, ou code langue
  let defaultSubLang      = $state<string>("");
  // Piste audio marquée « par défaut » dans la sortie, selon le type de contenu (film / série / animé)
  let defaultAudio        = $state<DefaultAudioRules>(makeDefaultAudioRules());
  // Tags de langue personnalisables (VF/VFQ/VOSTFR/MULTI…) : règles + alias de région
  let langTagMapping      = $state<LangTagMapping>(defaultLangTagMapping());

  // Template de nommage libre (remplace tagOrder/disabledTags quand activé)
  let namingTemplates     = $state<NamingTemplate>({ ...DEFAULT_TEMPLATES });
  let useTemplate         = $state<boolean>(false);

  // Audio / vidéo
  let videoMode       = $state<VideoMode>("encode");
  let audioCodecRules = $state<AudioCodecRules>({ ...AUDIO_RULES_SMART });

  // ─── Règles sous-titres : copie pour les codecs texte natifs, conversion sinon ──
  // mov_text (MP4) → subrip/SRT car non supporté dans MKV
  // hdmv_pgs_subtitle / dvd_subtitle → image-based, ne peuvent pas être convertis
  const SUB_RULES_DEFAULT: SubtitleCodecRules = {
    subrip:              { action: "copy",    targetCodec: "srt"      },
    ass:                 { action: "copy",    targetCodec: "ass"      },
    ssa:                 { action: "copy",    targetCodec: "ass"      },
    webvtt:              { action: "copy",    targetCodec: "srt"      },
    mov_text:            { action: "convert", targetCodec: "srt"      },
    hdmv_pgs_subtitle:   { action: "copy",    targetCodec: "srt"      },
    dvd_subtitle:        { action: "copy",    targetCodec: "srt"      },
    __default__:         { action: "copy",    targetCodec: "srt"      },
  };
  let subtitleCodecRules = $state<SubtitleCodecRules>({ ...SUB_RULES_DEFAULT });
  let audioBitrate    = $state(192);
  let spatialAq       = $state(false);
  let temporalAq      = $state(false);
  let aqStrength      = $state(8);
  let multipass       = $state<MultipassMode>("disabled");
  let container       = $state<ContainerFormat>("mkv");
  // Métadonnées de sortie (Encodage › Conteneur). Défauts = comportement historique.
  let titleMode       = $state<TitleMode>(DEFAULT_TITLE_MODE);
  let encoderTag      = $state<EncoderTagMode>(DEFAULT_ENCODER_TAG);
  let trackTitleMode  = $state<TrackTitleMode>(DEFAULT_TRACK_TITLE_MODE);
  let chaptersMode    = $state<ChaptersMode>(DEFAULT_CHAPTERS_MODE);
  let metadataMode    = $state<MetadataMode>(DEFAULT_METADATA_MODE);
  let attachmentsMode = $state<AttachmentsMode>(DEFAULT_ATTACHMENTS_MODE);

  // Vérification post-encodage (globale, hors préréglages). Désactivée par défaut = comportement historique.
  let verifyEnabled          = $state(false);
  let verifyDurationTolSecs  = $state(DEFAULT_VERIFY_TOL_SECS);
  let verifyDurationTolPct   = $state(DEFAULT_VERIFY_TOL_PCT);
  // Réglage par critère (ignorer / avertissement / échec). Vide = comportement d'origine.
  let verifyCheckOverrides   = $state<VerifyCheckOverrides>({});
  // Garde-fou « sortie ≥ source » (global, hors préréglages). "off" = comportement historique.
  let sizeGuardMode          = $state<SizeGuardMode>(DEFAULT_SIZE_GUARD_MODE);
  // Action sur la SOURCE après vérification OK (globale, hors préréglages). "keep" = comportement historique.
  let sourceAction           = $state<SourceAction>(DEFAULT_SOURCE_ACTION);
  let sourceMoveDir          = $state(DEFAULT_SOURCE_MOVE_DIR);
  // Score de qualité (VMAF / SSIM) après encodage (global, hors préréglages). "none" = comportement historique.
  let qualityMetric          = $state<QualityMetric>(DEFAULT_QUALITY_METRIC);
  // Seuil sur le score (global, hors préréglages). "off" = le score n'est qu'affiché ; 0 = seuil par défaut de la métrique.
  let qualityThresholdMode   = $state<QualityThresholdMode>(DEFAULT_QUALITY_THRESHOLD_MODE);
  let qualityThreshold       = $state(0);
  // Contrôle du volume audio de sortie (muette, écrêtage). Désactivé par défaut : décode tout l'audio.
  let audioCheckEnabled      = $state(false);

  // Préréglages d'encodage créés par l'utilisateur (localStorage)
  let customPresets = $state<EncodePreset[]>(
    typeof localStorage !== "undefined" ? loadCustomEncodePresets() : [],
  );

  // Préréglages audio custom — stockés côté backend (encoding_prefs.json).
  // `audioPresetsReady` reste faux tant que `load()` n'a pas lu (ou migré) la
  // valeur du backend : d'ici là on envoie `null` pour ne rien écraser.
  let customAudioPresets = $state<AudioPreset[]>([]);
  let audioPresetsReady = false;

  // Extraction sous-titres
  let subExtractFormat     = $state<SubExtractFormat>("srt");
  let subExtractNaming     = $state<SubExtractNaming>("source");
  let subExtractPathMode   = $state<SubExtractPathMode>("source");
  let subExtractCustomPath = $state<string>("");
  let showExtractButton    = $state(true);
  // Synthèse de fin de lot : s'ouvre seule (lots de plusieurs fichiers) ou seulement à la demande.
  let batchSummaryAuto     = $state(true);

  // Règles automatiques de préréglage (attribuées à l'ajout d'un fichier)
  let autoPresetEnabled    = $state(true);
  let autoPresetRules      = $state<AutoPresetRule[]>(defaultAutoRules());
  // Profils par type de contenu (film / série / animé) : mécanisme séparé des règles source ci-dessus.
  let contentProfilesEnabled = $state(false);
  let contentProfilesFirst   = $state(true);
  let contentProfiles        = $state<ContentProfiles>(defaultContentProfiles());

  // ─── Timer de debounce ───────────────────────────────────────────────────

  let _persistTimer: ReturnType<typeof setTimeout> | null = null;

  // ─── Snapshot / flush ────────────────────────────────────────────────────

  function snapshot() {
    return {
      crf,
      preset,
      se_format:               seasonEpisodeFormat,
      ep_format:               episodeFormat,
      tag_order:               tagOrder,
      disabled_tags:           [...disabledTags],
      resolution_case:         resolutionCase,
      title_case:              titleCase,
      codec_format:            codecFormat,
      source_case:             sourceCase,
      year_format:             yearFormat,
      web_source_format:       webSourceFormat,
      tag_separator:           tagSeparator,
      provider_case:           providerCase,
      team,
      keep_japanese_ver:       keepJapaneseVer,
      preserve_dv:             preserveDv,
      on_output_exists:        onOutputExists,
      lang_order:              langOrder,
      default_audio_langs:     defaultAudioLangs,
      default_sub_langs:       defaultSubLangs,
      default_sub_lang:        defaultSubLang,
      default_audio_rules:     defaultAudio,
      lang_tag_mapping:        langTagMapping,
      naming_templates:        namingTemplates,
      use_template:            useTemplate,
      video_mode:              videoMode,
      audio_codec_rules:       audioCodecRules,
      subtitle_codec_rules:    subtitleCodecRules,
      audio_bitrate:           audioBitrate,
      spatial_aq:              spatialAq,
      temporal_aq:             temporalAq,
      aq_strength:             aqStrength,
      multipass,
      container,
      title_mode:              titleMode,
      encoder_tag:             encoderTag,
      track_title_mode:        trackTitleMode,
      chapters_mode:           chaptersMode,
      metadata_mode:           metadataMode,
      attachments_mode:        attachmentsMode,
      verify_enabled:          verifyEnabled,
      verify_duration_tol_secs: verifyDurationTolSecs,
      verify_duration_tol_pct:  verifyDurationTolPct,
      verify_check_overrides:  $state.snapshot(verifyCheckOverrides),
      size_guard_mode:         sizeGuardMode,
      source_action:           sourceAction,
      source_move_dir:         sourceMoveDir,
      quality_metric:          qualityMetric,
      quality_threshold_mode:  qualityThresholdMode,
      quality_threshold:       qualityThreshold,
      audio_check_enabled:     audioCheckEnabled,
      sub_extract_format:      subExtractFormat,
      sub_extract_naming:      subExtractNaming,
      sub_extract_path_mode:   subExtractPathMode,
      sub_extract_custom_path: subExtractCustomPath,
      show_extract_button:     showExtractButton,
      batch_summary_auto:      batchSummaryAuto,
      auto_preset_enabled:     autoPresetEnabled,
      auto_preset_rules:       autoPresetRules.map((r) => ({ ...r })),
      content_profiles_enabled: contentProfilesEnabled,
      content_profiles_first:   contentProfilesFirst,
      content_profiles:         { ...contentProfiles },
      // null = pas encore migré/lu : le backend garde « jamais migré » (None).
      audio_presets: audioPresetsReady
        ? customAudioPresets.map((p) => ({ id: p.id, label: p.label, rules: { ...p.rules } }))
        : null,
    };
  }

  /** Écrit les préférences sur disque. Renvoie false en cas d'échec. */
  async function flush(): Promise<boolean> {
    if (_persistTimer) {
      clearTimeout(_persistTimer);
      _persistTimer = null;
    }
    try {
      await invoke("save_encoding_prefs", { prefs: snapshot() });
      return true;
    } catch (e) {
      console.error(`Erreur sauvegarde préférences : ${e}`);
      return false;
    }
  }

  function schedule() {
    if (_persistTimer) clearTimeout(_persistTimer);
    _persistTimer = setTimeout(() => flush(), 300);
  }

  // ─── Chargement depuis Tauri ──────────────────────────────────────────────

  async function load() {
    // Migration : purger l'ancienne clé localStorage — source de vérité désormais exclusive : Tauri.
    try { localStorage.removeItem(_LEGACY_RENAMING_KEY); } catch { /* storage indisponible */ }

    try {
      const p = await invoke<{
        crf: number;
        preset: string;
        se_format: string;
        ep_format?: string;
        tag_order: string[];
        team: string;
        video_mode?: string;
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
        source_action?: string;
        source_move_dir?: string;
        quality_metric?: string;
        quality_threshold_mode?: string;
        quality_threshold?: number;
        audio_check_enabled?: boolean;
        sub_extract_format?: string;
        sub_extract_naming?: string;
        sub_extract_path_mode?: string;
        sub_extract_custom_path?: string;
        show_extract_button?: boolean;
        batch_summary_auto?: boolean;
        auto_preset_enabled?: boolean;
        auto_preset_rules?: unknown;
        content_profiles_enabled?: boolean;
        content_profiles_first?: boolean;
        content_profiles?: unknown;
        disabled_tags?: string[];
        resolution_case?: string;
        title_case?: string;
        codec_format?: string;
        source_case?: string;
        year_format?: string;
        year_parentheses?: boolean;
        web_source_format?: string;
        tag_separator?: string;
        provider_case?: string;
        keep_japanese_ver?: boolean;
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
      }>("load_encoding_prefs");

      if (typeof p.crf === "number") crf = p.crf;
      if (p.preset) preset = p.preset;
      if (p.se_format && SEASON_EPISODE_FORMATS.some((f) => f.value === p.se_format))
        seasonEpisodeFormat = p.se_format as SeasonEpisodeFormat;
      if (p.ep_format && EPISODE_ONLY_FORMATS.some((f) => f.value === p.ep_format))
        episodeFormat = p.ep_format as EpisodeOnlyFormat;

      if (Array.isArray(p.tag_order)) {
        const saved = (p.tag_order as string[]).filter((id) =>
          DEFAULT_TAG_ORDER.includes(id as TagId),
        ) as TagId[];
        const missing = DEFAULT_TAG_ORDER.filter((id) => !saved.includes(id));
        tagOrder = [...saved, ...missing];
      }
      if (Array.isArray(p.disabled_tags)) {
        const valid = (p.disabled_tags as string[]).filter((id) =>
          DEFAULT_TAG_ORDER.includes(id as TagId),
        );
        disabledTags = new Set(valid as TagId[]);
      }
      if (p.resolution_case === "upper" || p.resolution_case === "lower")
        resolutionCase = p.resolution_case;
      if (["original", "upper", "lower", "title"].includes(p.title_case ?? ""))
        titleCase = p.title_case as TitleCaseMode;
      if (["H265", "H.265", "HEVC"].includes(p.codec_format ?? ""))
        codecFormat = p.codec_format as CodecFormat;
      if (["original", "upper", "lower"].includes(p.source_case ?? ""))
        sourceCase = p.source_case as SourceCase;
      if (p.year_format === "parentheses" || p.year_format === "plain")
        yearFormat = p.year_format;
      else if (typeof p.year_parentheses === "boolean")
        yearFormat = p.year_parentheses ? "parentheses" : "plain";
      if (["WEB-DL", "WEBDL", "Web-DL"].includes(p.web_source_format ?? ""))
        webSourceFormat = p.web_source_format as WebSourceFormat;
      if ([" ", ".", "_"].includes(p.tag_separator ?? ""))
        tagSeparator = p.tag_separator as TagSeparator;
      if (["original", "upper", "lower", "hidden"].includes(p.provider_case ?? ""))
        providerCase = p.provider_case as ProviderCase;
      if (typeof p.team === "string") team = p.team;
      if (typeof p.keep_japanese_ver === "boolean") keepJapaneseVer = p.keep_japanese_ver;
      if (typeof p.preserve_dv === "boolean") preserveDv = p.preserve_dv;
      if ((OUTPUT_EXISTS_POLICIES as readonly string[]).includes(p.on_output_exists ?? ""))
        onOutputExists = p.on_output_exists as OutputExistsPolicy;
      if (
        Array.isArray(p.lang_order) &&
        (p.lang_order as string[]).every((c) => typeof c === "string" && c.length > 0)
      )
        langOrder = p.lang_order as string[];
      if (Array.isArray(p.default_audio_langs) && (p.default_audio_langs as string[]).length > 0)
        defaultAudioLangs = p.default_audio_langs as string[];
      if (Array.isArray(p.default_sub_langs))
        defaultSubLangs = p.default_sub_langs as string[];
      if (typeof p.default_sub_lang === "string")
        defaultSubLang = p.default_sub_lang;
      // Ancienne config sans le champ → réglage d'usine (désactivé : comportement inchangé).
      defaultAudio = sanitizeDefaultAudioRules(p.default_audio_rules);
      // Ancienne config sans mapping (ou mapping corrompu) → mapping par défaut,
      // ce qui reproduit exactement l'ancien comportement des tags.
      langTagMapping = sanitizeLangTagMapping(p.lang_tag_mapping);
      _pushLangTagMapping();
      if (p.naming_templates && typeof p.naming_templates === "object") {
        const next: NamingTemplate = { ...DEFAULT_TEMPLATES };
        for (const kind of ["movie", "series", "anime"] as MediaKind[]) {
          const v = p.naming_templates[kind];
          if (typeof v === "string" && v.trim().length > 0) next[kind] = v;
        }
        namingTemplates = next;
      }
      if (typeof p.use_template === "boolean") useTemplate = p.use_template;
      if (p.video_mode === "encode" || p.video_mode === "copy")
        videoMode = p.video_mode;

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
        if (Object.keys(sanitized).length > 0) audioCodecRules = sanitized;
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
        if (Object.keys(sanitized).length > 0) subtitleCodecRules = sanitized;
      }

      if (typeof p.audio_bitrate === "number") audioBitrate = p.audio_bitrate;
      if (typeof p.spatial_aq === "boolean") spatialAq = p.spatial_aq;
      if (typeof p.temporal_aq === "boolean") temporalAq = p.temporal_aq;
      if (typeof p.aq_strength === "number") aqStrength = p.aq_strength;
      if (
        p.multipass === "disabled" ||
        p.multipass === "qres" ||
        p.multipass === "fullres"
      )
        multipass = p.multipass;
      if (p.container === "mkv" || p.container === "mp4") container = p.container;
      // Absent (ancienne config) ou inconnu → comportement historique.
      titleMode  = sanitizeTitleMode(p.title_mode);
      encoderTag = sanitizeEncoderTag(p.encoder_tag);
      trackTitleMode = sanitizeTrackTitleMode(p.track_title_mode);
      chaptersMode   = sanitizeChaptersMode(p.chapters_mode);
      metadataMode    = sanitizeMetadataMode(p.metadata_mode);
      attachmentsMode = sanitizeAttachmentsMode(p.attachments_mode);
      verifyEnabled         = p.verify_enabled === true;
      verifyDurationTolSecs = sanitizeTolerance(p.verify_duration_tol_secs, DEFAULT_VERIFY_TOL_SECS);
      verifyDurationTolPct  = sanitizeTolerance(p.verify_duration_tol_pct, DEFAULT_VERIFY_TOL_PCT);
      verifyCheckOverrides  = sanitizeCheckOverrides(p.verify_check_overrides);
      sizeGuardMode         = sanitizeSizeGuardMode(p.size_guard_mode);
      sourceAction          = sanitizeSourceAction(p.source_action);
      sourceMoveDir         = sanitizeSourceMoveDir(p.source_move_dir);
      qualityMetric         = sanitizeQualityMetric(p.quality_metric);
      qualityThresholdMode  = sanitizeQualityThresholdMode(p.quality_threshold_mode);
      qualityThreshold      = sanitizeQualityThreshold(p.quality_threshold);
      audioCheckEnabled     = p.audio_check_enabled === true;
      if (p.sub_extract_format === "srt" || p.sub_extract_format === "ass")
        subExtractFormat = p.sub_extract_format;
      if (p.sub_extract_naming === "source" || p.sub_extract_naming === "cleaned")
        subExtractNaming = p.sub_extract_naming;
      if (
        p.sub_extract_path_mode === "source" ||
        p.sub_extract_path_mode === "downloads" ||
        p.sub_extract_path_mode === "custom"
      )
        subExtractPathMode = p.sub_extract_path_mode;
      if (typeof p.sub_extract_custom_path === "string")
        subExtractCustomPath = p.sub_extract_custom_path;
      if (typeof p.show_extract_button === "boolean")
        showExtractButton = p.show_extract_button;
      if (typeof p.batch_summary_auto === "boolean")
        batchSummaryAuto = p.batch_summary_auto;
      if (typeof p.auto_preset_enabled === "boolean")
        autoPresetEnabled = p.auto_preset_enabled;
      {
        // null/absent = jamais personnalisées → règles par défaut
        const rules = sanitizeAutoRules(stripLegacyKindRules(p.auto_preset_rules));
        autoPresetRules = rules ?? defaultAutoRules();
      }
      if (typeof p.content_profiles_enabled === "boolean")
        contentProfilesEnabled = p.content_profiles_enabled;
      if (typeof p.content_profiles_first === "boolean")
        contentProfilesFirst = p.content_profiles_first;
      // null/absent = jamais personnalisés → migration éventuelle depuis les règles « type » de la v1.
      contentProfiles = sanitizeContentProfiles(p.content_profiles) ?? profilesFromLegacyRules(p.auto_preset_rules);
      // Un seul mode d'attribution à la fois (ancienne config avec les deux actifs : l'ancienne priorité décide).
      if (autoPresetEnabled && contentProfilesEnabled) {
        if (contentProfilesFirst) autoPresetEnabled = false; else contentProfilesEnabled = false;
      }

      // Presets audio custom : source de vérité = backend.
      if (Array.isArray(p.audio_presets)) {
        customAudioPresets = sanitizeAudioPresets(p.audio_presets);
        audioPresetsReady = true;
        removeLegacyAudioPresets(); // reliquat éventuel d'une ancienne version
      } else {
        // Migration unique : le backend ne les connaît pas encore (null/absent).
        // On reprend ceux du localStorage, on les écrit sur disque, et on ne
        // supprime l'ancienne clé qu'une fois l'écriture confirmée.
        customAudioPresets = readLegacyAudioPresets();
        audioPresetsReady = true;
        if (await flush()) removeLegacyAudioPresets();
      }
    } catch (e) {
      console.error(`Erreur chargement préférences : ${e}`);
    }
  }

  // ─── Préréglages d'encodage ───────────────────────────────────────────────

  function _markCustom() {
    activePresetId = null;
    try { localStorage.setItem(ACTIVE_PRESET_KEY, "custom"); } catch { /* */ }
  }

  /** Préréglages intégrés effectifs : masqués retirés, patchs de modification appliqués. */
  function effectiveBuiltinPresets(): EncodePreset[] {
    return BUILTIN_PRESETS.filter((b) => !hiddenBuiltinIds.has(b.id)).map((b) =>
      builtinOverrides[b.id] ? { ...b, ...builtinOverrides[b.id] } : b,
    );
  }

  /** Tous les préréglages d'encodage (intégrés + créés par l'utilisateur). */
  function allEncodePresets(): EncodePreset[] {
    return [...effectiveBuiltinPresets(), ...customPresets];
  }

  /** Premier préréglage disponible, utilisé comme filet de sécurité si le défaut d'origine est masqué. */
  function _firstAvailablePresetId(): string {
    const eff = effectiveBuiltinPresets();
    if (eff.length) return eff[0].id;
    if (customPresets.length) return customPresets[0].id;
    return FACTORY_DEFAULT_PRESET_ID;
  }

  /** Options additionnelles embarquées dans un préréglage lors de sa création/mise à jour. */
  interface PresetExtraOptions {
    includeContainer?: boolean;
    /** Titre + mention « encodeur » de la sortie (les deux vont ensemble). */
    includeMetadata?:  boolean;
    includeLangs?:     boolean;
    includeNaming?:    boolean;
  }

  function _extraFields(opts?: PresetExtraOptions) {
    return {
      container:         opts?.includeContainer ? container : undefined,
      titleMode:         opts?.includeMetadata ? titleMode : undefined,
      encoderTag:        opts?.includeMetadata ? encoderTag : undefined,
      trackTitleMode:    opts?.includeMetadata ? trackTitleMode : undefined,
      chaptersMode:      opts?.includeMetadata ? chaptersMode : undefined,
      metadataMode:      opts?.includeMetadata ? metadataMode : undefined,
      attachmentsMode:   opts?.includeMetadata ? attachmentsMode : undefined,
      defaultAudioLangs: opts?.includeLangs ? [...defaultAudioLangs] : undefined,
      defaultSubLangs:   opts?.includeLangs ? [...defaultSubLangs] : undefined,
      defaultSubLang:    opts?.includeLangs ? defaultSubLang : undefined,
      defaultAudioRules: opts?.includeLangs ? cloneDefaultAudioRules(defaultAudio) : undefined,
      useTemplate:       opts?.includeNaming ? useTemplate : undefined,
      namingTemplates:   opts?.includeNaming ? { ...namingTemplates } : undefined,
    };
  }

  /** Crée un préréglage à partir des réglages actuels et l'active. */
  function saveEncodePreset(label: string, opts?: PresetExtraOptions): EncodePreset | null {
    const name = label.trim().slice(0, 40);
    if (!name) return null;
    const newPreset: EncodePreset = {
      id:              `enc_custom_${Date.now()}`,
      label:           name,
      crf,
      preset,
      videoMode,
      audioCodecRules: { ...audioCodecRules },
      audioBitrate,
      spatialAq,
      temporalAq,
      aqStrength,
      multipass,
      preserveDv,
      ..._extraFields(opts),
    };
    customPresets = [...customPresets, newPreset];
    saveCustomEncodePresets(customPresets);
    activePresetId = newPreset.id;
    try { localStorage.setItem(ACTIVE_PRESET_KEY, newPreset.id); } catch { /* */ }
    return newPreset;
  }

  /** Écrase un préréglage (intégré ou créé) avec les réglages actuels. */
  function overwriteEncodePreset(id: string, opts?: PresetExtraOptions) {
    const existing = allEncodePresets().find((p) => p.id === id);
    if (!existing) return;
    const resolvedOpts = opts ?? {
      includeContainer: existing.container !== undefined,
      includeMetadata: hasMetadataSettings(existing),
      includeLangs: existing.defaultAudioLangs !== undefined || existing.defaultSubLangs !== undefined || existing.defaultSubLang !== undefined || existing.defaultAudioRules !== undefined,
      includeNaming: existing.useTemplate !== undefined || existing.namingTemplates !== undefined,
    };
    const patch = {
      crf, preset, videoMode,
      audioCodecRules: { ...audioCodecRules },
      audioBitrate, spatialAq, temporalAq, aqStrength, multipass, preserveDv,
      ..._extraFields(resolvedOpts),
    };
    if (customPresets.some((p) => p.id === id)) {
      customPresets = customPresets.map((p) => (p.id === id ? { ...p, ...patch } : p));
      saveCustomEncodePresets(customPresets);
    } else if (BUILTIN_PRESETS.some((b) => b.id === id)) {
      builtinOverrides = { ...builtinOverrides, [id]: { ...(builtinOverrides[id] ?? {}), ...patch } };
      saveBuiltinOverrides(builtinOverrides);
    } else {
      return;
    }
    activePresetId = id;
    try { localStorage.setItem(ACTIVE_PRESET_KEY, id); } catch { /* */ }
  }

  /**
   * Restaure le marqueur « préréglage actif » (import de configuration).
   * `null` ou id inconnu → « personnalisé ». N'applique PAS les valeurs du préréglage :
   * elles viennent des réglages d'encodage importés en parallèle.
   */
  function restoreActivePreset(id: string | null) {
    if (id === null || !allEncodePresets().some((p) => p.id === id)) { _markCustom(); return; }
    activePresetId = id;
    try { localStorage.setItem(ACTIVE_PRESET_KEY, id); } catch { /* */ }
  }

  /** Renomme un préréglage (intégré ou créé). */
  function renameEncodePreset(id: string, newLabel: string) {
    const name = newLabel.trim().slice(0, 40);
    if (!name) return;
    if (customPresets.some((p) => p.id === id)) {
      customPresets = customPresets.map((p) => (p.id === id ? { ...p, label: name } : p));
      saveCustomEncodePresets(customPresets);
    } else if (BUILTIN_PRESETS.some((b) => b.id === id)) {
      builtinOverrides = { ...builtinOverrides, [id]: { ...(builtinOverrides[id] ?? {}), label: name } };
      saveBuiltinOverrides(builtinOverrides);
    }
  }

  /** Attribue (ou retire, `null`) l'icône d'un préréglage intégré ou créé. */
  function setEncodePresetIcon(id: string, icon: string | null) {
    const value = icon ?? undefined;
    if (customPresets.some((p) => p.id === id)) {
      customPresets = customPresets.map((p) => (p.id === id ? { ...p, icon: value } : p));
      saveCustomEncodePresets(customPresets);
    } else if (BUILTIN_PRESETS.some((b) => b.id === id)) {
      builtinOverrides = { ...builtinOverrides, [id]: { ...(builtinOverrides[id] ?? {}), icon: value } };
      saveBuiltinOverrides(builtinOverrides);
    }
  }

  /**
   * Supprime un préréglage. Un préréglage créé est retiré définitivement ; un
   * préréglage intégré est simplement masqué (récupérable via « Restaurer »).
   * S'il était actif, on garde les valeurs en mode avancé.
   */
  function deleteEncodePreset(id: string) {
    if (customPresets.some((p) => p.id === id)) {
      customPresets = customPresets.filter((p) => p.id !== id);
      saveCustomEncodePresets(customPresets);
    } else if (BUILTIN_PRESETS.some((b) => b.id === id)) {
      hiddenBuiltinIds = new Set(hiddenBuiltinIds).add(id);
      saveHiddenBuiltinIds(hiddenBuiltinIds);
      if (builtinOverrides[id]) {
        const next = { ...builtinOverrides };
        delete next[id];
        builtinOverrides = next;
        saveBuiltinOverrides(builtinOverrides);
      }
    } else {
      return;
    }
    if (activePresetId === id) _markCustom();
    if (defaultPresetId === id) resetDefaultPreset();
  }

  /** Duplique un préréglage (intégré ou créé) en un nouveau préréglage personnel indépendant. */
  function duplicateEncodePreset(id: string): EncodePreset | null {
    const src = allEncodePresets().find((p) => p.id === id);
    if (!src) return null;
    const dup: EncodePreset = {
      ...src,
      id:                `enc_custom_${Date.now()}`,
      label:             `${src.label} (copie)`.slice(0, 40),
      audioCodecRules:   { ...src.audioCodecRules },
      defaultAudioLangs: src.defaultAudioLangs ? [...src.defaultAudioLangs] : undefined,
      defaultSubLangs:   src.defaultSubLangs ? [...src.defaultSubLangs] : undefined,
      defaultAudioRules: src.defaultAudioRules ? cloneDefaultAudioRules(src.defaultAudioRules) : undefined,
      namingTemplates:   src.namingTemplates ? { ...src.namingTemplates } : undefined,
    };
    customPresets = [...customPresets, dup];
    saveCustomEncodePresets(customPresets);
    return dup;
  }

  /** Réaffiche et retire toute modification des préréglages intégrés masqués/modifiés. */
  function restoreBuiltinPresets() {
    hiddenBuiltinIds = new Set();
    builtinOverrides = {};
    try {
      localStorage.removeItem(BUILTIN_HIDDEN_KEY);
      localStorage.removeItem(BUILTIN_OVERRIDES_KEY);
    } catch { /* */ }
  }

  // ─── Préréglage d'encodage par défaut ─────────────────────────────────────
  // Il s'agit du préréglage utilisé au premier lancement et par le bouton
  // « Réinitialiser les paramètres » — distinct du préréglage actif courant.

  function _persistDefaultPresetId() {
    try { localStorage.setItem(DEFAULT_PRESET_KEY, defaultPresetId); } catch { /* */ }
  }

  /** Change le préréglage utilisé comme point de départ par défaut. */
  function setDefaultPreset(id: string) {
    if (!allEncodePresets().some((p) => p.id === id)) return;
    defaultPresetId = id;
    _persistDefaultPresetId();
  }

  /** Supprime la personnalisation et revient au préréglage d'origine ("Équilibré"). */
  function resetDefaultPreset() {
    const target = hiddenBuiltinIds.has(FACTORY_DEFAULT_PRESET_ID)
      ? _firstAvailablePresetId()
      : FACTORY_DEFAULT_PRESET_ID;
    if (defaultPresetId === target) return;
    defaultPresetId = target;
    _persistDefaultPresetId();
  }

  /** Tout ce qui définit les presets d'encodage (pour l'export de config). */
  function exportEncodeConfig() {
    return {
      encode_presets:    customPresets.map((p) => ({ ...p })),
      builtin_hidden:    [...hiddenBuiltinIds],
      builtin_overrides: JSON.parse(JSON.stringify(builtinOverrides)) as Record<string, Partial<EncodePreset>>,
      default_preset_id: defaultPresetId,
    };
  }

  interface EncodeConfigImport {
    presets?:         unknown;
    hidden?:          unknown;
    overrides?:       unknown;
    defaultPresetId?: unknown;
  }

  /**
   * Importe les presets d'encodage selon la stratégie de conflit.
   * - presets perso : fusionnés (renommer / écraser) ou remplacés ;
   * - intégrés modifiés/masqués : remplacés en mode « Tout remplacer », sinon
   *   appliqués par-dessus l'existant (modifs importées prioritaires, masqués cumulés).
   */
  function importEncodeConfig(data: EncodeConfigImport, strategy: ConflictStrategy): MergeResult<EncodePreset> {
    const incoming = sanitizeEncodePresets(data.presets);
    const merged = mergePresets(customPresets, incoming, strategy, () => `enc_custom_${_uid()}`);
    customPresets = sanitizeEncodePresets(merged.result);
    saveCustomEncodePresets(customPresets);

    const builtinIds = new Set(BUILTIN_PRESETS.map((b) => b.id));
    if (data.overrides && typeof data.overrides === "object") {
      const imported: Record<string, Partial<EncodePreset>> = {};
      for (const [id, patch] of Object.entries(data.overrides as Record<string, unknown>)) {
        if (builtinIds.has(id)) imported[id] = _sanitizePresetPatch(patch);
      }
      builtinOverrides = strategy === "replace" ? imported : { ...builtinOverrides, ...imported };
      saveBuiltinOverrides(builtinOverrides);
    }
    if (Array.isArray(data.hidden)) {
      const imported = (data.hidden as unknown[]).filter(
        (x): x is string => typeof x === "string" && builtinIds.has(x),
      );
      hiddenBuiltinIds = new Set(strategy === "replace" ? imported : [...hiddenBuiltinIds, ...imported]);
      saveHiddenBuiltinIds(hiddenBuiltinIds);
    }

    // Preset par défaut : repris seulement si l'id existe encore et si l'on n'est pas en
    // mode « Conserver les deux » (où un id importé peut désigner un doublon renommé).
    const dpid = data.defaultPresetId;
    if (strategy !== "rename" && typeof dpid === "string" && allEncodePresets().some((p) => p.id === dpid)) {
      defaultPresetId = dpid;
      _persistDefaultPresetId();
    } else if (!allEncodePresets().some((p) => p.id === defaultPresetId)) {
      resetDefaultPreset();
    }

    if (activePresetId && !allEncodePresets().some((p) => p.id === activePresetId)) _markCustom();
    return merged;
  }

  // ─── Réglages effectifs d'un fichier (préréglage propre au fichier) ────────

  /** Réglages d'encodage globaux (ceux de l'onglet Encodage). */
  function currentSettings(): EncodeSettings {
    return {
      crf, preset, videoMode,
      audioCodecRules, audioBitrate,
      spatialAq, temporalAq, aqStrength, multipass, preserveDv,
      container, defaultSubLang,
      defaultAudioRules: defaultAudio,
      titleMode, encoderTag, trackTitleMode, chaptersMode,
      metadataMode, attachmentsMode,
    };
  }

  /**
   * Réglages effectifs d'un fichier : réglages globaux, surchargés par le
   * préréglage `presetId` s'il existe encore. Id vide ou inconnu → globaux.
   * Ne modifie ni les réglages globaux ni le préréglage actif.
   */
  function settingsFor(presetId?: string | null): EncodeSettings {
    const base = currentSettings();
    if (!presetId) return base;
    return overlayPreset(base, allEncodePresets().find((p) => p.id === presetId));
  }

  function applyPreset(id: string) {
    const p = allEncodePresets().find((p) => p.id === id);
    if (!p) return;

    crf             = p.crf;
    preset          = p.preset;
    videoMode       = p.videoMode;
    // Appliquer les règles audio du préréglage (copie profonde)
    audioCodecRules = { ...p.audioCodecRules };
    audioBitrate    = p.audioBitrate;
    spatialAq       = p.spatialAq;
    temporalAq      = p.temporalAq;
    aqStrength      = p.aqStrength;
    multipass       = p.multipass;
    if (p.preserveDv !== undefined) preserveDv = p.preserveDv;

    // ── Champs optionnels : n'appliqués que si le préréglage les embarque ────
    if (p.container !== undefined) container = p.container;
    if (p.titleMode  !== undefined) titleMode  = p.titleMode;
    if (p.encoderTag !== undefined) encoderTag = p.encoderTag;
    if (p.trackTitleMode !== undefined) trackTitleMode = p.trackTitleMode;
    if (p.chaptersMode   !== undefined) chaptersMode   = p.chaptersMode;
    if (p.metadataMode    !== undefined) metadataMode    = p.metadataMode;
    if (p.attachmentsMode !== undefined) attachmentsMode = p.attachmentsMode;
    if (p.defaultAudioLangs !== undefined) defaultAudioLangs = [...p.defaultAudioLangs];
    if (p.defaultSubLangs   !== undefined) defaultSubLangs   = [...p.defaultSubLangs];
    if (p.defaultSubLang    !== undefined) defaultSubLang    = p.defaultSubLang;
    if (p.defaultAudioRules !== undefined) defaultAudio      = cloneDefaultAudioRules(p.defaultAudioRules);
    if (p.useTemplate       !== undefined) useTemplate       = p.useTemplate;
    if (p.namingTemplates   !== undefined) namingTemplates   = { ...p.namingTemplates };

    activePresetId = id;
    try { localStorage.setItem(ACTIVE_PRESET_KEY, id); } catch { /* */ }
    schedule();
  }

  // ─── Préréglages audio custom ─────────────────────────────────────────────

  /** Retourne tous les préréglages audio (intégrés + custom). */
  function allAudioPresets(): import("../types").AudioPreset[] {
    return [
      ...BUILTIN_AUDIO_PRESETS,
      ...customAudioPresets,
    ];
  }

  /** Applique les règles d'un préréglage audio (intégré ou custom). */
  function applyAudioPreset(id: string) {
    const p = allAudioPresets().find((x) => x.id === id);
    if (!p) return;
    audioCodecRules = { ...p.rules };
    _markCustom();
    schedule();
  }

  /** Sauvegarde les règles actuelles sous un nouveau préréglage audio custom. */
  function saveAudioPreset(label: string): AudioPreset {
    const id = `audio_custom_${Date.now()}`;
    const newPreset: AudioPreset = {
      id,
      label: label.trim(),
      builtin: false,
      rules: { ...audioCodecRules },
    };
    customAudioPresets = [...customAudioPresets, newPreset];
    schedule();
    return newPreset;
  }

  /** Renomme un préréglage audio custom. */
  function renameAudioPreset(id: string, newLabel: string) {
    customAudioPresets = customAudioPresets.map((p) =>
      p.id === id ? { ...p, label: newLabel.trim() } : p,
    );
    schedule();
  }

  /** Supprime un préréglage audio custom (les intégrés sont protégés). */
  function deleteAudioPreset(id: string) {
    customAudioPresets = customAudioPresets.filter((p) => p.id !== id);
    schedule();
  }

  /** Préréglages audio custom actuels (pour l'export de config). */
  function exportCustomAudioPresets(): AudioPreset[] {
    return customAudioPresets.map((p) => ({ ...p, rules: { ...p.rules } }));
  }

  /**
   * Importe des préréglages audio custom (import de config) selon la stratégie
   * choisie en cas de conflit de nom. Persisté immédiatement dans le backend.
   */
  async function importCustomAudioPresets(
    raw: unknown,
    strategy: ConflictStrategy = "replace",
  ): Promise<MergeResult<AudioPreset>> {
    const incoming = sanitizeAudioPresets(raw);
    const merged = mergePresets(customAudioPresets, incoming, strategy, () => `audio_custom_${_uid()}`);
    customAudioPresets = sanitizeAudioPresets(merged.result);
    audioPresetsReady = true;
    await flush();
    return merged;
  }

  // ─── Setters ──────────────────────────────────────────────────────────────

  function setCrf(value: number)            { crf = value;          _markCustom(); schedule(); }
  function setPreset(value: string)         { preset = value;       _markCustom(); schedule(); }
  function setVideoMode(v: VideoMode)       { videoMode = v;        _markCustom(); schedule(); }
  function setAudioCodecRule(sourceCodec: string, rule: AudioCodecRules[string]) {
    audioCodecRules = { ...audioCodecRules, [sourceCodec]: rule };
    _markCustom(); schedule();
  }

  function setSubtitleCodecRule(sourceCodec: string, rule: SubtitleCodecRules[string]) {
    subtitleCodecRules = { ...subtitleCodecRules, [sourceCodec]: rule };
    _markCustom(); schedule();
  }
  function setAudioBitrate(v: number)       { audioBitrate = v;     _markCustom(); schedule(); }
  function setSpatialAq(v: boolean)         { spatialAq = v;        _markCustom(); schedule(); }
  function setTemporalAq(v: boolean)        { temporalAq = v;       _markCustom(); schedule(); }
  function setAqStrength(v: number)         { aqStrength = v;       _markCustom(); schedule(); }
  function setMultipass(v: MultipassMode)   { multipass = v;        _markCustom(); schedule(); }
  function setContainer(v: ContainerFormat) { container = v;        schedule(); }
  function setTitleMode(v: TitleMode) {
    if (!isTitleMode(v)) return;
    titleMode = v;
    schedule();
  }
  function setEncoderTag(v: EncoderTagMode) {
    if (!isEncoderTagMode(v)) return;
    encoderTag = v;
    schedule();
  }
  function setTrackTitleMode(v: TrackTitleMode) {
    if (!isTrackTitleMode(v)) return;
    trackTitleMode = v;
    schedule();
  }
  function setChaptersMode(v: ChaptersMode) {
    if (!isChaptersMode(v)) return;
    chaptersMode = v;
    schedule();
  }
  function setMetadataMode(v: MetadataMode) {
    if (!isMetadataMode(v)) return;
    metadataMode = v;
    schedule();
  }
  function setAttachmentsMode(v: AttachmentsMode) {
    if (!isAttachmentsMode(v)) return;
    attachmentsMode = v;
    schedule();
  }
  /** Applique `mode` à tous les `ids` (`null` = retour au défaut). */
  function setVerifyCheckOverride(ids: readonly VerifyCheckId[], mode: VerifyCheckOverride | null) {
    verifyCheckOverrides = withCheckOverride(verifyCheckOverrides, ids, mode);
    schedule();
  }
  function resetVerifyCheckOverrides() {
    verifyCheckOverrides = {};
    schedule();
  }
  function setVerifyEnabled(v: boolean) {
    verifyEnabled = v === true;
    schedule();
  }
  /** Valeur invalide (négative, NaN…) ignorée : l'ancienne tolérance est conservée. */
  function setVerifyDurationTolSecs(v: number) {
    if (sanitizeTolerance(v, -1) < 0) return;
    verifyDurationTolSecs = v;
    schedule();
  }
  function setVerifyDurationTolPct(v: number) {
    if (sanitizeTolerance(v, -1) < 0) return;
    verifyDurationTolPct = v;
    schedule();
  }
  /** Valeur inconnue ignorée : le mode courant est conservé. */
  function setQualityMetric(v: QualityMetric) {
    if (!isQualityMetric(v)) return;
    qualityMetric = v;
    schedule();
  }
  /** Valeur inconnue ignorée : le mode courant est conservé. */
  function setQualityThresholdMode(v: QualityThresholdMode) {
    if (!isQualityThresholdMode(v)) return;
    qualityThresholdMode = v;
    schedule();
  }
  /** `0` = seuil par défaut de la métrique. Toute valeur non finie / négative est ramenée à 0. */
  function setQualityThreshold(v: number) {
    qualityThreshold = sanitizeQualityThreshold(v);
    schedule();
  }
  function setAudioCheckEnabled(v: boolean) {
    audioCheckEnabled = v === true;
    schedule();
  }
  function setSizeGuardMode(v: SizeGuardMode) {
    if (!isSizeGuardMode(v)) return;
    sizeGuardMode = v;
    schedule();
  }
  /** Valeur inconnue ignorée : l'action courante est conservée. */
  function setSourceAction(v: SourceAction) {
    if (!isSourceAction(v)) return;
    sourceAction = v;
    schedule();
  }
  /** Mis à jour à chaque frappe : pas de trim ici (voir `sanitizeSourceMoveDir`). Non-chaîne ignorée. */
  function setSourceMoveDir(v: string) {
    if (typeof v !== "string") return;
    sourceMoveDir = v;
    schedule();
  }

  function setSubExtractFormat(v: SubExtractFormat)    { subExtractFormat = v;     schedule(); }
  function setSubExtractNaming(v: SubExtractNaming)    { subExtractNaming = v;     schedule(); }
  function setSubExtractPathMode(v: SubExtractPathMode){ subExtractPathMode = v;   schedule(); }
  function setSubExtractCustomPath(v: string)          { subExtractCustomPath = v; schedule(); }
  function setShowExtractButton(v: boolean)            { showExtractButton = v;    schedule(); }
  function setBatchSummaryAuto(v: boolean)             { batchSummaryAuto = v;     schedule(); }

  function setAutoPresetEnabled(v: boolean)            { autoPresetEnabled = v; if (v) contentProfilesEnabled = false; schedule(); }
  function setAutoPresetRules(rules: AutoPresetRule[]) {
    autoPresetRules = rules.map((r) => ({ ...r }));
    schedule();
  }
  function resetAutoPresetRules()                      { autoPresetRules = defaultAutoRules(); schedule(); }

  function setContentProfilesEnabled(v: boolean)       { contentProfilesEnabled = v; if (v) autoPresetEnabled = false; schedule(); }
  function setContentProfilesFirst(v: boolean)         { contentProfilesFirst = v;   schedule(); }
  /** Définit (ou retire, avec `presetId` null) le profil d'un type de contenu. */
  function setContentProfile(kind: ProfileKey, presetId: string | null) {
    const next = { ...contentProfiles };
    if (presetId) next[kind] = presetId; else delete next[kind];
    contentProfiles = next;
    schedule();
  }
  function resetContentProfiles()                      { contentProfiles = defaultContentProfiles(); schedule(); }

  /**
   * Préréglage à attribuer automatiquement à un fichier fraîchement analysé,
   * ou null (règles désactivées, aucune règle applicable → réglages globaux).
   */
  function autoPresetFor(
    streams: import("../types").StreamInfo[],
    contentKind: ProfileKey | null = null,
  ): string | null {
    return pickPreset({
      streams,
      kind: contentKind,
      presets: allEncodePresets(),
      rules: autoPresetRules,
      rulesEnabled: autoPresetEnabled,
      profiles: contentProfiles,
      profilesEnabled: contentProfilesEnabled,
      profilesFirst: contentProfilesFirst,
    });
  }

  function _namingChanged() { schedule(); }

  /** Transmet le mapping au backend (tag suggéré, détection de région, nettoyage des titres). */
  function _pushLangTagMapping() {
    invoke("set_lang_tag_mapping", { mapping: langTagMapping })
      .catch((e) => console.error(`Erreur set_lang_tag_mapping : ${e}`));
  }

  function setSeasonEpisodeFormat(v: SeasonEpisodeFormat) {
    seasonEpisodeFormat = v; _namingChanged();
  }
  function setEpisodeFormat(v: EpisodeOnlyFormat) {
    episodeFormat = v; _namingChanged();
  }
  function setTagOrder(v: TagId[])               { tagOrder = v;         _namingChanged(); }
  function setDisabledTags(v: Set<TagId>)        { disabledTags = v;     _namingChanged(); }
  function setResolutionCase(v: ResolutionCase)  { resolutionCase = v;   _namingChanged(); }
  function setTitleCase(v: TitleCaseMode)        { titleCase = v;        _namingChanged(); }
  function setCodecFormat(v: CodecFormat)        { codecFormat = v;      _namingChanged(); }
  function setSourceCase(v: SourceCase)          { sourceCase = v;       _namingChanged(); }
  function setYearFormat(v: YearFormat)          { yearFormat = v;       _namingChanged(); }
  function setWebSourceFormat(v: WebSourceFormat){ webSourceFormat = v;  _namingChanged(); }
  function setTagSeparator(v: TagSeparator)      { tagSeparator = v;     _namingChanged(); }
  function setProviderCase(v: ProviderCase)      { providerCase = v;     _namingChanged(); }
  function setTeam(v: string)                    { team = v;             _namingChanged(); }
  function setKeepJapaneseVer(v: boolean)        { keepJapaneseVer = v;  _namingChanged(); }
  function setNamingTemplate(kind: MediaKind, tpl: string) {
    namingTemplates = { ...namingTemplates, [kind]: tpl };
    _namingChanged();
  }
  function resetNamingTemplate(kind: MediaKind) {
    namingTemplates = { ...namingTemplates, [kind]: DEFAULT_TEMPLATES[kind] };
    _namingChanged();
  }
  function setUseTemplate(v: boolean) { useTemplate = v; _namingChanged(); }
  function setPreserveDv(v: boolean)             { preserveDv = v;       _markCustom(); schedule(); }
  function setOnOutputExists(v: OutputExistsPolicy) {
    if (!OUTPUT_EXISTS_POLICIES.includes(v)) return;
    onOutputExists = v;
    schedule();
  }
  function setDefaultAudioLangs(v: string[])     { defaultAudioLangs = v; _namingChanged(); }
  function setDefaultSubLangs(v: string[])       { defaultSubLangs = v;   _namingChanged(); }
  function setDefaultSubLang(v: string)          { defaultSubLang = v;    _markCustom(); schedule(); }
  function setDefaultAudioRules(v: DefaultAudioRules) {
    defaultAudio = sanitizeDefaultAudioRules(v);
    _markCustom();
    schedule();
  }

  function setLangOrder(v: string[]) {
    const seen = new Set<string>();
    const cleaned = v.filter((c) => c && !seen.has(c) && seen.add(c));
    langOrder = cleaned.length > 0 ? cleaned : [...LANG_ORDER];
    _namingChanged();
  }

  /** Remplace le mapping (assaini : caractères interdits, ids dupliqués, règles vides…). */
  function setLangTagMapping(v: LangTagMapping) {
    langTagMapping = sanitizeLangTagMapping(v);
    _pushLangTagMapping();
    _namingChanged();
  }
  function resetLangTagMapping() { setLangTagMapping(defaultLangTagMapping()); }

  function resetFormatOptions() {
    resolutionCase      = "upper";
    titleCase           = "original";
    codecFormat         = "H265";
    sourceCase          = "original";
    yearFormat          = "parentheses";
    webSourceFormat     = "WEB-DL";
    tagSeparator        = " ";
    providerCase        = "original";
    seasonEpisodeFormat = "S01E01";
    episodeFormat       = "EP1180";
    _namingChanged();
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
      : allEncodePresets().find((p) => p.id === defaultPresetId) ?? factoryPreset;

    crf                = base.crf;
    preset             = base.preset;
    videoMode          = base.videoMode;
    audioCodecRules    = { ...base.audioCodecRules };
    subtitleCodecRules = { ...SUB_RULES_DEFAULT };
    audioBitrate       = base.audioBitrate;
    spatialAq          = base.spatialAq;
    temporalAq         = base.temporalAq;
    aqStrength         = base.aqStrength;
    multipass          = base.multipass;
    container          = base.container ?? "mkv";
    titleMode          = base.titleMode  ?? DEFAULT_TITLE_MODE;
    encoderTag         = base.encoderTag ?? DEFAULT_ENCODER_TAG;
    trackTitleMode     = base.trackTitleMode ?? DEFAULT_TRACK_TITLE_MODE;
    chaptersMode       = base.chaptersMode   ?? DEFAULT_CHAPTERS_MODE;
    metadataMode       = base.metadataMode    ?? DEFAULT_METADATA_MODE;
    attachmentsMode    = base.attachmentsMode ?? DEFAULT_ATTACHMENTS_MODE;
    verifyEnabled         = false;
    verifyDurationTolSecs = DEFAULT_VERIFY_TOL_SECS;
    verifyDurationTolPct  = DEFAULT_VERIFY_TOL_PCT;
    verifyCheckOverrides  = {};
    sizeGuardMode         = DEFAULT_SIZE_GUARD_MODE;
    sourceAction          = DEFAULT_SOURCE_ACTION;
    sourceMoveDir         = DEFAULT_SOURCE_MOVE_DIR;
    qualityMetric         = DEFAULT_QUALITY_METRIC;
    qualityThresholdMode  = DEFAULT_QUALITY_THRESHOLD_MODE;
    qualityThreshold      = 0;
    audioCheckEnabled     = false;

    seasonEpisodeFormat  = "S01E01";
    episodeFormat        = "EP1180";
    tagOrder             = [...DEFAULT_TAG_ORDER];
    disabledTags         = new Set<TagId>(["japver"]);
    team                 = "";
    keepJapaneseVer      = false;
    preserveDv           = false;
    onOutputExists       = "skip";
    subExtractFormat     = "srt";
    subExtractNaming     = "source";
    subExtractPathMode   = "source";
    subExtractCustomPath = "";
    showExtractButton    = true;
    batchSummaryAuto     = true;
    autoPresetEnabled    = true;
    autoPresetRules      = defaultAutoRules();
    contentProfilesEnabled = false;
    contentProfilesFirst   = true;
    contentProfiles        = defaultContentProfiles();
    resolutionCase       = "upper";
    titleCase            = "original";
    codecFormat          = "H265";
    sourceCase           = "original";
    yearFormat           = "parentheses";
    webSourceFormat      = "WEB-DL";
    tagSeparator         = " ";
    providerCase         = "original";
    activePresetId       = base.id;
    langOrder            = [...LANG_ORDER];
    defaultAudioLangs    = base.defaultAudioLangs ? [...base.defaultAudioLangs] : ["fre", "eng", "jpn"];
    defaultSubLangs      = base.defaultSubLangs ? [...base.defaultSubLangs] : ["fre"];
    defaultSubLang       = base.defaultSubLang ?? "";
    defaultAudio         = base.defaultAudioRules ? cloneDefaultAudioRules(base.defaultAudioRules) : makeDefaultAudioRules();
    langTagMapping       = defaultLangTagMapping();
    _pushLangTagMapping();
    namingTemplates      = base.namingTemplates ? { ...base.namingTemplates } : { ...DEFAULT_TEMPLATES };
    useTemplate          = base.useTemplate ?? false;
    try { localStorage.setItem(ACTIVE_PRESET_KEY, base.id); } catch { /* */ }
    flush();
  }

  /**
   * Supprime les préréglages d'encodage créés, restaure les intégrés (masqués / modifiés)
   * et remet le préréglage par défaut d'usine. Ne touche pas aux valeurs d'encodage courantes.
   */
  function resetEncodePresets() {
    customPresets = [];
    saveCustomEncodePresets(customPresets);
    restoreBuiltinPresets();
    defaultPresetId = FACTORY_DEFAULT_PRESET_ID;
    _persistDefaultPresetId();
    if (activePresetId && !allEncodePresets().some((p) => p.id === activePresetId)) _markCustom();
  }

  /** Supprime les préréglages audio créés (persistés via le prochain flush). */
  function resetAudioPresets() {
    customAudioPresets = [];
    schedule();
  }

  // ─── Exports ──────────────────────────────────────────────────────────────

  return {
    get crf()                  { return crf; },
    get preset()               { return preset; },
    get activePresetId()       { return activePresetId; },
    get defaultPresetId()      { return defaultPresetId; },
    get seasonEpisodeFormat()  { return seasonEpisodeFormat; },
    get episodeFormat()        { return episodeFormat; },
    get tagOrder()             { return tagOrder; },
    get disabledTags()         { return disabledTags; },
    get resolutionCase()       { return resolutionCase; },
    get titleCase()            { return titleCase; },
    get codecFormat()          { return codecFormat; },
    get sourceCase()           { return sourceCase; },
    get yearFormat()           { return yearFormat; },
    get webSourceFormat()      { return webSourceFormat; },
    get tagSeparator()         { return tagSeparator; },
    get providerCase()         { return providerCase; },
    get team()                 { return team; },
    get keepJapaneseVer()      { return keepJapaneseVer; },
    get preserveDv()           { return preserveDv; },
    get onOutputExists()       { return onOutputExists; },
    get langOrder()            { return langOrder; },
    get defaultAudioLangs()    { return defaultAudioLangs; },
    get defaultSubLangs()      { return defaultSubLangs; },
    get defaultSubLang()       { return defaultSubLang; },
    get defaultAudioRules()    { return defaultAudio; },
    get langTagMapping()       { return langTagMapping; },
    get namingTemplates()      { return namingTemplates; },
    get useTemplate()          { return useTemplate; },
    get videoMode()            { return videoMode; },
    get audioCodecRules()      { return audioCodecRules; },
    get subtitleCodecRules()   { return subtitleCodecRules; },
    get audioBitrate()         { return audioBitrate; },
    get spatialAq()            { return spatialAq; },
    get temporalAq()           { return temporalAq; },
    get aqStrength()           { return aqStrength; },
    get multipass()            { return multipass; },
    get container()            { return container; },
    get titleMode()            { return titleMode; },
    get encoderTag()           { return encoderTag; },
    get trackTitleMode()       { return trackTitleMode; },
    get chaptersMode()         { return chaptersMode; },
    get metadataMode()         { return metadataMode; },
    get attachmentsMode()      { return attachmentsMode; },
    get verifyEnabled()          { return verifyEnabled; },
    get verifyDurationTolSecs()  { return verifyDurationTolSecs; },
    get verifyDurationTolPct()   { return verifyDurationTolPct; },
    get verifyCheckOverrides()   { return verifyCheckOverrides; },
    get sizeGuardMode()          { return sizeGuardMode; },
    get sourceAction()           { return sourceAction; },
    get sourceMoveDir()          { return sourceMoveDir; },
    get qualityMetric()          { return qualityMetric; },
    get qualityThresholdMode()   { return qualityThresholdMode; },
    get qualityThreshold()       { return qualityThreshold; },
    get audioCheckEnabled()      { return audioCheckEnabled; },
    get subExtractFormat()     { return subExtractFormat; },
    get subExtractNaming()     { return subExtractNaming; },
    get subExtractPathMode()   { return subExtractPathMode; },
    get subExtractCustomPath() { return subExtractCustomPath; },
    get showExtractButton()    { return showExtractButton; },
    get batchSummaryAuto()     { return batchSummaryAuto; },
    get autoPresetEnabled()    { return autoPresetEnabled; },
    get autoPresetRules()      { return autoPresetRules; },
    get contentProfilesEnabled() { return contentProfilesEnabled; },
    get contentProfilesFirst()   { return contentProfilesFirst; },
    get contentProfiles()        { return contentProfiles; },
    get customAudioPresets()   { return customAudioPresets; },
    get customPresets()        { return customPresets; },
    get builtinsCustomized()   { return hiddenBuiltinIds.size > 0 || Object.keys(builtinOverrides).length > 0; },

    load,
    flush,
    applyPreset,
    settingsFor,
    autoPresetFor,
    setAutoPresetEnabled,
    setAutoPresetRules,
    resetAutoPresetRules,
    setContentProfilesEnabled,
    setContentProfilesFirst,
    setContentProfile,
    resetContentProfiles,
    markCustom: _markCustom,
    allEncodePresets,
    effectiveBuiltinPresets,
    saveEncodePreset,
    overwriteEncodePreset,
    renameEncodePreset,
    setEncodePresetIcon,
    deleteEncodePreset,
    duplicateEncodePreset,
    restoreBuiltinPresets,
    setDefaultPreset,
    resetDefaultPreset,
    restoreActivePreset,
    exportEncodeConfig,
    importEncodeConfig,
    allAudioPresets,
    applyAudioPreset,
    saveAudioPreset,
    renameAudioPreset,
    deleteAudioPreset,
    exportCustomAudioPresets,
    importCustomAudioPresets,

    setCrf,
    setPreset,
    setSeasonEpisodeFormat,
    setEpisodeFormat,
    setTagOrder,
    setDisabledTags,
    setResolutionCase,
    setTitleCase,
    setCodecFormat,
    setSourceCase,
    setYearFormat,
    setWebSourceFormat,
    setTagSeparator,
    setProviderCase,
    setTeam,
    setKeepJapaneseVer,
    setPreserveDv,
    setOnOutputExists,
    setLangOrder,
    setDefaultAudioLangs,
    setDefaultSubLangs,
    setDefaultSubLang,
    setDefaultAudioRules,
    setLangTagMapping,
    resetLangTagMapping,
    setNamingTemplate,
    resetNamingTemplate,
    setUseTemplate,
    setVideoMode,
    setAudioCodecRule,
    setSubtitleCodecRule,
    setAudioBitrate,
    setSpatialAq,
    setTemporalAq,
    setAqStrength,
    setMultipass,
    setContainer,
    setTitleMode,
    setEncoderTag,
    setTrackTitleMode,
    setChaptersMode,
    setMetadataMode,
    setAttachmentsMode,
    setVerifyEnabled,
    setVerifyDurationTolSecs,
    setVerifyDurationTolPct,
    setVerifyCheckOverride,
    resetVerifyCheckOverrides,
    setSizeGuardMode,
    setQualityMetric,
    setQualityThresholdMode,
    setQualityThreshold,
    setAudioCheckEnabled,
    setSourceAction,
    setSourceMoveDir,
    setSubExtractFormat,
    setSubExtractNaming,
    setSubExtractPathMode,
    setSubExtractCustomPath,
    setShowExtractButton,
    setBatchSummaryAuto,
    resetFormatOptions,
    resetToDefault,
    resetEncodePresets,
    resetAudioPresets,
  };
}

export const prefs = createPrefsStore();