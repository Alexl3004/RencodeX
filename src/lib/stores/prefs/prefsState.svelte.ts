// prefsState.svelte.ts — état réactif des préférences.
//
// Tout l'état vit dans UN objet `$state`, passé en paramètre aux modules de méthodes
// (encodePresets, audioPresets, setters, reset, serialization). Les modules lisent et
// modifient `s.xxx` directement : la réactivité Svelte suit les propriétés de cet objet,
// exactement comme elle suivait les anciennes variables locales du store.

import { ESSENTIAL_OVERRIDES } from "../encoding/verifyLevels";
import type {
  VideoMode, VideoCodec, OutputExistsPolicy, SizeGuardMode, SourceAction, LibrarySortConfig, QualityMetric,
  QualityThresholdMode, VerifyCheckOverrides,
  YearFormat, SeasonEpisodeFormat, EpisodeOnlyFormat, TagId, ResolutionCase, TitleCaseMode, TitleSource,
  CodecFormat, SourceCase, WebSourceFormat, DcpSourceFormat, TagSeparator, ProviderCase, AudioCodecRules,
  MultipassMode, ContainerFormat, TitleMode, EncoderTagMode, TrackTitleMode, ChaptersMode,
  MetadataMode, AttachmentsMode, SubExtractFormat, SubExtractNaming, SubExtractPathMode,
  EncodePreset, AudioPreset, SubtitleCodecRules, NamingTemplate, LangTagMapping,
} from "../types";
import type { AudioCodecStyle, BitDepthFormat } from "../types";
import { defaultLangTagMapping } from "../files/langTags";
import { DEFAULT_SUBTITLE_STYLE, type SubtitleStyle } from "../../subtitles/subtitleStyle";
import { DEFAULT_TAG_ORDER, DEFAULT_TEMPLATES, LANG_ORDER } from "../naming";
import { defaultAudioRules as makeDefaultAudioRules, type DefaultAudioRules } from "../encoding/defaultAudio";
import { DEFAULT_VERIFY_TOL_PCT, DEFAULT_VERIFY_TOL_SECS } from "../encoding/verify";
import { DEFAULT_SIZE_GUARD_MODE } from "../encoding/sizeGuard";
import { DEFAULT_QUALITY_METRIC, DEFAULT_QUALITY_THRESHOLD_MODE } from "../encoding/qualityMetric";
import { DEFAULT_SOURCE_ACTION, DEFAULT_SOURCE_MOVE_DIR } from "../encoding/sourceAction";
import { defaultLibrarySortConfig } from "../encoding/librarySort";
import { defaultLibraryProfiles, type LibraryProfilesState } from "../encoding/libraryProfiles";
import {
  DEFAULT_CHAPTERS_MODE, DEFAULT_METADATA_MODE, DEFAULT_ATTACHMENTS_MODE,
  DEFAULT_ENCODER_TAG, DEFAULT_TITLE_MODE, DEFAULT_TRACK_TITLE_MODE,
} from "../encoding/outputMetadata";
import { defaultAutoRules, type AutoPresetRule } from "../encoding/autoPreset";
import { defaultTrackRules, type TrackRule } from "../encoding/autoTracks";
import { defaultDefaultSubRules, type DefaultSubRulesState } from "../encoding/autoDefaultSub";
import { AUDIO_RULES_SMART, SUB_RULES_DEFAULT } from "./builtinPresets";
import {
  loadBuiltinOverrides, loadCustomEncodePresets, loadHiddenBuiltinIds,
  readActivePresetId, readDefaultPresetId,
} from "./persistence";

export interface PrefsState {
  // Encodage
  crf: number;
  preset: string;
  /** Préréglage point de départ (nouvelle session, « Réinitialiser »). */
  defaultPresetId: string;
  /** Ids des préréglages intégrés masqués ("supprimés"). */
  hiddenBuiltinIds: Set<string>;
  /** Patchs appliqués aux préréglages intégrés ("modifiés"). */
  builtinOverrides: Record<string, Partial<EncodePreset>>;
  /** Préréglage actif (null = paramètres personnalisés). */
  activePresetId: string | null;

  // Nommage
  seasonEpisodeFormat: SeasonEpisodeFormat;
  episodeFormat: EpisodeOnlyFormat;
  tagOrder: TagId[];
  disabledTags: Set<TagId>;
  resolutionCase: ResolutionCase;
  titleCase: TitleCaseMode;
  /** Titre / année du nom : nom source ou TMDB. */
  titleSource: TitleSource;
  /** Mode tags : ajoute `{tmdb-ID}` au nom quand l'identifiant est connu. */
  tmdbIdInName: boolean;
  /** Nom source sans année : celle de la fiche TMDB (exacte ou proche) la complète. */
  tmdbYearFallback: boolean;
  codecFormat: CodecFormat;
  sourceCase: SourceCase;
  yearFormat: YearFormat;
  webSourceFormat: WebSourceFormat;
  dcpSourceFormat: DcpSourceFormat;
  tagSeparator: TagSeparator;
  providerCase: ProviderCase;
  team: string;
  keepJapaneseVer: boolean;
  stripAccents: boolean;
  bitDepthFormat: BitDepthFormat;
  audioCodecStyle: AudioCodecStyle;
  preserveDv: boolean;
  onOutputExists: OutputExistsPolicy;
  langOrder: string[];
  defaultAudioLangs: string[];
  defaultSubLangs: string[];
  /** Aucun sous-titre dans les langues demandées → les garder tous (sinon : tous retirés). */
  keepUnmatchedSubs: boolean;
  /** "" = inchangé, "__none__" = aucune, ou code langue. */
  defaultSubLang: string;
  defaultAudio: DefaultAudioRules;
  langTagMapping: LangTagMapping;
  namingTemplates: NamingTemplate;
  useTemplate: boolean;

  // Audio / vidéo
  videoMode: VideoMode;
  videoCodec: VideoCodec;
  audioCodecRules: AudioCodecRules;
  subtitleCodecRules: SubtitleCodecRules;
  audioBitrate: number;
  spatialAq: boolean;
  temporalAq: boolean;
  aqStrength: number;
  multipass: MultipassMode;
  /** Conteneur en vigueur : celui du préréglage actif s'il en impose un, sinon `containerDefault`. */
  container: ContainerFormat;
  /** Conteneur choisi par l'utilisateur pour les préréglages qui n'en imposent pas. */
  containerDefault: ContainerFormat;
  titleMode: TitleMode;
  encoderTag: EncoderTagMode;
  trackTitleMode: TrackTitleMode;
  chaptersMode: ChaptersMode;
  metadataMode: MetadataMode;
  attachmentsMode: AttachmentsMode;

  // Vérification / garde-fous (globaux, hors préréglages)
  verifyEnabled: boolean;
  verifyDurationTolSecs: number;
  verifyDurationTolPct: number;
  verifyCheckOverrides: VerifyCheckOverrides;
  sizeGuardMode: SizeGuardMode;
  sourceAction: SourceAction;
  sourceMoveDir: string;
  /** Tri du fichier encodé en bibliothèque (global, hors préréglages). Désactivé par défaut. */
  librarySort: LibrarySortConfig;
  /** Profils de rangement : l'actif (sa config est `librarySort`) et les autres (voir libraryProfiles.ts). */
  libraryProfiles: LibraryProfilesState;
  qualityMetric: QualityMetric;
  qualityThresholdMode: QualityThresholdMode;
  qualityThreshold: number;
  audioCheckEnabled: boolean;
  /** Style appliqué aux sous-titres SRT à l'encodage (global, hors préréglages). Désactivé par défaut. */
  subtitleStyle: SubtitleStyle;

  // Préréglages créés par l'utilisateur
  customPresets: EncodePreset[];
  customAudioPresets: AudioPreset[];
  /**
   * Faux tant que `load()` n'a pas lu (ou migré) la valeur du backend : d'ici là on
   * envoie `null` pour ne rien écraser.
   */
  audioPresetsReady: boolean;

  // Extraction sous-titres
  subExtractFormat: SubExtractFormat;
  subExtractNaming: SubExtractNaming;
  subExtractPathMode: SubExtractPathMode;
  subExtractCustomPath: string;
  showExtractButton: boolean;
  batchSummaryAuto: boolean;
  batchRunAuto: boolean;
  startRecapAuto: boolean;
  /** Notification Windows à chaque fichier (terminé, en échec, ignoré, annulé). */
  nativeNotifyFile: boolean;
  /** Notification Windows à la fin d'un lot (ou à son annulation). */
  nativeNotifyBatch: boolean;

  // Attribution automatique des préréglages
  autoPresetEnabled: boolean;
  /** Liste unique : type de contenu et source (les anciens « profils par type » y sont migrés). */
  autoPresetRules: AutoPresetRule[];
  /** Préréglage « Sinon » (aucune règle ne correspond) ; null = réglages globaux. */
  autoFallbackPresetId: string | null;

  // Sélection automatique des pistes (langues audio / sous-titres selon le type détecté)
  autoTracksEnabled: boolean;
  autoTrackRules: TrackRule[];

  /** Sous-titres « par défaut » : exceptions selon le type de contenu (avant `defaultSubLang`). */
  defaultSubRules: DefaultSubRulesState;
}

/** Crée l'état réactif avec les valeurs de départ (préférences localStorage déjà relues). */
export function createPrefsState(): PrefsState {
  const initialDefaultPresetId = readDefaultPresetId();

  const s = $state<PrefsState>({
    crf: 28,
    preset: "p5",
    defaultPresetId: initialDefaultPresetId,
    hiddenBuiltinIds: loadHiddenBuiltinIds(),
    builtinOverrides: loadBuiltinOverrides(),
    // Valeur stockée : absente = jamais choisi (préréglage par défaut), "custom" = paramètres
    // avancés, sinon id d'un préréglage.
    activePresetId: readActivePresetId(initialDefaultPresetId),

    seasonEpisodeFormat: "S01E01",
    // Format des épisodes SANS saison détectée (ex: "One Piece EP1180").
    episodeFormat: "EP1180",
    tagOrder: [...DEFAULT_TAG_ORDER],
    disabledTags: new Set<TagId>(),
    resolutionCase: "upper",
    titleCase: "original",
    titleSource: "file",
    tmdbIdInName: false,
    tmdbYearFallback: true,
    codecFormat: "H265",
    sourceCase: "original",
    yearFormat: "parentheses",
    webSourceFormat: "WEB-DL",
    dcpSourceFormat: "DCP",
    tagSeparator: " ",
    providerCase: "original",
    team: "",
    keepJapaneseVer: false,
    stripAccents: false,
    bitDepthFormat: "10bit",
    audioCodecStyle: "codec",
    preserveDv: false,
    // Sortie déjà existante : ignorer (défaut) | écraser | numéroter « nom (1).mkv ».
    onOutputExists: "skip",
    langOrder: [...LANG_ORDER],
    defaultAudioLangs: ["fre", "eng", "jpn"],
    defaultSubLangs: ["fre"],
    keepUnmatchedSubs: true,
    defaultSubLang: "",
    // Piste audio marquée « par défaut » dans la sortie, selon le type de contenu.
    defaultAudio: makeDefaultAudioRules(),
    // Tags de langue personnalisables (VF/VFQ/VOSTFR/MULTI…) : règles + alias de région.
    langTagMapping: defaultLangTagMapping(),
    // Gabarits du nom par type. `useTemplate` reste à true : il ne sert plus qu'à marquer une config déjà
    // convertie depuis l'ancien « Ordre des tags » (tagOrder / disabledTags, gardés pour cette conversion).
    namingTemplates: { ...DEFAULT_TEMPLATES },
    useTemplate: true,

    videoMode: "encode",
    videoCodec: "hevc",
    audioCodecRules: { ...AUDIO_RULES_SMART },
    subtitleCodecRules: { ...SUB_RULES_DEFAULT },
    audioBitrate: 192,
    spatialAq: false,
    temporalAq: false,
    aqStrength: 8,
    multipass: "disabled",
    container: "mkv",
    containerDefault: "mkv",
    // Métadonnées de sortie : défauts = comportement historique.
    titleMode: DEFAULT_TITLE_MODE,
    encoderTag: DEFAULT_ENCODER_TAG,
    trackTitleMode: DEFAULT_TRACK_TITLE_MODE,
    chaptersMode: DEFAULT_CHAPTERS_MODE,
    metadataMode: DEFAULT_METADATA_MODE,
    attachmentsMode: DEFAULT_ATTACHMENTS_MODE,

    // « Essentielle » par défaut (ALE-162) ; une config enregistrée garde son choix.
    verifyEnabled: true,
    verifyDurationTolSecs: DEFAULT_VERIFY_TOL_SECS,
    verifyDurationTolPct: DEFAULT_VERIFY_TOL_PCT,
    // Réglage par critère (ignorer / avertissement / échec). Vide = tous les critères (« Complète »).
    verifyCheckOverrides: { ...ESSENTIAL_OVERRIDES },
    sizeGuardMode: DEFAULT_SIZE_GUARD_MODE,
    sourceAction: DEFAULT_SOURCE_ACTION,
    sourceMoveDir: DEFAULT_SOURCE_MOVE_DIR,
    librarySort: defaultLibrarySortConfig(),
    libraryProfiles: defaultLibraryProfiles(),
    qualityMetric: DEFAULT_QUALITY_METRIC,
    // "off" = le score n'est qu'affiché ; 0 = seuil par défaut de la métrique.
    qualityThresholdMode: DEFAULT_QUALITY_THRESHOLD_MODE,
    qualityThreshold: 0,
    // Contrôle du volume audio de sortie. Désactivé par défaut : décode tout l'audio.
    audioCheckEnabled: false,
    subtitleStyle: { ...DEFAULT_SUBTITLE_STYLE },

    customPresets: typeof localStorage !== "undefined" ? loadCustomEncodePresets() : [],
    customAudioPresets: [],
    audioPresetsReady: false,

    subExtractFormat: "srt",
    subExtractNaming: "source",
    subExtractPathMode: "source",
    subExtractCustomPath: "",
    showExtractButton: true,
    // Synthèse de fin de lot : s'ouvre seule (lots de plusieurs fichiers) ou à la demande.
    batchSummaryAuto: true,
    // Vue « Lot en cours » : remplace la file au lancement d'un lot (sinon : ouverte depuis la barre du bas).
    batchRunAuto: true,
    // Récapitulatif avant encodage : s'ouvre à chaque lancement de lot (sinon : ancien tableau de tri « avant le lot »).
    startRecapAuto: true,
    // Notifications Windows natives (envoyées par le backend, qui relit ces deux valeurs sur disque).
    nativeNotifyFile: true,
    nativeNotifyBatch: true,

    autoPresetEnabled: true,
    autoPresetRules: defaultAutoRules(),
    autoFallbackPresetId: null,

    autoTracksEnabled: false,
    autoTrackRules: defaultTrackRules(),

    defaultSubRules: defaultDefaultSubRules(),
  });
  return s;
}
