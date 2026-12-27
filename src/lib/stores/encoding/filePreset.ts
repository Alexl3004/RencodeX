// filePreset.ts
// Préréglage d'encodage propre à un fichier : fusionne les réglages globaux et
// ceux d'un `EncodePreset` pour produire les réglages EFFECTIFS d'un fichier.
// Pur (aucune dépendance Svelte / Tauri) → testable seul.
// Écriture : prefs.settingsFor() · lecture : buildJob, noms de sortie, estimations, UI.
//
// Périmètre : seuls les réglages qui décident COMMENT un fichier est encodé sont
// surchargés (vidéo, audio, conteneur, métadonnées de sortie, piste par défaut). Les langues à garder
// (déjà par fichier) et le nommage (global) ne sont jamais touchés.

import type {
  AttachmentsMode,
  AudioCodecRules,
  ChaptersMode,
  MetadataMode,
  ContainerFormat,
  EncodePreset,
  EncoderTagMode,
  MultipassMode,
  TitleMode,
  TrackTitleMode,
  VideoCodec,
  VideoMode,
} from "../types";
import { normalizeVideoCodec } from "../types";
import { cloneDefaultAudioRules, type DefaultAudioRules } from "./defaultAudio";
import { cloneDefaultSubRules, type DefaultSubRulesState } from "./autoDefaultSub";

/** Réglages d'encodage effectifs d'un fichier. */
export interface EncodeSettings {
  crf:               number;
  preset:            string;
  videoMode:         VideoMode;
  /** Codec du réencodage NVENC (HEVC par défaut). */
  videoCodec:        VideoCodec;
  audioCodecRules:   AudioCodecRules;
  audioBitrate:      number;
  spatialAq:         boolean;
  temporalAq:        boolean;
  aqStrength:        number;
  multipass:         MultipassMode;
  /** Préserver Dolby Vision au réencodage. */
  preserveDv:        boolean;
  container:         ContainerFormat;
  /** Sous-titres « par défaut » communs (ligne « Tous les autres ») ; un fichier passe d'abord par `defaultSubRules`. */
  defaultSubLang:    string;
  /** Exceptions selon le type de contenu (facultatif : absent = aucune). Voir `defaultSubLangFor`. */
  defaultSubRules?:  DefaultSubRulesState;
  defaultAudioRules: DefaultAudioRules;
  /** Titre du fichier de sortie (conservé / vidé / nom nettoyé). */
  titleMode:         TitleMode;
  /** Mention « encodeur » de la sortie (FFmpeg / RenCodeX / supprimée). */
  encoderTag:        EncoderTagMode;
  /** Titres des pistes audio (conservés / effacés / normalisés). */
  trackTitleMode:    TrackTitleMode;
  /** Chapitres (conservés / supprimés). */
  chaptersMode:      ChaptersMode;
  /** Tags globaux (conservés / effacés / titre seul). */
  metadataMode:      MetadataMode;
  /** Pièces jointes : polices ASS, jaquette (conservées / supprimées). */
  attachmentsMode:   AttachmentsMode;
}

/** Applique `p` sur `base` ; les champs optionnels absents du préréglage sont conservés. */
export function overlayPreset(base: EncodeSettings, p: EncodePreset | null | undefined): EncodeSettings {
  if (!p) return base;
  return {
    crf:             p.crf,
    preset:          p.preset,
    videoMode:       p.videoMode,
    videoCodec:      normalizeVideoCodec(p.videoCodec),   // ancien préréglage sans le champ → HEVC
    audioCodecRules: { ...p.audioCodecRules },
    audioBitrate:    p.audioBitrate,
    spatialAq:       p.spatialAq,
    temporalAq:      p.temporalAq,
    aqStrength:      p.aqStrength,
    multipass:       p.multipass,
    preserveDv:      p.preserveDv ?? base.preserveDv,
    container:       p.container ?? base.container,
    defaultSubLang:  p.defaultSubLang ?? base.defaultSubLang,
    defaultSubRules: p.defaultSubRules !== undefined ? cloneDefaultSubRules(p.defaultSubRules) : base.defaultSubRules,
    defaultAudioRules:
      p.defaultAudioRules !== undefined
        ? cloneDefaultAudioRules(p.defaultAudioRules)
        : base.defaultAudioRules,
    titleMode:       p.titleMode  ?? base.titleMode,
    encoderTag:      p.encoderTag ?? base.encoderTag,
    trackTitleMode:  p.trackTitleMode ?? base.trackTitleMode,
    chaptersMode:    p.chaptersMode   ?? base.chaptersMode,
    metadataMode:    p.metadataMode    ?? base.metadataMode,
    attachmentsMode: p.attachmentsMode ?? base.attachmentsMode,
  };
}

/** Réglages d'un fichier qui a les siens. `base` complète un champ ajouté depuis leur enregistrement (ancienne session). */
export function overlayFileSettings(base: EncodeSettings, own: EncodeSettings | null | undefined): EncodeSettings {
  return own ? { ...base, ...own } : base;
}

/** Libellé d'un fichier qui a ses propres paramètres, et sa valeur dans les listes et filtres de préréglages. */
export const CUSTOM_LABEL = "Personnalisé";
export const CUSTOM_PRESET = "__custom__";

/** Options d'une liste de préréglages : « Par défaut » (valeur ""), puis chacun avec ce qu'il fait. */
export function presetSelectOptions(
  presets: readonly Pick<EncodePreset, "id" | "label" | "videoMode" | "videoCodec" | "crf" | "preset">[],
  globalLabel: string,
): { value: string; label: string; hint: string }[] {
  return [
    { value: "", label: `Par défaut (${globalLabel})`, hint: "réglage global" },
    ...presets.map((p) => {
      const codec = presetCodecBadge(p);
      return { value: p.id, label: p.label, hint: codec ? `${codec} · ${presetSummary(p)}` : "copie vidéo" };
    }),
  ];
}

/** Préréglage commun affiché dans un menu : `null` = mixte, "" = par défaut, `CUSTOM_PRESET` ou un id. */
export function presetMenuValue(current: string | null, presets: readonly { id: string; label: string }[]): string | undefined {
  if (current === null) return "Mixte";
  if (current === "") return "Par défaut";
  return current === CUSTOM_PRESET ? CUSTOM_LABEL : presets.find((p) => p.id === current)?.label;
}

/** Situation d'un fichier vis-à-vis des préréglages. */
export type FilePresetState =
  | { kind: "custom"; settings: EncodeSettings }         // paramètres propres au fichier : aucun préréglage ne s'applique
  | { kind: "global" }                                   // aucun préréglage propre : réglages globaux
  | { kind: "preset"; preset: EncodePreset }             // préréglage valide
  | { kind: "missing"; id: string };                     // préréglage supprimé ou masqué depuis

export function resolveFilePreset(
  presetId: string | null | undefined,
  presets: readonly EncodePreset[],
  own?: EncodeSettings | null,
): FilePresetState {
  if (own) return { kind: "custom", settings: own };
  if (!presetId) return { kind: "global" };
  const preset = presets.find((p) => p.id === presetId);
  return preset ? { kind: "preset", preset } : { kind: "missing", id: presetId };
}

/** Badge de codec d'un préréglage : « H.265 » / « H.264 », ou null en copie (aucun réencodage). */
export function presetCodecBadge(p: Pick<EncodePreset, "videoMode" | "videoCodec">): "H.265" | "H.264" | null {
  if (p.videoMode === "copy") return null;
  return p.videoCodec === "h264" ? "H.264" : "H.265";
}

/** Courte description d'un préréglage pour l'infobulle : « CQ 24 · P7 » ou « Copie vidéo ». */
export function presetSummary(p: Pick<EncodePreset, "crf" | "preset" | "videoMode">): string {
  return p.videoMode === "copy" ? "Copie vidéo" : `CQ ${p.crf} · ${p.preset.toUpperCase()}`;
}

/**
 * Texte de la cellule du tableau.
 * `globalLabel` = nom du préréglage global actif (« Custom » s'il est modifié à la main).
 */
export function filePresetCell(
  state: FilePresetState,
  globalLabel: string,
  globalIcon?: string | null,
): { text: string; title: string; own: boolean; missing: boolean; icon: string | null } {
  switch (state.kind) {
    case "custom":
      return {
        text: CUSTOM_LABEL,
        title: `Paramètres propres à ce fichier — ${presetSummary(state.settings)}`,
        own: true,
        missing: false,
        icon: null,
      };
    case "preset":
      return {
        text: state.preset.label,
        title: `Préréglage propre à ce fichier — ${presetSummary(state.preset)}`,
        own: true,
        missing: false,
        icon: state.preset.icon ?? null,
      };
    case "missing":
      return {
        text: globalLabel,
        title: "Le préréglage choisi pour ce fichier n'existe plus : les réglages globaux s'appliquent.",
        own: false,
        missing: true,
        icon: globalIcon ?? null,
      };
    default:
      return {
        text: globalLabel,
        title: "Réglages globaux (préréglage actif)",
        own: false,
        missing: false,
        icon: globalIcon ?? null,
      };
  }
}