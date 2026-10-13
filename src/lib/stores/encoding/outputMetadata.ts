// outputMetadata.ts
// Métadonnées du fichier de sortie : titre + mention « encodeur ».
// Pur (aucune dépendance Svelte / Tauri) → testable seul.
// Utilisé par : l'onglet Conteneur, la comparaison de préréglages, la validation
// des préférences et des préréglages (valeurs inconnues → défaut sûr).
//
// ⚠ Pendant Rust : `title_metadata_args` / `encoder_*_args` dans `services/media.rs`.
//   Les valeurs de `TitleMode` / `EncoderTagMode` sont celles du contrat `EncodeJob`.

import {
  ENCODER_TAG_MODES,
  TITLE_MODES,
  type EncoderTagMode,
  type TitleMode,
} from "../types";

/** Défauts = comportement historique de l'application (rétrocompatibilité). */
export const DEFAULT_TITLE_MODE: TitleMode = "keep";
export const DEFAULT_ENCODER_TAG: EncoderTagMode = "ffmpeg";

/** Texte écrit dans le tag `encoder` des pistes encodées (mode « rencodex »). */
export const ENCODER_BRAND = "RenCodeX";

export function isTitleMode(v: unknown): v is TitleMode {
  return typeof v === "string" && (TITLE_MODES as readonly string[]).includes(v);
}

export function isEncoderTagMode(v: unknown): v is EncoderTagMode {
  return typeof v === "string" && (ENCODER_TAG_MODES as readonly string[]).includes(v);
}

/** Valeur valide ou défaut sûr (anciennes configs, fichier importé abîmé). */
export function sanitizeTitleMode(v: unknown): TitleMode {
  return isTitleMode(v) ? v : DEFAULT_TITLE_MODE;
}

export function sanitizeEncoderTag(v: unknown): EncoderTagMode {
  return isEncoderTagMode(v) ? v : DEFAULT_ENCODER_TAG;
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

export function titleModeLabel(m: TitleMode): string {
  return TITLE_SHORT[m];
}

export function encoderTagLabel(m: EncoderTagMode): string {
  return ENCODER_SHORT[m];
}

/**
 * Résumé court des métadonnées d'un préréglage, pour la comparaison et les badges.
 * Les deux réglages sont embarqués ensemble ; tous deux absents → « Inchangé ».
 */
export function metadataSummary(titleMode?: TitleMode, encoderTag?: EncoderTagMode): string {
  if (titleMode === undefined && encoderTag === undefined) return "Inchangé";
  return [
    titleModeLabel(titleMode ?? DEFAULT_TITLE_MODE),
    encoderTagLabel(encoderTag ?? DEFAULT_ENCODER_TAG),
  ].join(" · ");
}

/**
 * Nom nettoyé à écrire comme titre : le nom de sortie sans extension, sans caractères de
 * contrôle ni espaces de bord. Côté Rust, la même normalisation est refaite (défense en profondeur).
 */
export function cleanedTitleOf(outputName: string | undefined | null): string {
  // eslint-disable-next-line no-control-regex
  return (outputName ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim();
}
