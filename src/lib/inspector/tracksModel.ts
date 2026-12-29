// tracksModel.ts — modèle pur de l'onglet « Pistes » de l'inspecteur (lot B2a).
//
// Extrait de `TrackPanel.svelte` SANS changement de comportement : mêmes règles, mêmes résultats.
// Aucune dépendance Svelte / Tauri / store. Tout ce qui vient de l'état de l'application (corrections,
// surcharges de langue, sélections de langues, règles de codec, réglages effectifs) arrive par
// `TrackContext`, construit par le composant à partir de `encoder`.
//
// Les corrections manuelles restent dans `stores/encoding/trackEdits.ts` (source de vérité, non dupliquée) :
// ce module ne fait que LIRE (dérivations). Les écritures sont dans `tracksEdits.ts`.

import type {
  AudioCodec,
  FileTrackEdits,
  MediaKind,
  StreamExtra,
  StreamInfo,
  SubtitleTargetCodec,
} from "#lib/stores/types";
import type { EncodeSettings } from "#lib/stores/encoding/filePreset";
import {
  autoIncludedIndexes,
  effectiveAudio,
  includedIndexes,
  orderedIndexes,
  shownAttrFlag,
  shownFlag,
  sourceFlags,
  trackDelayMs,
  videoLanguage,
  type AttrFlag,
  type TrackKind,
} from "#lib/stores/encoding/trackEdits";
import { autoTrackTitle, CHANNELS } from "#lib/stores/encoding/trackTitles";
import { pickDefaultAudio } from "#lib/stores/encoding/defaultAudio";
import { pickDefaultSubtitle } from "#lib/stores/encoding/autoDefaultSub";
import {
  DEFAULT_SUB_NONE,
  subDefaultIsAutomatic,
  trackWarnings,
  type TrackWarning,
  type WarnTrack,
} from "#lib/stores/encoding/trackWarnings";

// ── Types d'entrée ───────────────────────────────────────────────────────────

/** Règle de codec audio d'une piste (miroir de `resolveAudioRules`). */
export type AudioRuleView = { action: "copy" | "reencode"; targetCodec: AudioCodec };
/** Règle de codec de sous-titre d'une piste (miroir de `resolveSubtitleRules`). */
export type SubRuleView = { action: "copy" | "convert"; targetCodec: SubtitleTargetCodec };

/** Réglages effectifs réellement lus par le panneau de pistes. */
export type TrackSettings = Pick<
  EncodeSettings,
  "trackTitleMode" | "videoMode" | "videoCodec" | "defaultAudioRules" | "defaultSubLang"
>;

/** Tout ce qu'il faut pour dériver l'affichage des pistes d'UN fichier. */
export interface TrackContext {
  streams: readonly StreamInfo[];
  extras: readonly StreamExtra[] | undefined;
  /** Corrections manuelles du fichier (`EMPTY_TRACK_EDITS` si aucune). */
  edits: FileTrackEdits;
  /** Langues corrigées à la main, par index de flux (audio / sous-titres). */
  audioLangOv: Readonly<Record<string, string>> | undefined;
  subLangOv: Readonly<Record<string, string>> | undefined;
  /** Régions corrigées à la main (audio et sous-titres), par index de flux ("" = aucune région, imposé). */
  regionOv?: Readonly<Record<string, string>> | undefined;
  /** Langues cochées (sélection propre au fichier, sinon globale). */
  audioSel: ReadonlySet<string>;
  subSel: ReadonlySet<string>;
  /** Langues demandées dont aucune n'est dans le fichier : toutes les pistes de ce type sont gardées. Absent sinon. */
  audioUnmatched?: ReadonlySet<string>;
  subUnmatched?: ReadonlySet<string>;
  audioRules: Readonly<Record<string, AudioRuleView>>;
  subRules: Readonly<Record<string, SubRuleView>>;
  settings: TrackSettings;
  /** Langues des sous-titres externes du fichier (comptent pour le sous-titre par défaut). */
  externalSubLangs: readonly string[];
  /** Titres de ces sous-titres externes, dans le même ordre (absent = sans titre). */
  externalSubTitles?: readonly string[];
  /** Leur étoile posée à la main, dans le même ordre (`undefined` = règle automatique). */
  externalSubDefaults?: readonly (boolean | undefined)[];
  /** Type de contenu du fichier, lu par les règles « audio par défaut ». */
  contentKind: MediaKind;
  langLabel: (code: string) => string;
}

export const AUDIO_CODEC_LABEL: Record<AudioCodec, string> = { aac: "AAC", ac3: "AC-3", opus: "Opus" };

export const kindOf = (s: Pick<StreamInfo, "codec_type">): TrackKind =>
  s.codec_type === "audio" ? "audio" : "subtitle";

// ── Lectures par piste ───────────────────────────────────────────────────────

/** Langue EFFECTIVE d'une piste (correction manuelle, sinon source). */
export function trackLang(s: StreamInfo, ctx: TrackContext): string {
  const ov = s.codec_type === "audio" ? ctx.audioLangOv : ctx.subLangOv;
  return ov?.[s.index] ?? s.language;
}

/** La langue a été corrigée à la main (≠ langue lue dans la source). */
export function trackLangOverridden(s: StreamInfo, ctx: TrackContext): boolean {
  return trackLang(s, ctx) !== s.language;
}

/**
 * Région EFFECTIVE d'une piste ("FR", "CA"… ou "") : correction manuelle (audio, sous-titres), sinon région
 * détectée par le backend. Même règle que le nommage (`effectiveLangs`) : une correction "" efface la région.
 */
export const hasRegion = (s: Pick<StreamInfo, "codec_type">): boolean => s.codec_type === "audio" || s.codec_type === "subtitle";

export function trackRegion(s: StreamInfo, ctx: TrackContext): string {
  const ov = hasRegion(s) ? ctx.regionOv : undefined;
  const r = ov && String(s.index) in ov ? ov[String(s.index)] : (s.region ?? "");
  return r.trim().toUpperCase();
}

/** Titre AUTOMATIQUE : celui que la sortie aura sans correction. */
export function trackAutoTitle(s: StreamInfo, ctx: TrackContext): string {
  return autoTrackTitle(s, {
    lang: trackLang(s, ctx),
    region: trackRegion(s, ctx),
    mode: ctx.settings.trackTitleMode,
    videoMode: ctx.settings.videoMode,
    videoCodec: ctx.settings.videoCodec,
    audioRule: ctx.audioRules[String(s.index)],
    subtitleRule: ctx.subRules[String(s.index)],
  });
}

/** Titre EFFECTIF en sortie (correction manuelle, sinon titre automatique). */
export function trackTitle(s: StreamInfo, ctx: TrackContext): string {
  return ctx.edits.edits[String(s.index)]?.title ?? trackAutoTitle(s, ctx);
}

/** Infobulle de l'origine du titre (imposé / mis à jour selon le profil / source). */
export function trackTitleHint(s: StreamInfo, ctx: TrackContext): string {
  if (ctx.edits.edits[String(s.index)]?.title !== undefined) return "Titre imposé à la main";
  const auto = trackAutoTitle(s, ctx);
  return auto !== (s.title ?? "") ? `Mis à jour selon le profil (source : « ${s.title ?? ""} »)` : "Titre de la source";
}

/**
 * Drapeau « défaut » / « forcé » : correction manuelle, sinon source. « Défaut » ignore ici les règles
 * automatiques : pour la valeur écrite dans la sortie, lire `outputDefault`.
 */
export function trackFlag(s: StreamInfo, field: "default" | "forced", ctx: TrackContext): boolean {
  return shownFlag(ctx.edits.edits[String(s.index)], field, sourceFlags(ctx.extras, s.index));
}

/** Drapeau d'attribut (SDH, audiodescription, commentaire, langue originale) tel que sorti. */
export function trackAttr(s: StreamInfo, attr: AttrFlag, ctx: TrackContext): boolean {
  return shownAttrFlag(ctx.edits.edits[String(s.index)], attr, ctx.extras, s.index);
}

export function trackDelay(s: StreamInfo, ctx: TrackContext): number {
  return trackDelayMs(ctx.edits.edits[String(s.index)], s.codec_type);
}

export function trackEdited(s: StreamInfo, ctx: TrackContext): boolean {
  return ctx.edits.edits[String(s.index)] !== undefined;
}

/** Normalisation du volume demandée sur cette piste. */
export function trackNormalized(s: StreamInfo, ctx: TrackContext): boolean {
  return s.codec_type === "audio" && ctx.edits.edits[String(s.index)]?.normalize === true;
}

export interface OutputTech {
  text: string;
  /** La piste est ré-encodée / convertie (le codec affiché diffère de la source). */
  changed: boolean;
  title: string;
}

/**
 * Codec de la piste DANS LA SORTIE (onglet « Après ») : celui de la source si la piste est copiée,
 * sinon le codec cible de la règle du profil / de la correction de la piste (AC3 → AAC…).
 */
export function trackOutputTech(s: StreamInfo, ctx: TrackContext): OutputTech {
  const source = s.codec_name.toUpperCase();
  let codec = source;
  if (s.codec_type === "video") {
    // Vidéo ré-encodée par le profil : codec cible (le codec « copy » garde celui de la source).
    if (ctx.settings.videoMode === "encode") codec = ctx.settings.videoCodec === "h264" ? "H264" : "HEVC";
  } else if (s.codec_type === "audio") {
    const rule = ctx.audioRules[String(s.index)];
    if (rule) {
      const eff = effectiveAudio(ctx.edits.edits[String(s.index)], rule);
      if (eff.action === "reencode") codec = AUDIO_CODEC_LABEL[eff.targetCodec];
    }
  } else if (s.codec_type === "subtitle") {
    const rule = ctx.subRules[String(s.index)];
    if (rule && rule.action !== "copy") codec = rule.targetCodec.toUpperCase();
  }
  const parts = [codec];
  if (s.codec_type === "audio" && s.channels) parts.push(CHANNELS[s.channels] ?? `${s.channels} ch`);
  const changed = codec !== source;
  return {
    text: parts.join(" · "),
    changed,
    title: changed ? `Ré-encodé : ${source} (source) → ${codec}` : `Copié tel quel (${source})`,
  };
}

// ── Modèle d'un fichier ──────────────────────────────────────────────────────

/** Pistes d'un type dans l'ordre de SORTIE voulu (ordre corrigé à la main compris). */
export function orderedRows(streams: readonly StreamInfo[], kind: TrackKind, order: readonly number[]): StreamInfo[] {
  return orderedIndexes(streams, kind, order)
    .map((i) => streams.find((s) => s.index === i))
    .filter((s): s is StreamInfo => !!s);
}

export interface TrackGroup {
  kind: TrackKind;
  label: string;
  rows: StreamInfo[];
  /** Pistes réellement dans la sortie (cases cochées à la main comprises). */
  incl: Set<number>;
  /** Pistes retenues par la seule règle de langue. */
  auto: Set<number>;
  /** Pistes affichées « par défaut » (voir `defaultIndexes`). */
  defaults: Set<number>;
}

export interface TrackModel {
  video: StreamInfo | undefined;
  audio: TrackGroup;
  subtitle: TrackGroup;
  /** [audio, sous-titres] — même ordre que dans le panneau. */
  groups: TrackGroup[];
  /** Aucune langue ne correspond et rien décidé à la main : le backend inclut tout l'audio. */
  audioFallback: boolean;
  warnings: Record<TrackKind, TrackWarning[]>;
  /** Une règle automatique va trancher alors que la source marque plusieurs pistes « défaut ». */
  autoDefaultHint: Record<TrackKind, boolean>;
  /** Index (flux source) des pistes portant au moins un avertissement. */
  warnedIndexes: Set<number>;
}

/** Le backend désigne-t-il lui-même la piste par défaut de ce groupe ? */
function defaultIsAutomatic(kind: TrackKind, tracks: readonly { lang: string }[], ctx: TrackContext): boolean {
  return kind === "audio"
    ? ctx.settings.defaultAudioRules?.enabled === true
    : subDefaultIsAutomatic(ctx.settings.defaultSubLang, [...tracks.map((t) => t.lang), ...ctx.externalSubLangs]);
}

/** Pistes d'un groupe présentes dans la sortie, telles que les règles « par défaut » les lisent. */
const outputTracks = (g: Pick<TrackGroup, "rows" | "incl">, ctx: TrackContext) =>
  g.rows.filter((s) => g.incl.has(s.index)).map((s) => ({
    index: s.index,
    lang: trackLang(s, ctx),
    region: trackRegion(s, ctx),
    title: ctx.edits.edits[String(s.index)]?.title ?? s.title ?? "",
  }));

/** Rang du sous-titre par défaut automatique parmi les pistes internes puis externes ; mêmes `null` / `undefined` qu'`autoDefaultIndex`. */
function autoDefaultSubRank(tracks: readonly { lang: string; title: string }[], ctx: TrackContext): number | null | undefined {
  const wanted = (ctx.settings.defaultSubLang ?? "").trim();
  if (wanted === "") return undefined;
  if (wanted === DEFAULT_SUB_NONE) return null;
  const external = ctx.externalSubLangs.map((lang, i) => ({ lang, title: ctx.externalSubTitles?.[i] ?? "" }));
  const i = pickDefaultSubtitle([...tracks, ...external], wanted);
  return i < 0 ? undefined : i;
}

/**
 * Piste que les règles automatiques marquent « par défaut » dans un groupe : index de flux, `null` si aucune piste
 * interne ne l'est, `undefined` si les drapeaux de la source sont gardés. Miroir de `audio_auto_disposition` et
 * `subtitle_disposition_args` (Rust), qui lisent le titre de la SOURCE (ou corrigé à la main), pas le titre automatique.
 */
function autoDefaultIndex(g: Pick<TrackGroup, "kind" | "rows" | "incl">, ctx: TrackContext): number | null | undefined {
  const tracks = outputTracks(g, ctx);
  if (tracks.length === 0) return undefined;

  if (g.kind === "audio") {
    const rules = ctx.settings.defaultAudioRules;
    if (!rules?.enabled) return undefined;
    // Comme le backend : langues conservées par la règle de langue, sans les cases cochées à la main.
    const subs = [...autoIncludedIndexes(ctx.streams, "subtitle", ctx.subSel, ctx.subLangOv)]
      .flatMap((i) => ctx.streams.filter((s) => s.index === i).map((s) => trackLang(s, ctx)));
    const pick = pickDefaultAudio(tracks, { kind: ctx.contentKind, subs: [...subs, ...ctx.externalSubLangs] }, rules);
    return pick.index === null ? undefined : tracks[pick.index].index;
  }

  const i = autoDefaultSubRank(tracks, ctx);
  return i == null ? i : (tracks[i]?.index ?? null);
}

/** Sous-titres externes que la sortie marquera « par défaut », dans l'ordre de `externalSubLangs`. */
export function externalDefaults(ctx: TrackContext, subs: Pick<TrackGroup, "rows" | "incl">): boolean[] {
  const manual = ctx.externalSubDefaults ?? [];
  const tracks = outputTracks(subs, ctx);
  const picked = manual.includes(true) || tracks.some((t) => ctx.edits.edits[String(t.index)]?.default === true);
  const auto = picked ? null : autoDefaultSubRank(tracks, ctx);
  return ctx.externalSubLangs.map((_, i) => manual[i] ?? auto === tracks.length + i);
}

/**
 * Pistes marquées « par défaut » : ce que la sortie portera (choix manuel, sinon règle automatique, sinon source).
 * Une piste retirée de la sortie garde sa valeur de source. Miroir de `merge_dispositions` (Rust).
 */
function defaultIndexes(g: Pick<TrackGroup, "kind" | "rows" | "incl">, ctx: TrackContext): Set<number> {
  const manual = (s: StreamInfo) => ctx.edits.edits[String(s.index)]?.default;
  // L'étoile d'un sous-titre ajouté l'emporte (`build_subtitle_section`).
  const external = g.kind === "subtitle" && ctx.externalSubDefaults?.includes(true) === true;
  const manualPick = g.rows.some((s) => g.incl.has(s.index) && manual(s) === true);
  const auto = autoDefaultIndex(g, ctx);
  return new Set(
    g.rows
      .filter((s) => {
        if (external && g.incl.has(s.index)) return false;
        if (!g.incl.has(s.index) || manual(s) !== undefined) return trackFlag(s, "default", ctx);
        if (manualPick) return false;
        return auto === undefined ? trackFlag(s, "default", ctx) : s.index === auto;
      })
      .map((s) => s.index),
  );
}

function buildGroup(kind: TrackKind, label: string, ctx: TrackContext): TrackGroup {
  const sel = kind === "audio" ? ctx.audioSel : ctx.subSel;
  const ov = kind === "audio" ? ctx.audioLangOv : ctx.subLangOv;
  const order = kind === "audio" ? ctx.edits.audio_order : ctx.edits.sub_order;
  const rows = orderedRows(ctx.streams, kind, order);
  const incl = includedIndexes(ctx.streams, kind, sel, ov, ctx.edits);
  return {
    kind,
    label,
    rows,
    incl,
    auto: autoIncludedIndexes(ctx.streams, kind, sel, ov),
    defaults: defaultIndexes({ kind, rows, incl }, ctx),
  };
}

function groupWarnings(g: TrackGroup, ctx: TrackContext): TrackWarning[] {
  const tracks: WarnTrack[] = g.rows
    .filter((s) => g.incl.has(s.index))
    .map((s) => ({
      index: s.index,
      lang: trackLang(s, ctx),
      title: trackTitle(s, ctx),
      isDefault: trackFlag(s, "default", ctx),
      isForced: trackFlag(s, "forced", ctx),
      // « Par défaut » posé à la main : le backend en fait alors la seule piste par défaut.
      defaultManual: ctx.edits.edits[String(s.index)]?.default === true,
      isHearingImpaired: trackAttr(s, "hearing_impaired", ctx),
      isVisualImpaired: trackAttr(s, "visual_impaired", ctx),
      isCommentary: trackAttr(s, "commentary", ctx),
    }));
  return trackWarnings(g.kind, tracks, ctx.langLabel, {
    defaultIsAutomatic: defaultIsAutomatic(g.kind, tracks, ctx),
  });
}

function groupAutoDefaultHint(g: TrackGroup, ctx: TrackContext): boolean {
  const inc = g.rows.filter((s) => g.incl.has(s.index));
  const manual = inc.some((s) => ctx.edits.edits[String(s.index)]?.default === true);
  const flagged = inc.filter((s) => trackFlag(s, "default", ctx)).length;
  return !manual && flagged >= 2 && defaultIsAutomatic(g.kind, inc.map((s) => ({ lang: trackLang(s, ctx) })), ctx);
}

/** Dérive tout ce que le panneau affiche pour un fichier. Pure. */
export function deriveTracksForFile(ctx: TrackContext): TrackModel {
  const video = ctx.streams.find((s) => s.codec_type === "video");
  const audio = buildGroup("audio", "Audio", ctx);
  const subtitle = buildGroup("subtitle", "Sous-titres", ctx);

  const warnings: Record<TrackKind, TrackWarning[]> = {
    audio: groupWarnings(audio, ctx),
    subtitle: groupWarnings(subtitle, ctx),
  };

  return {
    video,
    audio,
    subtitle,
    groups: [audio, subtitle],
    audioFallback:
      ctx.audioUnmatched !== undefined ||
      audio.rows.length > 0 &&
      audio.auto.size === 0 &&
      !audio.rows.some((s) => ctx.edits.edits[String(s.index)]?.included !== undefined),
    warnings,
    autoDefaultHint: { audio: groupAutoDefaultHint(audio, ctx), subtitle: groupAutoDefaultHint(subtitle, ctx) },
    warnedIndexes: new Set(Object.values(warnings).flatMap((l) => l.flatMap((w) => w.indexes))),
  };
}

/** Nombre d'avertissements (messages) du fichier — pour les signaux de la table. */
export function trackWarningCount(model: Pick<TrackModel, "warnings">): number {
  return model.warnings.audio.length + model.warnings.subtitle.length;
}

// ── Vue d'une piste ──────────────────────────────────────────────────────────

/** Une piste « résolue » : tous ses réglages EFFECTIFS (corrections appliquées). */
export interface TrackView {
  /** Index de flux source (« ID »). */
  index: number;
  kind: "video" | TrackKind;
  /** Codec de la source, en majuscules. */
  codec: string;
  lang: string;
  langLabel: string;
  langOverridden: boolean;
  /** Région effective ("FR", "CA"… ; "" = aucune) : distingue p. ex. VFF et VFQ. */
  region: string;
  /** Région corrigée à la main (audio et sous-titres). */
  regionOverridden: boolean;
  title: string;
  titleEdited: boolean;
  isDefault: boolean;
  isForced: boolean;
  isCommentary: boolean;
  isOriginal: boolean;
  /** SDH (sourds et malentendants). */
  isSdh: boolean;
  /** AD (audiodescription). */
  isAudioDescription: boolean;
  included: boolean;
  delayMs: number;
  edited: boolean;
  normalized: boolean;
  /** Codec en sortie (« Après »). */
  output: OutputTech;
  warned: boolean;
}

/** Drapeau « défaut » tel que sorti, règles automatiques comprises. */
export function outputDefault(s: StreamInfo, ctx: TrackContext, model: Pick<TrackModel, "audio" | "subtitle">): boolean {
  if (s.codec_type === "video") return trackFlag(s, "default", ctx);
  return (s.codec_type === "audio" ? model.audio : model.subtitle).defaults.has(s.index);
}

/** Vue d'une piste ; `included` vaut toujours `true` pour la vidéo. */
export function deriveTrackView(s: StreamInfo, ctx: TrackContext, model: TrackModel): TrackView {
  const isVideo = s.codec_type === "video";
  const edit = ctx.edits.edits[String(s.index)];
  const lang = isVideo ? videoLanguage(s, edit) : trackLang(s, ctx);
  const attr = (a: AttrFlag): boolean => trackAttr(s, a, ctx);
  return {
    index: s.index,
    kind: isVideo ? "video" : kindOf(s),
    codec: s.codec_name.toUpperCase(),
    lang,
    langLabel: ctx.langLabel(lang),
    langOverridden: isVideo ? edit?.language !== undefined : trackLangOverridden(s, ctx),
    region: isVideo ? "" : trackRegion(s, ctx),
    regionOverridden: hasRegion(s) && ctx.regionOv !== undefined && String(s.index) in ctx.regionOv,
    title: trackTitle(s, ctx),
    titleEdited: edit?.title !== undefined,
    isDefault: outputDefault(s, ctx, model),
    isForced: trackFlag(s, "forced", ctx),
    isCommentary: attr("commentary"),
    isOriginal: attr("original"),
    isSdh: attr("hearing_impaired"),
    isAudioDescription: attr("visual_impaired"),
    included: isVideo ? true : (s.codec_type === "audio" ? model.audio : model.subtitle).incl.has(s.index),
    delayMs: trackDelay(s, ctx),
    edited: edit !== undefined,
    normalized: trackNormalized(s, ctx),
    output: trackOutputTech(s, ctx),
    warned: !isVideo && model.warnedIndexes.has(s.index),
  };
}

/** Toutes les pistes affichées : vidéo, puis audio, puis sous-titres, dans l'ordre d'affichage. */
export function deriveTrackViews(ctx: TrackContext, model: TrackModel): TrackView[] {
  const rows: StreamInfo[] = [...(model.video ? [model.video] : []), ...model.audio.rows, ...model.subtitle.rows];
  return rows.map((s) => deriveTrackView(s, ctx, model));
}

// ── Agrégation ───────────────────────────────────────────────────────────────

export interface TracksAggregate {
  count: number;
  byType: Record<"video" | "audio" | "subtitle", number>;
  /** Pistes par langue effective (« und » compris). */
  byLang: Record<string, number>;
  /** Langues distinctes, « und » / vide exclus, triées. */
  languages: string[];
  /** Nombre de PISTES portant au moins un avertissement. */
  warnings: number;
}

export function aggregateTracks(views: readonly TrackView[]): TracksAggregate {
  const byType = { video: 0, audio: 0, subtitle: 0 };
  const byLang: Record<string, number> = {};
  for (const v of views) {
    byType[v.kind]++;
    const key = v.lang.trim() === "" ? "und" : v.lang;
    byLang[key] = (byLang[key] ?? 0) + 1;
  }
  return {
    count: views.length,
    byType,
    byLang,
    languages: Object.keys(byLang).filter((l) => l !== "und").sort(),
    warnings: views.filter((v) => v.warned).length,
  };
}

/** « 5 pistes · 2 langues · 1 avertissement » (la partie avertissements disparaît à zéro). */
export function trackSummaryLine(agg: TracksAggregate): string {
  const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
  const parts = [plural(agg.count, "piste"), plural(agg.languages.length, "langue")];
  if (agg.warnings > 0) parts.push(plural(agg.warnings, "avertissement"));
  return parts.join(" · ");
}

// ── Sélection multiple : valeurs communes ────────────────────────────────────

/** Valeur commune d'une liste (null si vide ou si les valeurs diffèrent) — pré-remplit les champs groupés. */
export function sharedValue<T>(values: readonly T[]): T | null {
  return values.length > 0 && values.every((v) => v === values[0]) ? values[0] : null;
}

/** « 2 audio · 1 sous-titre » pour la barre d'actions groupées. */
export function bulkSummaryText(targets: readonly Pick<StreamInfo, "codec_type">[]): string {
  const a = targets.filter((s) => kindOf(s) === "audio").length;
  const s = targets.filter((x) => kindOf(x) === "subtitle").length;
  return [a ? `${a} audio` : "", s ? `${s} sous-titre${s > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ");
}
