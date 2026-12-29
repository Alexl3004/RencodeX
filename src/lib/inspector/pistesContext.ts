// pistesContext.ts — contexte et vues de l'onglet Pistes (lot B2b-3a). Pur : aucun store, aucun Svelte.
//
// `buildTrackContext` reproduit À L'IDENTIQUE le bloc `ctx_` de l'ancien `TrackPanel.svelte` (mêmes
// sources, mêmes règles) ; l'état lu dans `encoder` arrive par `TrackEnv`, construit par PistesTab.
// `derivePistesViews` en tire les vues « après » (état réel de la sortie) et « avant » (source brute).

import type { AppFile, FileTrackEdits } from "#lib/stores/types";
import type { EncodeSettings } from "#lib/stores/encoding/filePreset";
import { EMPTY_TRACK_EDITS, type AttrFlag } from "#lib/stores/encoding/trackEdits";
import { resolveAudioRules, resolveSubtitleRules } from "#lib/stores/encoding/jobBuilder";
import { defaultSubLangFor } from "#lib/stores/encoding/autoDefaultSub";
import { detectAudioContentKind } from "#lib/stores/encoding/defaultAudio";
import { detectProfileKey } from "#lib/stores/encoding/contentProfiles";
import {
  deriveTrackViews,
  deriveTracksForFile,
  outputDefault,
  trackAttr,
  trackFlag,
  type TrackContext,
  type TrackModel,
  type TrackView,
} from "./tracksModel";
import { toggleAttrEdits, toggleDefaultEdits, toggleForcedEdits } from "./tracksEdits";
import type { TrackFlag } from "./pisteCardModel";
import type { StreamInfo } from "#lib/stores/types";

/** Ce que PistesTab lit dans `encoder` pour UN fichier. */
export interface TrackEnv {
  /** `encoder.trackEdits[file.path]` (absent = aucune correction). */
  edits: FileTrackEdits | undefined;
  /** `encoder.audioOverrides[file.path]` / `encoder.subOverrides[file.path]`. */
  audioLangOv: Readonly<Record<string, string>> | undefined;
  subLangOv: Readonly<Record<string, string>> | undefined;
  /** `encoder.regionOverrides[file.path]` (régions corrigées à la main : audio et sous-titres). */
  regionOv?: Readonly<Record<string, string>> | undefined;
  /** Sélection effective du fichier : choix manuel > règle de pistes > globale (`encoder.audioSelFor(file)`). */
  audioSel: ReadonlySet<string>;
  subSel: ReadonlySet<string>;
  /** Langues demandées sans correspondance dans le fichier (`encoder.trackSelFor(...).unmatched`). */
  audioUnmatched?: ReadonlySet<string>;
  subUnmatched?: ReadonlySet<string>;
  /** `encoder.fileSettings(file)`. */
  settings: EncodeSettings;
  /** `encoder.subtitleCodecRules`. */
  subtitleCodecRules: Parameters<typeof resolveSubtitleRules>[1];
  langLabel: (code: string) => string;
}

export function buildTrackContext(file: AppFile, env: TrackEnv): TrackContext {
  return {
    streams: file.streams,
    extras: file.stream_extras,
    edits: env.edits ?? EMPTY_TRACK_EDITS,
    audioLangOv: env.audioLangOv,
    subLangOv: env.subLangOv,
    regionOv: env.regionOv,
    audioSel: env.audioSel,
    subSel: env.subSel,
    audioUnmatched: env.audioUnmatched,
    subUnmatched: env.subUnmatched,
    audioRules: resolveAudioRules(file.streams, env.settings.audioCodecRules),
    subRules: resolveSubtitleRules(file.streams, env.subtitleCodecRules),
    // Sous-titres « par défaut » résolus pour CE fichier (exception selon son type, sinon valeur commune).
    settings: { ...env.settings, defaultSubLang: defaultSubLangFor(env.settings, file.streams, detectProfileKey(file)) },
    externalSubLangs: (file.external_subs ?? []).map((e) => e.language),
    externalSubTitles: (file.external_subs ?? []).map((e) => e.title ?? ""),
    externalSubDefaults: (file.external_subs ?? []).map((e) => e.default),
    contentKind: detectAudioContentKind(file),
    langLabel: env.langLabel,
  };
}

/**
 * Contexte « source » : le fichier tel qu'importé — ni correction manuelle, ni langue corrigée, ni
 * règle de codec, ni piste par défaut automatique, titres conservés. Sert à calculer la vue « Avant » (et le diff).
 */
export function sourceContext(ctx: TrackContext): TrackContext {
  return {
    ...ctx,
    edits: EMPTY_TRACK_EDITS,
    audioLangOv: undefined,
    subLangOv: undefined,
    regionOv: undefined,
    externalSubDefaults: undefined,
    audioRules: {},
    subRules: {},
    settings: {
      ...ctx.settings,
      trackTitleMode: "keep",
      defaultAudioRules: { ...ctx.settings.defaultAudioRules, enabled: false },
      defaultSubLang: "",
    },
  };
}

export interface PistesViews {
  model: TrackModel;
  /** Vues de la sortie, dans l'ordre d'affichage (vidéo, audio, sous-titres). */
  after: TrackView[];
  /** Vues de la source, par index de flux. Toutes « incluses », sans avertissement (état source). */
  before: Map<number, TrackView>;
}

export function derivePistesViews(ctx: TrackContext): PistesViews {
  const model = deriveTracksForFile(ctx);
  const after = deriveTrackViews(ctx, model);
  const sctx = sourceContext(ctx);
  const sourceViews = deriveTrackViews(sctx, deriveTracksForFile(sctx));
  const before = new Map(sourceViews.map((v) => [v.index, { ...v, included: true, warned: false }]));
  return { model, after, before };
}

/** Messages d'avertissement d'UNE piste (ceux de `trackWarnings.ts`, via le modèle). */
export function trackWarningMessages(model: TrackModel, view: Pick<TrackView, "index" | "kind">): string[] {
  if (view.kind === "video") return [];
  return model.warnings[view.kind].filter((w) => w.indexes.includes(view.index)).map((w) => w.message);
}

const ATTR_OF: Partial<Record<TrackFlag, AttrFlag>> = {
  commentary: "commentary",
  original: "original",
  sdh: "hearing_impaired",
  ad: "visual_impaired",
};

/**
 * Nouvelles corrections pour « le drapeau `flag` de la piste `s` passe à `value` ». La carte émet des
 * valeurs absolues, `tracksEdits` des bascules : on ne bascule que si la valeur diffère.
 * `null` = rien à écrire (déjà à cette valeur, ou piste vidéo : pas de drapeau éditable).
 */
export function planFlagEdit(
  ctx: TrackContext,
  model: TrackModel,
  s: StreamInfo,
  flag: TrackFlag,
  value: boolean,
): FileTrackEdits | null {
  if (s.codec_type === "video") return null;
  const attr = ATTR_OF[flag];
  const current = attr
    ? trackAttr(s, attr, ctx)
    : flag === "default" ? outputDefault(s, ctx, model) : trackFlag(s, "forced", ctx);
  if (current === value) return null;
  if (attr) return toggleAttrEdits(ctx, s, attr);
  if (flag === "forced") return toggleForcedEdits(ctx, s);
  const group = s.codec_type === "audio" ? model.audio : model.subtitle;
  return toggleDefaultEdits(ctx, s, group);
}
