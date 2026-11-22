// ─────────────────────────────────────────────────────────────────────────────
// presetIntent.ts — création d'un préréglage PAR INTENTION (Encodage › Préréglages › Nouveau). Pur.
//
// Trois questions au lieu de six groupes techniques :
//   Usage (archive, TV, partage) · Priorité (taille, équilibre, qualité) · Audio (garder, alléger).
// La réponse donne les réglages à appliquer à l'éditeur, en partant du préréglage intégré le plus proche
// (Archive, Haute qualité, Équilibré), puis en décalant la qualité constante selon la priorité. Le détail reste
// modifiable dans les sections de l'éditeur. Aucune nouvelle règle d'encodage : seulement des valeurs que l'éditeur
// propose déjà (CQ de l'échelle HEVC, vitesses NVENC, préréglages audio intégrés, débits 128 à 320k).
// ─────────────────────────────────────────────────────────────────────────────

import type { EncodePreset } from "#lib/stores/types";

export type IntentUsage = "archive" | "tv" | "share";
export type IntentPriority = "size" | "balanced" | "quality";
export type IntentAudio = "keep" | "light";

export interface PresetIntent {
  usage: IntentUsage;
  priority: IntentPriority;
  audio: IntentAudio;
}

export const DEFAULT_INTENT: PresetIntent = { usage: "share", priority: "balanced", audio: "keep" };

export const USAGE_OPTIONS: { id: IntentUsage; label: string }[] = [
  { id: "archive", label: "Archive" },
  { id: "tv", label: "Lecture TV" },
  { id: "share", label: "Partage" },
];
export const PRIORITY_OPTIONS: { id: IntentPriority; label: string }[] = [
  { id: "size", label: "Taille" },
  { id: "balanced", label: "Équilibre" },
  { id: "quality", label: "Qualité" },
];
export const AUDIO_OPTIONS: { id: IntentAudio; label: string }[] = [
  { id: "keep", label: "Garder" },
  { id: "light", label: "Alléger" },
];

/** Réglages que l'assistant applique à l'éditeur. */
export interface IntentSettings {
  crf: number;
  preset: EncodePreset["preset"];
  spatialAq: boolean;
  temporalAq: boolean;
  multipass: EncodePreset["multipass"];
  /** Préréglage audio intégré (`audio_copy_all` / `audio_smart` / `audio_reencode_all`). */
  audioPresetId: string;
  audioBitrate: number;
}

/** Bornes de l'échelle HEVC (crfScale.ts) : la priorité ne sort jamais du curseur. */
const CQ_MIN = 18;
const CQ_MAX = 35;
/** Décalage de CQ selon la priorité : plus haut = plus petit fichier. */
const PRIORITY_SHIFT: Record<IntentPriority, number> = { size: 3, balanced: 0, quality: -2 };

/** Base par usage : mêmes valeurs que les préréglages intégrés Archive, Haute qualité et Équilibré. */
const BASE: Record<IntentUsage, Omit<IntentSettings, "audioPresetId" | "audioBitrate"> & { keepAudio: string; bitrate: number }> = {
  archive: { crf: 20, preset: "p7", spatialAq: true, temporalAq: true, multipass: "fullres", keepAudio: "audio_copy_all", bitrate: 320 },
  tv: { crf: 24, preset: "p7", spatialAq: true, temporalAq: true, multipass: "qres", keepAudio: "audio_smart", bitrate: 320 },
  share: { crf: 28, preset: "p5", spatialAq: false, temporalAq: false, multipass: "disabled", keepAudio: "audio_smart", bitrate: 192 },
};

export function intentSettings(intent: PresetIntent): IntentSettings {
  const b = BASE[intent.usage];
  const crf = Math.max(CQ_MIN, Math.min(CQ_MAX, b.crf + PRIORITY_SHIFT[intent.priority]));
  const light = intent.audio === "light";
  return {
    crf,
    preset: b.preset,
    spatialAq: b.spatialAq,
    temporalAq: b.temporalAq,
    multipass: b.multipass,
    // « Garder » : copie (archive) ou intelligent (copie AAC / AC3, réencode DTS / FLAC) ; « Alléger » : tout en AAC.
    audioPresetId: light ? "audio_reencode_all" : b.keepAudio,
    audioBitrate: light ? (intent.usage === "share" ? 128 : 192) : b.bitrate,
  };
}

/** Résumé lisible de ce que l'intention applique (« CQ 28 · P5 · audio intelligent »). */
export function intentSummary(intent: PresetIntent): string {
  const s = intentSettings(intent);
  const audio = s.audioPresetId === "audio_copy_all" ? "audio copié"
    : s.audioPresetId === "audio_reencode_all" ? `audio AAC ${s.audioBitrate}k`
    : "audio intelligent";
  return `CQ ${s.crf} · ${s.preset.toUpperCase()}${s.spatialAq ? " · AQ" : ""} · ${audio}`;
}
