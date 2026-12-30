import type { AudioCodecRules, AudioPreset, EncodePreset, SubtitleCodecRules } from "../types";

/** Préréglage d'origine utilisé si l'utilisateur n'a jamais personnalisé le défaut. */
export const FACTORY_DEFAULT_PRESET_ID = "balanced";

/** Préréglage lisible sur presque tous les appareils (télé, téléphone, envoi). */
export const COMPATIBLE_PRESET_ID = "compatible";

/** Valeur de `defaultSubLang` : aucune piste de sous-titres marquée « par défaut ». */
export const DEFAULT_SUB_NONE = "__none__";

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

/** Tout en AAC, lu par tous les appareils ; une piste déjà en AAC est copiée, sans perte. */
export const AUDIO_RULES_COMPATIBLE: AudioCodecRules = {
  ...AUDIO_RULES_REENCODE_ALL,
  aac: { action: "copy", targetCodec: "aac" },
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
    id:              COMPATIBLE_PRESET_ID,
    label:           "Compatible partout",
    crf:             25,             // « Équilibré » sur l'échelle H.264
    preset:          "p5",
    videoMode:       "encode",
    videoCodec:      "h264",         // toujours 8 bits (ffmpeg_args.rs)
    container:       "mp4",
    audioCodecRules: AUDIO_RULES_COMPATIBLE,
    audioBitrate:    192,
    spatialAq:       false,
    temporalAq:      false,
    aqStrength:      8,
    multipass:       "disabled",
    description:     "Pour la télé, le téléphone ou l'envoi à un proche : MP4, H.264 8 bits et son AAC, lus presque partout. Fichiers plus gros qu'avec Équilibré.",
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
    label:   "Tout en AAC",
    builtin: true,
    rules:   AUDIO_RULES_REENCODE_ALL,
  },
];

// ─── Règles sous-titres par défaut ───────────────────────────────────────────
// Copie pour les codecs texte natifs, conversion sinon.
// mov_text (MP4) → subrip/SRT car non supporté dans MKV ;
// hdmv_pgs_subtitle / dvd_subtitle → image-based, ne peuvent pas être convertis.

export const SUB_RULES_DEFAULT: SubtitleCodecRules = {
  subrip:              { action: "copy",    targetCodec: "srt"      },
  ass:                 { action: "copy",    targetCodec: "ass"      },
  ssa:                 { action: "copy",    targetCodec: "ass"      },
  webvtt:              { action: "copy",    targetCodec: "srt"      },
  mov_text:            { action: "convert", targetCodec: "srt"      },
  hdmv_pgs_subtitle:   { action: "copy",    targetCodec: "srt"      },
  dvd_subtitle:        { action: "copy",    targetCodec: "srt"      },
  __default__:         { action: "copy",    targetCodec: "srt"      },
};
