// autoPreset.ts
// Règles d'attribution des préréglages : à l'ajout d'un fichier, la première règle activée dont
// TOUTES les conditions correspondent lui attribue son préréglage (équivalent du choix manuel
// « clic droit › Préréglage »). Une seule liste, lue de haut en bas : elle regroupe le type de
// contenu (ex-« profils par type ») et la source (résolution, codecs).
// Pur (aucune dépendance Svelte / Tauri) → testable seul.

import type { EncodePreset, StreamInfo } from "../types";
import { PROFILE_KEYS, PROFILE_LABELS, isProfileKey, type ContentProfiles, type ProfileKey } from "./contentProfiles";

/**
 * Critère testé : type de contenu détecté, résolution, codec vidéo, ou codec d'au moins une piste audio.
 * `contentKind` porte une `ProfileKey` (movie, series, anime, animation_movie, animation_series) et se
 * compare À L'IDENTIQUE : « Film » ne couvre pas « Film d'animation ».
 */
export type AutoRuleKind = "contentKind" | "resolution" | "codec" | "audioCodec";
export const AUTO_RULE_KINDS: readonly AutoRuleKind[] = ["contentKind", "resolution", "codec", "audioCodec"];

export interface AutoCondition {
  kind: AutoRuleKind;
  /** `ResolutionBucket` (résolution), `CodecBucket` ou nom ffprobe (codec vidéo), `AudioCodecBucket` (audio). */
  value: string;
}

export interface AutoPresetRule {
  id: string;
  enabled: boolean;
  /** Toutes les conditions doivent être vraies (ET). Au moins une. */
  conditions: AutoCondition[];
  /** Id d'un `EncodePreset` (intégré ou personnalisé). */
  presetId: string;
}

export const RESOLUTION_BUCKETS = ["2160p", "1080p", "720p", "480p"] as const;
export type ResolutionBucket = (typeof RESOLUTION_BUCKETS)[number];

export const CODEC_BUCKETS = ["hevc", "h264", "av1", "vp9", "mpeg4"] as const;
export type CodecBucket = (typeof CODEC_BUCKETS)[number];

export const AUDIO_CODEC_BUCKETS = ["aac", "ac3", "eac3", "dts", "truehd", "flac", "opus", "mp3", "vorbis", "pcm"] as const;
export type AudioCodecBucket = (typeof AUDIO_CODEC_BUCKETS)[number];

export const AUDIO_CODEC_LABELS: Record<AudioCodecBucket, string> = {
  aac: "AAC",
  ac3: "AC-3 (Dolby Digital)",
  eac3: "E-AC-3 (Dolby Digital Plus)",
  dts: "DTS / DTS-HD",
  truehd: "TrueHD",
  flac: "FLAC",
  opus: "Opus",
  mp3: "MP3",
  vorbis: "Vorbis",
  pcm: "PCM",
};

export const KIND_LABELS: Record<AutoRuleKind, string> = {
  contentKind: "Type",
  resolution: "Résolution",
  codec: "Codec vidéo",
  audioCodec: "Codec audio",
};

/** Précisions affichées en infobulle (le codec audio porte une nuance : « au moins une piste »). */
export const KIND_HINTS: Record<AutoRuleKind, string> = {
  contentKind: "Type de contenu détecté (« Film » ne comprend pas « Film d'animation »). S'il est faux : clic droit sur le fichier › Type de contenu",
  resolution: "Résolution de la piste vidéo",
  codec: "Codec de la piste vidéo",
  audioCodec: "Vrai si au moins une piste audio utilise ce codec",
};

export const RESOLUTION_LABELS: Record<ResolutionBucket, string> = {
  "2160p": "4K (2160p)",
  "1080p": "1080p",
  "720p": "720p",
  "480p": "SD (480p et moins)",
};

export const CODEC_LABELS: Record<CodecBucket, string> = {
  hevc: "HEVC / H.265",
  h264: "H.264 / AVC",
  av1: "AV1",
  vp9: "VP9",
  mpeg4: "MPEG-4 / Xvid",
};

/** Premier flux vidéo (hors pochette / vignette éventuelle). */
function videoStream(streams: readonly StreamInfo[]): StreamInfo | undefined {
  return streams.find((s) => s.codec_type === "video");
}

/**
 * Classe une résolution dans une famille usuelle. La largeur et la hauteur sont
 * toutes deux testées : un film en 1920×800 (bandes noires rognées) reste du 1080p.
 */
export function resolutionBucket(width?: number, height?: number): ResolutionBucket | null {
  const w = width ?? 0;
  const h = height ?? 0;
  if (w <= 0 && h <= 0) return null;
  if (w >= 3200 || h >= 2000) return "2160p";
  if (w >= 1800 || h >= 1000) return "1080p";
  if (w >= 1200 || h >= 700) return "720p";
  return "480p";
}

/** Normalise un nom de codec ffprobe (« h265 » → « hevc », « avc1 » → « h264 »…). */
export function codecBucket(name?: string): string | null {
  const n = (name ?? "").trim().toLowerCase();
  if (!n) return null;
  if (n === "hevc" || n === "h265" || n === "h.265") return "hevc";
  if (n === "h264" || n === "avc" || n === "avc1" || n === "h.264") return "h264";
  if (n === "mpeg4" || n === "xvid" || n === "divx") return "mpeg4";
  return n;
}

/** Normalise un codec audio ffprobe (« pcm_s16le » → « pcm »). */
export function audioCodecBucket(name?: string): string | null {
  const n = (name ?? "").trim().toLowerCase();
  if (!n) return null;
  if (n.startsWith("pcm_")) return "pcm";
  if (n === "ac-3") return "ac3";
  if (n === "e-ac-3") return "eac3";
  return n;
}

/** Résolution et codec vidéo de la source (null si inconnus). */
export function sourceVideoInfo(streams: readonly StreamInfo[]): {
  resolution: ResolutionBucket | null;
  codec: string | null;
} {
  const v = videoStream(streams);
  if (!v) return { resolution: null, codec: null };
  return { resolution: resolutionBucket(v.width, v.height), codec: codecBucket(v.codec_name) };
}

/** Types de contenu proposés par le critère « Type ». */
export const CONTENT_KIND_OPTIONS: readonly { value: ProfileKey; label: string }[] =
  PROFILE_KEYS.map((k) => ({ value: k, label: PROFILE_LABELS[k] }));

/** Ce que les règles regardent : type de contenu détecté, résolution, codec vidéo, codecs audio (sans doublon). */
export interface SourceInfo {
  profileKey: ProfileKey | null;
  resolution: ResolutionBucket | null;
  codec: string | null;
  audioCodecs: string[];
}

export function sourceInfo(streams: readonly StreamInfo[], profileKey: ProfileKey | null = null): SourceInfo {
  const audio = new Set<string>();
  for (const s of streams) {
    if (s.codec_type !== "audio") continue;
    const c = audioCodecBucket(s.codec_name);
    if (c) audio.add(c);
  }
  return { profileKey, ...sourceVideoInfo(streams), audioCodecs: [...audio] };
}

/** Règles proposées par défaut : HEVC → Copie en premier (déjà compressé), puis 1080p → Haute qualité. */
export const DEFAULT_AUTO_RULES: readonly AutoPresetRule[] = [
  { id: "auto-hevc-copy",     enabled: true, conditions: [{ kind: "codec",      value: "hevc"  }], presetId: "remux"   },
  { id: "auto-1080p-quality", enabled: true, conditions: [{ kind: "resolution", value: "1080p" }], presetId: "quality" },
];

export function defaultAutoRules(): AutoPresetRule[] {
  return DEFAULT_AUTO_RULES.map((r) => ({ ...r, conditions: r.conditions.map((c) => ({ ...c })) }));
}

/** Première valeur proposée pour un critère (utilisée quand on change de critère). */
export function defaultValueFor(kind: AutoRuleKind): string {
  if (kind === "contentKind") return "movie";
  if (kind === "resolution") return RESOLUTION_BUCKETS[1];
  if (kind === "codec") return CODEC_BUCKETS[0];
  return AUDIO_CODEC_BUCKETS[0];
}

function sanitizeCondition(c: unknown): AutoCondition | null {
  if (!c || typeof c !== "object") return null;
  const o = c as Record<string, unknown>;
  if (!AUTO_RULE_KINDS.includes(o.kind as AutoRuleKind)) return null;
  if (typeof o.value !== "string" || !o.value) return null;
  if (o.kind === "contentKind" && !isProfileKey(o.value)) return null;
  return { kind: o.kind as AutoRuleKind, value: o.value };
}

/**
 * Assainit des règles lues depuis le disque : entrées invalides écartées, ids uniques.
 * Accepte l'ancien format à critère unique (`{ kind, value }`) → une seule condition.
 */
export function sanitizeAutoRules(raw: unknown): AutoPresetRule[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const out: AutoPresetRule[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    if (typeof o.presetId !== "string" || !o.presetId) continue;

    let conditions: AutoCondition[];
    if (Array.isArray(o.conditions)) {
      conditions = o.conditions.map(sanitizeCondition).filter((c): c is AutoCondition => c !== null);
    } else {
      const legacy = sanitizeCondition(o);
      conditions = legacy ? [legacy] : [];
    }
    if (conditions.length === 0) continue;

    let id = typeof o.id === "string" && o.id ? o.id : `auto-${out.length + 1}`;
    while (seen.has(id)) id += "_";
    seen.add(id);
    out.push({ id, enabled: o.enabled !== false, conditions, presetId: o.presetId });
  }
  return out;
}

/**
 * « Sinon » : préréglage donné quand aucune règle ne correspond (null = réglages globaux, comportement historique).
 * Rangé dans la même liste JSON que les règles, sous la forme d'un élément sans condition marqué `fallback` :
 * `sanitizeAutoRules` l'ignore (aucune condition), et une ancienne version de l'app aussi.
 */
export const AUTO_FALLBACK_ID = "auto-fallback";

/** Préréglage « Sinon » lu dans la liste JSON enregistrée, ou null. */
export function sanitizeAutoFallback(raw: unknown): string | null {
  if (!Array.isArray(raw)) return null;
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    if (o.fallback === true && typeof o.presetId === "string" && o.presetId) return o.presetId;
  }
  return null;
}

/** Liste JSON enregistrée : les règles, puis l'élément « Sinon » s'il désigne un préréglage. */
export function serializeAutoRules(rules: readonly AutoPresetRule[], fallbackId: string | null): unknown[] {
  const out: unknown[] = rules.map((r) => ({ ...r, conditions: r.conditions.map((c) => ({ ...c })) }));
  if (fallbackId) out.push({ id: AUTO_FALLBACK_ID, fallback: true, presetId: fallbackId });
  return out;
}

export function newAutoRuleId(): string {
  return `auto-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function conditionMatches(c: AutoCondition, info: SourceInfo): boolean {
  switch (c.kind) {
    case "contentKind": return info.profileKey !== null && info.profileKey === c.value;
    case "resolution": return info.resolution !== null && info.resolution === c.value;
    case "codec":      return info.codec !== null && info.codec === codecBucket(c.value);
    case "audioCodec": {
      const want = audioCodecBucket(c.value);
      return want !== null && info.audioCodecs.includes(want);
    }
    default:           return false;
  }
}

/** Une règle correspond si TOUTES ses conditions sont vraies (jamais si elle n'en a aucune). */
export function ruleMatches(rule: AutoPresetRule, info: SourceInfo): boolean {
  return rule.conditions.length > 0 && rule.conditions.every((c) => conditionMatches(c, info));
}

/**
 * Id du préréglage à attribuer à un fichier, ou null (= réglages globaux).
 * La première règle activée qui correspond ET dont le préréglage existe l'emporte.
 * `profileKey` : type de contenu détecté (null = inconnu : aucune condition « Type » ne correspond).
 * `fallbackId` : préréglage « Sinon » quand aucune règle ne correspond (null ou supprimé = réglages globaux).
 */
export function pickAutoPreset(
  streams: readonly StreamInfo[],
  rules: readonly AutoPresetRule[],
  presets: readonly Pick<EncodePreset, "id">[],
  profileKey: ProfileKey | null = null,
  fallbackId: string | null = null,
): string | null {
  const info = sourceInfo(streams, profileKey);
  const known = new Set(presets.map((p) => p.id));
  for (const r of rules) {
    if (!r.enabled || !known.has(r.presetId)) continue;
    if (ruleMatches(r, info)) return r.presetId;
  }
  // « Sinon » : son préréglage s'il existe encore, sinon les réglages globaux.
  return fallbackId && known.has(fallbackId) ? fallbackId : null;
}

/** Clé canonique d'une condition (alias de codec normalisés) pour comparer deux conditions. */
function conditionKey(c: AutoCondition): string {
  const v = c.kind === "codec" ? codecBucket(c.value)
    : c.kind === "audioCodec" ? audioCodecBucket(c.value)
    : c.value;
  return `${c.kind}:${v ?? c.value}`;
}

/**
 * Index (dans `rules`) d'une règle antérieure qui rend la règle `index` inatteignable, ou -1.
 * Une règle active A masque B quand toutes les conditions de A figurent aussi dans B :
 * tout fichier qui satisfait B satisfait déjà A, qui passe avant.
 * Une règle désactivée, ou dont le préréglage n'existe plus, ne masque rien.
 */
export function shadowedBy(
  rules: readonly AutoPresetRule[],
  index: number,
  presets: readonly Pick<EncodePreset, "id">[],
): number {
  const target = rules[index];
  if (!target || !target.enabled || target.conditions.length === 0) return -1;
  const keys = new Set(target.conditions.map(conditionKey));
  const known = new Set(presets.map((p) => p.id));
  for (let i = 0; i < index; i++) {
    const r = rules[i];
    if (!r.enabled || !known.has(r.presetId) || r.conditions.length === 0) continue;
    if (r.conditions.every((c) => keys.has(conditionKey(c)))) return i;
  }
  return -1;
}

/** Égalité structurelle de deux listes de règles (sert à savoir si on est revenu aux règles par défaut). */
export function sameRules(a: readonly AutoPresetRule[], b: readonly AutoPresetRule[]): boolean {
  return a.length === b.length && a.every((r, i) => {
    const o = b[i];
    return r.id === o.id && r.enabled === o.enabled && r.presetId === o.presetId
      && r.conditions.length === o.conditions.length
      && r.conditions.every((c, j) => c.kind === o.conditions[j].kind && c.value === o.conditions[j].value);
  });
}

/** Copie de `rules` où la règle `from` est déplacée à la position `to` (indices hors bornes ignorés). */
export function moveRule(rules: readonly AutoPresetRule[], from: number, to: number): AutoPresetRule[] {
  const next = [...rules];
  if (from === to || from < 0 || to < 0 || from >= next.length || to >= next.length) return next;
  const [r] = next.splice(from, 1);
  next.splice(to, 0, r);
  return next;
}

// ─── Migration des anciens « profils par type de contenu » ──────────────────

export interface LegacyAssignState {
  rules: readonly AutoPresetRule[];
  rulesEnabled: boolean;
  profiles: ContentProfiles;
  profilesEnabled: boolean;
  profilesFirst: boolean;
}

/** Ordre des règles « Type » créées par la migration. */
const MIGRATION_ORDER: readonly ProfileKey[] = ["movie", "series", "anime", "animation_movie", "animation_series"];
const LEGACY_FALLBACK: Partial<Record<ProfileKey, ProfileKey>> = { animation_movie: "movie", animation_series: "series" };

/**
 * Fusionne les anciens profils par type dans la liste de règles, SANS changer le préréglage obtenu :
 *  - chaque profil devient une règle « Type = … » ; l'ancien repli « Film d'animation → profil Film »
 *    devient une règle explicite (le critère « Type » est exact) ;
 *  - l'ancien mode exclusif est conservé : en mode « profils », les règles source sont gardées mais
 *    désactivées ; en mode « règles », les nouvelles règles « Type » sont ajoutées désactivées ;
 *  - les règles « Type » vont en tête si les profils passaient en premier, sinon à la fin.
 * Retourne la nouvelle liste et l'état de l'interrupteur unique.
 */
export function migrateLegacyProfiles(l: LegacyAssignState): { rules: AutoPresetRule[]; enabled: boolean } {
  // Ancienne règle d'exclusivité (deux modes actifs : la priorité tranche).
  const profilesMode = l.profilesEnabled && (!l.rulesEnabled || l.profilesFirst);
  const rulesMode = l.rulesEnabled && !profilesMode;
  const copy = (r: AutoPresetRule, enabled = r.enabled): AutoPresetRule =>
    ({ ...r, enabled, conditions: r.conditions.map((c) => ({ ...c })) });

  const typeRules: AutoPresetRule[] = [];
  for (const k of MIGRATION_ORDER) {
    const fb = LEGACY_FALLBACK[k];
    const presetId = l.profiles[k] ?? (fb ? l.profiles[fb] : undefined);
    if (!presetId) continue;
    typeRules.push({ id: `auto-type-${k}`, enabled: !rulesMode, conditions: [{ kind: "contentKind", value: k }], presetId });
  }
  if (typeRules.length === 0) {
    return { rules: l.rules.map((r) => copy(r)), enabled: rulesMode };
  }
  const sourceRules = l.rules.map((r) => copy(r, profilesMode ? false : r.enabled));
  const rules = l.profilesFirst ? [...typeRules, ...sourceRules] : [...sourceRules, ...typeRules];
  return { rules, enabled: profilesMode || rulesMode };
}
