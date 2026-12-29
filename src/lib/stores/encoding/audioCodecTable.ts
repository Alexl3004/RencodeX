// audioCodecTable.ts — modèle pur du tableau « Règles par codec source » (testable sans composant).
// ⚠️ Ne change PAS la logique de règles : applyAction / applyTarget reprennent à l'identique
// setAction / setTarget d'AudioTab (setTarget force « reencode »).
import type { AudioCodec, AudioCodecRules, ContainerFormat } from "../types";

export type RuleAction = "copy" | "reencode";
export type AudioRule = AudioCodecRules[string];

export interface CodecSrc { id: string; label: string }

export const KNOWN_CODECS: readonly CodecSrc[] = [
  { id: "aac", label: "AAC" },
  { id: "ac3", label: "AC3" },
  { id: "eac3", label: "E-AC3" },
  { id: "dts", label: "DTS" },
  { id: "truehd", label: "TrueHD" },
  { id: "flac", label: "FLAC" },
  { id: "mp3", label: "MP3" },
  { id: "opus", label: "OPUS" },
  { id: "vorbis", label: "Vorbis" },
  { id: "pcm_s16le", label: "PCM 16" },
  { id: "pcm_s24le", label: "PCM 24" },
];
export const DEFAULT_SRC: CodecSrc = { id: "__default__", label: "Autres codecs" };

export const TARGET_CODECS: readonly { id: AudioCodec; label: string; mkvOnly: boolean }[] = [
  { id: "aac", label: "AAC", mkvOnly: false },
  { id: "ac3", label: "AC3", mkvOnly: false },
  { id: "opus", label: "OPUS", mkvOnly: true },
];

export const FALLBACK_RULE: AudioRule = { action: "reencode", targetCodec: "aac" };

/** Règle effective d'un codec source : sa règle, sinon « __default__ », sinon AAC réencodé. */
export function getRule(rules: AudioCodecRules, srcId: string): AudioRule {
  return rules[srcId] ?? rules["__default__"] ?? FALLBACK_RULE;
}

/** Deux jeux de règles identiques (mêmes codecs, mêmes actions, mêmes cibles) ? */
export function rulesMatch(a: AudioCodecRules, b: AudioCodecRules): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => b[k] && a[k].action === b[k].action && a[k].targetCodec === b[k].targetCodec);
}

/** Préréglage audio dont les règles sont exactement `rules`, `null` si les règles ont été modifiées à la main (« Personnalisé »). */
export function activeAudioPresetId(presets: readonly { id: string; rules: AudioCodecRules }[], rules: AudioCodecRules): string | null {
  return presets.find((p) => rulesMatch(p.rules, rules))?.id ?? null;
}

/** Au moins un codec source (connu ou « autres ») est réencodé : le débit de réencodage a alors un effet. */
export function anyReencode(rules: AudioCodecRules): boolean {
  return [...KNOWN_CODECS, DEFAULT_SRC].some((s) => getRule(rules, s.id).action === "reencode");
}

export const applyAction = (rule: AudioRule, action: RuleAction): AudioRule => ({ ...rule, action });
export const applyTarget = (rule: AudioRule, targetCodec: AudioCodec): AudioRule => ({ ...rule, action: "reencode", targetCodec });

/** OPUS n'existe qu'en MKV. */
export const isTargetAvailable = (target: AudioCodec, container: ContainerFormat): boolean =>
  !(TARGET_CODECS.find((t) => t.id === target)?.mkvOnly && container === "mp4");

export interface RowView {
  isCopy: boolean;
  /** Le sélecteur « Cible » est grisé (action = Copier). */
  targetDisabled: boolean;
  /** Cible mémorisée dans la règle (conservée même en Copier, pour le retour en Réencoder). */
  target: AudioCodec;
  /** La cible mémorisée n'est pas disponible avec ce conteneur (OPUS en MP4). */
  targetBlocked: boolean;
  /** Débit hérité du réglage « Débit des pistes converties » ; null si la piste est copiée. */
  bitrate: number | null;
}

export function rowView(rule: AudioRule, container: ContainerFormat, bitrate: number): RowView {
  const isCopy = rule.action === "copy";
  return {
    isCopy,
    targetDisabled: isCopy,
    target: rule.targetCodec,
    targetBlocked: !isCopy && !isTargetAvailable(rule.targetCodec, container),
    bitrate: isCopy ? null : bitrate,
  };
}

/** Options de la colonne Cible : OPUS reste listé mais désactivé en MP4 (jamais supprimé). */
export const targetOptions = (container: ContainerFormat) =>
  TARGET_CODECS.map((t) => ({ id: t.id, label: t.label, disabled: !isTargetAvailable(t.id, container) }));
