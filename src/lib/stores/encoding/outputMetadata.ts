// outputMetadata.ts
// Métadonnées du fichier de sortie : titre + mention « encodeur » + titres des pistes audio + chapitres
// + tags globaux + pièces jointes.
// Pur (aucune dépendance Svelte / Tauri) → testable seul.
// Utilisé par : le groupe Conteneur de l'éditeur de préréglage, la comparaison de préréglages, la validation
// des préférences et des préréglages (valeurs inconnues → défaut sûr).
//
// ⚠ Pendant Rust : `title_metadata_args` / `encoder_*_args` dans `services/media.rs`.
//   `audio_title_args` / `chapters_map_value` pour les titres de pistes et les chapitres,
//   `metadata_map_args` / `kept_source_title_args` / `attachments_map_args` pour les tags globaux et les pièces jointes.
//   Les valeurs de `TitleMode` / `EncoderTagMode` / `TrackTitleMode` / `ChaptersMode` sont celles du contrat `EncodeJob`.

import {
  ATTACHMENTS_MODES,
  METADATA_MODES,
  CHAPTERS_MODES,
  ENCODER_TAG_MODES,
  TITLE_MODES,
  TRACK_TITLE_MODES,
  type AttachmentsMode,
  type MetadataMode,
  type ChaptersMode,
  type EncoderTagMode,
  type TitleMode,
  type TrackTitleMode,
} from "../types";

/** Défauts = comportement historique de l'application (rétrocompatibilité). */
export const DEFAULT_TITLE_MODE: TitleMode = "keep";
export const DEFAULT_ENCODER_TAG: EncoderTagMode = "ffmpeg";
export const DEFAULT_TRACK_TITLE_MODE: TrackTitleMode = "keep";
export const DEFAULT_CHAPTERS_MODE: ChaptersMode = "keep";
export const DEFAULT_METADATA_MODE: MetadataMode = "keep";
/**
 * « keep » : sans leurs polices jointes, les sous-titres ASS conservés s'affichent dans une police de repli (styles
 * perdus). L'ancien défaut « remove » reste choisi chez qui l'avait déjà enregistré. Ignoré en MP4.
 */
export const DEFAULT_ATTACHMENTS_MODE: AttachmentsMode = "keep";

/** Texte écrit dans le tag `encoder` des pistes encodées (mode « rencodex »). */
export const ENCODER_BRAND = "RenCodeX";

export function isTitleMode(v: unknown): v is TitleMode {
  return typeof v === "string" && (TITLE_MODES as readonly string[]).includes(v);
}

export function isEncoderTagMode(v: unknown): v is EncoderTagMode {
  return typeof v === "string" && (ENCODER_TAG_MODES as readonly string[]).includes(v);
}

/** Valeur valide ou défaut sûr (anciennes configs, fichier importé abîmé). */
export function isTrackTitleMode(v: unknown): v is TrackTitleMode {
  return typeof v === "string" && (TRACK_TITLE_MODES as readonly string[]).includes(v);
}

export function isChaptersMode(v: unknown): v is ChaptersMode {
  return typeof v === "string" && (CHAPTERS_MODES as readonly string[]).includes(v);
}

export function isMetadataMode(v: unknown): v is MetadataMode {
  return typeof v === "string" && (METADATA_MODES as readonly string[]).includes(v);
}

export function isAttachmentsMode(v: unknown): v is AttachmentsMode {
  return typeof v === "string" && (ATTACHMENTS_MODES as readonly string[]).includes(v);
}

export function sanitizeMetadataMode(v: unknown): MetadataMode {
  return isMetadataMode(v) ? v : DEFAULT_METADATA_MODE;
}

export function sanitizeAttachmentsMode(v: unknown): AttachmentsMode {
  return isAttachmentsMode(v) ? v : DEFAULT_ATTACHMENTS_MODE;
}

export function sanitizeTitleMode(v: unknown): TitleMode {
  return isTitleMode(v) ? v : DEFAULT_TITLE_MODE;
}

export function sanitizeEncoderTag(v: unknown): EncoderTagMode {
  return isEncoderTagMode(v) ? v : DEFAULT_ENCODER_TAG;
}

export function sanitizeTrackTitleMode(v: unknown): TrackTitleMode {
  return isTrackTitleMode(v) ? v : DEFAULT_TRACK_TITLE_MODE;
}

export function sanitizeChaptersMode(v: unknown): ChaptersMode {
  return isChaptersMode(v) ? v : DEFAULT_CHAPTERS_MODE;
}

export interface MetadataOption<T extends string> {
  id: T;
  label: string;
  desc: string;
  badge?: string;
}

export const TITLE_OPTIONS: readonly MetadataOption<TitleMode>[] = [
  {
    id: "keep",
    label: "Conserver",
    badge: "Par défaut",
    desc: "Le titre du fichier source est repris tel quel.",
  },
  {
    id: "clear",
    label: "Vider",
    desc: "Aucun titre dans le fichier de sortie : les lecteurs affichent le nom du fichier.",
  },
  {
    id: "cleaned",
    label: "Utiliser le nom nettoyé",
    desc: "Le nom de sortie (sans extension) devient le titre, y compris après renommage manuel.",
  },
];

export const ENCODER_OPTIONS: readonly MetadataOption<EncoderTagMode>[] = [
  {
    id: "ffmpeg",
    label: "Laisser FFmpeg",
    badge: "Par défaut",
    desc: "FFmpeg écrit sa mention habituelle (« Lavf… », « Lavc… »).",
  },
  {
    id: "rencodex",
    label: `Mettre « ${ENCODER_BRAND} »`,
    desc:
      `Remplace la mention « Lavc… » des pistes encodées (vidéo, audio ré-encodé, sous-titres convertis). ` +
      `La mention du fichier (« Lavf… ») est imposée par FFmpeg et ne peut pas être modifiée.`,
  },
  {
    id: "none",
    label: "Supprimer",
    desc:
      "Sortie reproductible (bitexact) : plus aucun numéro de version FFmpeg. " +
      "Une mention minimale (« Lavf », « Lavc ») subsiste : FFmpeg ne permet pas de l'effacer entièrement.",
  },
];

export const TRACK_TITLE_OPTIONS: readonly MetadataOption<TrackTitleMode>[] = [
  {
    id: "keep",
    label: "Conserver",
    badge: "Par défaut",
    desc: "Les titres des pistes audio de la source sont repris tels quels.",
  },
  {
    id: "clear",
    label: "Effacer",
    desc: "Aucun titre sur les pistes audio : les lecteurs affichent la langue.",
  },
  {
    id: "normalize",
    label: "Normaliser",
    desc:
      "Titre uniforme « Langue + canaux » : « Français 5.1 », « Anglais 2.0 »… " +
      "Une piste de langue inconnue garde son titre d'origine. " +
      "La vidéo prend « Résolution + codec » : « 1080p HEVC ».",
  },
];

export const CHAPTERS_OPTIONS: readonly MetadataOption<ChaptersMode>[] = [
  {
    id: "keep",
    label: "Conserver",
    badge: "Par défaut",
    desc: "Les chapitres de la source sont repris dans le fichier de sortie.",
  },
  {
    id: "remove",
    label: "Supprimer",
    desc: "Aucun chapitre dans le fichier de sortie.",
  },
];

export const METADATA_OPTIONS: readonly MetadataOption<MetadataMode>[] = [
  {
    id: "keep",
    label: "Tout conserver",
    badge: "Par défaut",
    desc: "Les tags globaux de la source (titre, date de création, commentaire…) sont repris.",
  },
  {
    id: "clear",
    label: "Tout effacer",
    desc: "Aucun tag global dans le fichier de sortie. Les langues et titres des pistes sont conservés.",
  },
  {
    id: "title_only",
    label: "Garder le titre seul",
    desc:
      "Seul le titre de la source est repris, les autres tags globaux sont effacés. " +
      "Sans titre dans la source, aucun tag n'est écrit.",
  },
];

export const ATTACHMENTS_OPTIONS: readonly MetadataOption<AttachmentsMode>[] = [
  {
    id: "keep",
    label: "Conserver",
    badge: "Par défaut",
    desc:
      "Polices des sous-titres ASS et jaquette sont reprises dans le fichier de sortie. " +
      "Sans effet en MP4, qui ne gère pas les pièces jointes.",
  },
  {
    id: "remove",
    label: "Supprimer",
    desc: "Les pièces jointes de la source (polices des sous-titres ASS, jaquette) ne sont pas reprises.",
  },
];

const TITLE_SHORT: Record<TitleMode, string> = {
  keep: "Titre conservé",
  clear: "Titre vidé",
  cleaned: "Titre = nom nettoyé",
};

const ENCODER_SHORT: Record<EncoderTagMode, string> = {
  ffmpeg: "Encodeur FFmpeg",
  rencodex: `Encodeur ${ENCODER_BRAND}`,
  none: "Encodeur sans version",
};

const TRACK_TITLE_SHORT: Record<TrackTitleMode, string> = {
  keep: "Titres pistes conservés",
  clear: "Titres pistes effacés",
  normalize: "Titres pistes normalisés",
};

const CHAPTERS_SHORT: Record<ChaptersMode, string> = {
  keep: "Chapitres conservés",
  remove: "Chapitres supprimés",
};

const METADATA_SHORT: Record<MetadataMode, string> = {
  keep: "Tags conservés",
  clear: "Tags effacés",
  title_only: "Titre seul",
};

const ATTACHMENTS_SHORT: Record<AttachmentsMode, string> = {
  keep: "Pièces jointes conservées",
  remove: "Pièces jointes supprimées",
};

export function metadataModeLabel(m: MetadataMode): string {
  return METADATA_SHORT[m];
}

export function attachmentsModeLabel(m: AttachmentsMode): string {
  return ATTACHMENTS_SHORT[m];
}

export function trackTitleModeLabel(m: TrackTitleMode): string {
  return TRACK_TITLE_SHORT[m];
}

export function chaptersModeLabel(m: ChaptersMode): string {
  return CHAPTERS_SHORT[m];
}

export function titleModeLabel(m: TitleMode): string {
  return TITLE_SHORT[m];
}

export function encoderTagLabel(m: EncoderTagMode): string {
  return ENCODER_SHORT[m];
}

/**
 * Résumé court des métadonnées d'un préréglage, pour la comparaison et les badges.
 * Les réglages sont embarqués ensemble ; tous absents → « Inchangé ».
 *
 * Titres de pistes, chapitres, tags globaux et pièces jointes ne sont ajoutés que s'ils sont
 * embarqués : un préréglage enregistré avant ces réglages garde exactement son ancien résumé.
 */
export function metadataSummary(
  titleMode?: TitleMode,
  encoderTag?: EncoderTagMode,
  trackTitleMode?: TrackTitleMode,
  chaptersMode?: ChaptersMode,
  metadataMode?: MetadataMode,
  attachmentsMode?: AttachmentsMode,
): string {
  if (
    titleMode === undefined && encoderTag === undefined &&
    trackTitleMode === undefined && chaptersMode === undefined &&
    metadataMode === undefined && attachmentsMode === undefined
  ) {
    return "Inchangé";
  }
  const parts = [
    titleModeLabel(titleMode ?? DEFAULT_TITLE_MODE),
    encoderTagLabel(encoderTag ?? DEFAULT_ENCODER_TAG),
  ];
  if (trackTitleMode !== undefined) parts.push(trackTitleModeLabel(trackTitleMode));
  if (chaptersMode !== undefined) parts.push(chaptersModeLabel(chaptersMode));
  if (metadataMode !== undefined) parts.push(metadataModeLabel(metadataMode));
  if (attachmentsMode !== undefined) parts.push(attachmentsModeLabel(attachmentsMode));
  return parts.join(" · ");
}

/** Ce préréglage embarque-t-il au moins un réglage de métadonnées de sortie ? */
export function hasMetadataSettings(p: {
  titleMode?: TitleMode;
  encoderTag?: EncoderTagMode;
  trackTitleMode?: TrackTitleMode;
  chaptersMode?: ChaptersMode;
  metadataMode?: MetadataMode;
  attachmentsMode?: AttachmentsMode;
}): boolean {
  return (
    p.titleMode !== undefined || p.encoderTag !== undefined ||
    p.trackTitleMode !== undefined || p.chaptersMode !== undefined ||
    p.metadataMode !== undefined || p.attachmentsMode !== undefined
  );
}

/**
 * Titre global de la source (tag `title` du conteneur, clé insensible à la casse : « title »
 * en MP4, « TITLE » selon les muxers), nettoyé comme le titre nettoyé. Vide si absent.
 * Envoyé dans `source_title` ; Rust ne s'en sert qu'en mode `title_only`.
 */
export function sourceTitleOf(tags: Record<string, string> | undefined | null): string {
  if (!tags) return "";
  const key = Object.keys(tags).find((k) => k.toLowerCase() === "title");
  return key === undefined ? "" : cleanedTitleOf(tags[key]);
}

/**
 * Nom nettoyé à écrire comme titre : le nom de sortie sans extension, sans caractères de
 * contrôle ni espaces de bord. Côté Rust, la même normalisation est refaite (défense en profondeur).
 */
export function cleanedTitleOf(outputName: string | undefined | null): string {
  // eslint-disable-next-line no-control-regex
  return (outputName ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim();
}
