// setters.ts — setters des préférences (encodage, vérification, extraction, attribution
// automatique, nommage, langues). Chaque setter modifie l'état reçu puis planifie la
// sauvegarde ; ceux qui touchent aux réglages d'un préréglage le marquent « personnalisé ».

import { sanitizeSubtitleStyle, type SubtitleStyle } from "../../subtitles/subtitleStyle";
import type {
  VideoMode, VideoCodec, OutputExistsPolicy, SizeGuardMode, SourceAction, LibrarySortConfig, LibraryProfile, LibraryRule, QualityMetric,
  QualityThresholdMode, VerifyCheckId, VerifyCheckOverride,
  YearFormat, SeasonEpisodeFormat, EpisodeOnlyFormat, TagId, ResolutionCase, TitleCaseMode, TitleSource,
  CodecFormat, SourceCase, WebSourceFormat, DcpSourceFormat, TagSeparator, ProviderCase, AudioCodecRules,
  MultipassMode, ContainerFormat, TitleMode, EncoderTagMode, TrackTitleMode, ChaptersMode,
  MetadataMode, AttachmentsMode, SubExtractFormat, SubExtractNaming, SubExtractPathMode,
  SubtitleCodecRules, MediaKind, LangTagMapping,
} from "../types";
import { OUTPUT_EXISTS_POLICIES, normalizeVideoCodec } from "../types";
import type { AudioCodecStyle, BitDepthFormat } from "../types";
import { defaultLangTagMapping, sanitizeLangTagMapping } from "../files/langTags";
import { DEFAULT_TEMPLATES, LANG_ORDER } from "../naming";
import { sanitizeDefaultAudioRules, type DefaultAudioRules } from "../encoding/defaultAudio";
import { sanitizeTolerance, withCheckOverride } from "../encoding/verify";
import { isSizeGuardMode } from "../encoding/sizeGuard";
import {
  isQualityMetric, isQualityThresholdMode, sanitizeQualityThreshold,
} from "../encoding/qualityMetric";
import { isSourceAction } from "../encoding/sourceAction";
import { sanitizeLibrarySortConfig, sanitizeLibraryRule } from "../encoding/librarySort";
import { sanitizeLibraryProfiles, type LibraryProfilesState } from "../encoding/libraryProfiles";
import {
  isAttachmentsMode, isChaptersMode, isEncoderTagMode, isMetadataMode,
  isTitleMode, isTrackTitleMode,
} from "../encoding/outputMetadata";
import { defaultAutoRules, type AutoPresetRule } from "../encoding/autoPreset";
import { defaultTrackRules, type TrackRule } from "../encoding/autoTracks";
import { cloneDefaultSubRules, type DefaultSubRulesState } from "../encoding/autoDefaultSub";
import { pushLangTagMapping } from "./serialization.svelte";
import type { PrefsState } from "./prefsState.svelte";

export function createSetters(
  s: PrefsState,
  io: { schedule: () => void; markCustom: () => void },
) {
  const { schedule, markCustom } = io;
  const namingChanged = () => schedule();

  // ─── Encodage (réglages portés par les préréglages → marque « personnalisé ») ──

  function setCrf(value: number)            { s.crf = value;          markCustom(); schedule(); }
  function setPreset(value: string)         { s.preset = value;       markCustom(); schedule(); }
  function setVideoMode(v: VideoMode)       { s.videoMode = v;        markCustom(); schedule(); }
  function setVideoCodec(v: VideoCodec)     { s.videoCodec = normalizeVideoCodec(v); markCustom(); schedule(); }
  function setAudioCodecRule(sourceCodec: string, rule: AudioCodecRules[string]) {
    s.audioCodecRules = { ...s.audioCodecRules, [sourceCodec]: rule };
    markCustom(); schedule();
  }
  function setSubtitleCodecRule(sourceCodec: string, rule: SubtitleCodecRules[string]) {
    s.subtitleCodecRules = { ...s.subtitleCodecRules, [sourceCodec]: rule };
    markCustom(); schedule();
  }
  function setAudioBitrate(v: number)       { s.audioBitrate = v;     markCustom(); schedule(); }
  function setSpatialAq(v: boolean)         { s.spatialAq = v;        markCustom(); schedule(); }
  function setTemporalAq(v: boolean)        { s.temporalAq = v;       markCustom(); schedule(); }
  function setAqStrength(v: number)         { s.aqStrength = v;       markCustom(); schedule(); }
  function setMultipass(v: MultipassMode)   { s.multipass = v;        markCustom(); schedule(); }
  function setContainer(v: ContainerFormat) { s.container = v; s.containerDefault = v; schedule(); }
  function setPreserveDv(v: boolean)        { s.preserveDv = v;       markCustom(); schedule(); }

  // ─── Métadonnées de sortie ────────────────────────────────────────────────

  function setTitleMode(v: TitleMode) {
    if (!isTitleMode(v)) return;
    s.titleMode = v;
    schedule();
  }
  function setEncoderTag(v: EncoderTagMode) {
    if (!isEncoderTagMode(v)) return;
    s.encoderTag = v;
    schedule();
  }
  function setTrackTitleMode(v: TrackTitleMode) {
    if (!isTrackTitleMode(v)) return;
    s.trackTitleMode = v;
    schedule();
  }
  function setChaptersMode(v: ChaptersMode) {
    if (!isChaptersMode(v)) return;
    s.chaptersMode = v;
    schedule();
  }
  function setMetadataMode(v: MetadataMode) {
    if (!isMetadataMode(v)) return;
    s.metadataMode = v;
    schedule();
  }
  function setAttachmentsMode(v: AttachmentsMode) {
    if (!isAttachmentsMode(v)) return;
    s.attachmentsMode = v;
    schedule();
  }

  // ─── Vérification, garde-fous, qualité, source ────────────────────────────

  /** Applique `mode` à tous les `ids` (`null` = retour au défaut). */
  function setVerifyCheckOverride(ids: readonly VerifyCheckId[], mode: VerifyCheckOverride | null) {
    s.verifyCheckOverrides = withCheckOverride(s.verifyCheckOverrides, ids, mode);
    schedule();
  }
  function resetVerifyCheckOverrides() {
    s.verifyCheckOverrides = {};
    schedule();
  }
  function setVerifyEnabled(v: boolean) {
    s.verifyEnabled = v === true;
    schedule();
  }
  /** Valeur invalide (négative, NaN…) ignorée : l'ancienne tolérance est conservée. */
  function setVerifyDurationTolSecs(v: number) {
    if (sanitizeTolerance(v, -1) < 0) return;
    s.verifyDurationTolSecs = v;
    schedule();
  }
  function setVerifyDurationTolPct(v: number) {
    if (sanitizeTolerance(v, -1) < 0) return;
    s.verifyDurationTolPct = v;
    schedule();
  }
  /** Valeur inconnue ignorée : le mode courant est conservé. */
  function setQualityMetric(v: QualityMetric) {
    if (!isQualityMetric(v)) return;
    s.qualityMetric = v;
    schedule();
  }
  /** Valeur inconnue ignorée : le mode courant est conservé. */
  function setQualityThresholdMode(v: QualityThresholdMode) {
    if (!isQualityThresholdMode(v)) return;
    s.qualityThresholdMode = v;
    schedule();
  }
  /** `0` = seuil par défaut de la métrique. Toute valeur non finie / négative est ramenée à 0. */
  function setQualityThreshold(v: number) {
    s.qualityThreshold = sanitizeQualityThreshold(v);
    schedule();
  }
  /** Style des sous-titres à l'encodage : champs modifiés seulement, valeur nettoyée. */
  function setSubtitleStyle(patch: Partial<SubtitleStyle>) {
    s.subtitleStyle = sanitizeSubtitleStyle({ ...s.subtitleStyle, ...patch });
    schedule();
  }
  function setAudioCheckEnabled(v: boolean) {
    s.audioCheckEnabled = v === true;
    schedule();
  }
  function setSizeGuardMode(v: SizeGuardMode) {
    if (!isSizeGuardMode(v)) return;
    s.sizeGuardMode = v;
    schedule();
  }
  /** Valeur inconnue ignorée : l'action courante est conservée. */
  function setSourceAction(v: SourceAction) {
    if (!isSourceAction(v)) return;
    s.sourceAction = v;
    schedule();
  }
  /** Mis à jour à chaque frappe : pas de trim ici (voir `sanitizeSourceMoveDir`). Non-chaîne ignorée. */
  function setSourceMoveDir(v: string) {
    if (typeof v !== "string") return;
    s.sourceMoveDir = v;
    schedule();
  }
  /**
   * Tri en bibliothèque : remplace toute la configuration (passée au crible champ par champ). Les chaînes
   * (racine, modèles) ne sont pas rognées : réglage mis à jour à chaque frappe.
   */
  function setLibrarySort(v: LibrarySortConfig) {
    s.librarySort = sanitizeLibrarySortConfig(v);
    schedule();
  }
  /** Modifie les champs généraux (interrupteur, racine, politiques) sans toucher aux règles par type. */
  function patchLibrarySort(patch: Partial<Omit<LibrarySortConfig, LibraryProfile>>) {
    // Pas de `$state.snapshot` ici : ce fichier est un .ts simple (la rune y lève « rune_outside_svelte » et l'interrupteur
    // ne s'activait jamais). `sanitizeLibrarySortConfig` relit champ par champ et renvoie un objet neuf, sans proxy.
    s.librarySort = sanitizeLibrarySortConfig({ ...s.librarySort, ...patch });
    schedule();
  }
  /** Modifie UNE règle (film, série, animé…) sans toucher aux autres. */
  function setLibraryRule(profile: LibraryProfile, patch: Partial<LibraryRule>) {
    const cur = sanitizeLibrarySortConfig(s.librarySort); // copie neuve (voir patchLibrarySort)
    s.librarySort = sanitizeLibrarySortConfig({ ...cur, [profile]: sanitizeLibraryRule({ ...cur[profile], ...patch }, profile) });
    schedule();
  }
  /**
   * Profils de rangement : nouvel état de la liste et, s'il change (changement / suppression de l'actif), la config
   * active. Les deux sont écrits ensemble : la config d'un profil ne peut pas se retrouver sous le nom d'un autre.
   */
  function setLibraryProfiles(profiles: LibraryProfilesState, config?: LibrarySortConfig) {
    s.libraryProfiles = sanitizeLibraryProfiles(profiles);
    if (config) s.librarySort = sanitizeLibrarySortConfig(config);
    schedule();
  }
  function setOnOutputExists(v: OutputExistsPolicy) {
    if (!OUTPUT_EXISTS_POLICIES.includes(v)) return;
    s.onOutputExists = v;
    schedule();
  }

  // ─── Extraction de sous-titres ────────────────────────────────────────────

  function setSubExtractFormat(v: SubExtractFormat)    { s.subExtractFormat = v;     schedule(); }
  function setSubExtractNaming(v: SubExtractNaming)    { s.subExtractNaming = v;     schedule(); }
  function setSubExtractPathMode(v: SubExtractPathMode){ s.subExtractPathMode = v;   schedule(); }
  function setSubExtractCustomPath(v: string)          { s.subExtractCustomPath = v; schedule(); }
  function setShowExtractButton(v: boolean)            { s.showExtractButton = v;    schedule(); }
  function setBatchSummaryAuto(v: boolean)             { s.batchSummaryAuto = v;     schedule(); }
  function setBatchRunAuto(v: boolean)                 { s.batchRunAuto = v;         schedule(); }
  function setStartRecapAuto(v: boolean)               { s.startRecapAuto = v;       schedule(); }
  function setNativeNotifyFile(v: boolean)             { s.nativeNotifyFile = v;     schedule(); }
  function setNativeNotifyBatch(v: boolean)            { s.nativeNotifyBatch = v;    schedule(); }

  // ─── Attribution automatique des préréglages ──────────────────────────────

  function setAutoPresetEnabled(v: boolean) {
    s.autoPresetEnabled = v;
    schedule();
  }
  function setAutoPresetRules(rules: AutoPresetRule[]) {
    s.autoPresetRules = rules.map((r) => ({ ...r }));
    schedule();
  }
  function setAutoFallbackPreset(id: string | null) {
    s.autoFallbackPresetId = id || null;
    schedule();
  }
  function resetAutoPresetRules() {
    s.autoPresetRules = defaultAutoRules();
    s.autoFallbackPresetId = null;
    schedule();
  }

  // ─── Sélection automatique des pistes ─────────────────────────────────────

  function setAutoTracksEnabled(v: boolean) {
    s.autoTracksEnabled = v;
    schedule();
  }
  function setAutoTrackRules(rules: TrackRule[]) {
    s.autoTrackRules = rules.map((r) => ({
      ...r,
      conditions: r.conditions.map((c) => ({ ...c })),
      audio: r.audio ? [...r.audio] : null,
      subs: r.subs ? [...r.subs] : null,
    }));
    schedule();
  }
  /** Sous-titres « par défaut » : exceptions selon le type de contenu. */
  function setDefaultSubRules(v: DefaultSubRulesState) {
    s.defaultSubRules = cloneDefaultSubRules(v);
    markCustom();
    schedule();
  }
  function resetAutoTrackRules() {
    s.autoTrackRules = defaultTrackRules();
    schedule();
  }


  // ─── Nommage ──────────────────────────────────────────────────────────────

  function setSeasonEpisodeFormat(v: SeasonEpisodeFormat) { s.seasonEpisodeFormat = v; namingChanged(); }
  function setEpisodeFormat(v: EpisodeOnlyFormat)  { s.episodeFormat = v;    namingChanged(); }
  function setTagOrder(v: TagId[])                 { s.tagOrder = v;         namingChanged(); }
  function setDisabledTags(v: Set<TagId>)          { s.disabledTags = v;     namingChanged(); }
  function setResolutionCase(v: ResolutionCase)    { s.resolutionCase = v;   namingChanged(); }
  function setTitleCase(v: TitleCaseMode)          { s.titleCase = v;        namingChanged(); }
  function setTitleSource(v: TitleSource)          { s.titleSource = v;      namingChanged(); }
  function setTmdbIdInName(v: boolean)             { s.tmdbIdInName = v;     namingChanged(); }
  function setTmdbYearFallback(v: boolean)         { s.tmdbYearFallback = v; namingChanged(); }
  function setCodecFormat(v: CodecFormat)          { s.codecFormat = v;      namingChanged(); }
  function setSourceCase(v: SourceCase)            { s.sourceCase = v;       namingChanged(); }
  function setYearFormat(v: YearFormat)            { s.yearFormat = v;       namingChanged(); }
  function setWebSourceFormat(v: WebSourceFormat)  { s.webSourceFormat = v;  namingChanged(); }
  function setDcpSourceFormat(v: DcpSourceFormat)  { s.dcpSourceFormat = v;  namingChanged(); }
  function setTagSeparator(v: TagSeparator)        { s.tagSeparator = v;     namingChanged(); }
  function setProviderCase(v: ProviderCase)        { s.providerCase = v;     namingChanged(); }
  function setTeam(v: string)                      { s.team = v;             namingChanged(); }
  function setKeepJapaneseVer(v: boolean)          { s.keepJapaneseVer = v;  namingChanged(); }
  function setStripAccents(v: boolean)             { s.stripAccents = v;     namingChanged(); }
  function setBitDepthFormat(v: BitDepthFormat)    { s.bitDepthFormat = v;   namingChanged(); }
  function setAudioCodecStyle(v: AudioCodecStyle)  { s.audioCodecStyle = v;  namingChanged(); }
  function setNamingTemplate(kind: MediaKind, tpl: string) {
    s.namingTemplates = { ...s.namingTemplates, [kind]: tpl };
    namingChanged();
  }
  function resetNamingTemplate(kind: MediaKind) {
    s.namingTemplates = { ...s.namingTemplates, [kind]: DEFAULT_TEMPLATES[kind] };
    namingChanged();
  }
  function setUseTemplate(v: boolean) { s.useTemplate = v; namingChanged(); }

  // ─── Langues ──────────────────────────────────────────────────────────────

  function setDefaultAudioLangs(v: string[])       { s.defaultAudioLangs = v; namingChanged(); }
  function setDefaultSubLangs(v: string[])         { s.defaultSubLangs = v;   namingChanged(); }
  function setKeepUnmatchedSubs(v: boolean)        { s.keepUnmatchedSubs = v; namingChanged(); }
  function setDefaultSubLang(v: string)            { s.defaultSubLang = v;    markCustom(); schedule(); }
  function setDefaultAudioRules(v: DefaultAudioRules) {
    s.defaultAudio = sanitizeDefaultAudioRules(v);
    markCustom();
    schedule();
  }

  function setLangOrder(v: string[]) {
    const seen = new Set<string>();
    const cleaned = v.filter((c) => c && !seen.has(c) && seen.add(c));
    s.langOrder = cleaned.length > 0 ? cleaned : [...LANG_ORDER];
    namingChanged();
  }

  /** Remplace le mapping (assaini : caractères interdits, ids dupliqués, règles vides…). */
  function setLangTagMapping(v: LangTagMapping) {
    s.langTagMapping = sanitizeLangTagMapping(v);
    pushLangTagMapping(s.langTagMapping);
    namingChanged();
  }
  function resetLangTagMapping() { setLangTagMapping(defaultLangTagMapping()); }

  return {
    setCrf, setPreset, setVideoMode, setVideoCodec, setAudioCodecRule, setSubtitleCodecRule,
    setAudioBitrate, setSpatialAq, setTemporalAq, setAqStrength, setMultipass,
    setContainer, setPreserveDv,
    setTitleMode, setEncoderTag, setTrackTitleMode, setChaptersMode, setMetadataMode,
    setAttachmentsMode,
    setVerifyCheckOverride, resetVerifyCheckOverrides, setVerifyEnabled,
    setVerifyDurationTolSecs, setVerifyDurationTolPct,
    setQualityMetric, setQualityThresholdMode, setQualityThreshold,
    setAudioCheckEnabled, setSubtitleStyle, setSizeGuardMode, setSourceAction, setSourceMoveDir, setLibrarySort, patchLibrarySort, setLibraryRule, setLibraryProfiles, setOnOutputExists,
    setSubExtractFormat, setSubExtractNaming, setSubExtractPathMode, setSubExtractCustomPath,
    setShowExtractButton, setBatchSummaryAuto, setBatchRunAuto, setStartRecapAuto, setNativeNotifyFile, setNativeNotifyBatch,
    setAutoPresetEnabled, setAutoPresetRules, setAutoFallbackPreset, resetAutoPresetRules,
    setAutoTracksEnabled, setAutoTrackRules, resetAutoTrackRules, setDefaultSubRules,
    setSeasonEpisodeFormat, setEpisodeFormat, setTagOrder, setDisabledTags, setResolutionCase,
    setTitleCase, setTitleSource, setTmdbIdInName, setTmdbYearFallback, setCodecFormat, setSourceCase, setYearFormat, setWebSourceFormat, setDcpSourceFormat,
    setTagSeparator, setProviderCase, setTeam, setKeepJapaneseVer, setStripAccents, setBitDepthFormat, setAudioCodecStyle,
    setNamingTemplate, resetNamingTemplate, setUseTemplate,
    setDefaultAudioLangs, setDefaultSubLangs, setKeepUnmatchedSubs, setDefaultSubLang, setDefaultAudioRules,
    setLangOrder, setLangTagMapping, resetLangTagMapping,
  };
}
