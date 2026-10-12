// autoPreset.ts
// Règles automatiques de préréglage : à l'ajout d'un fichier, la première règle
// activée dont la condition correspond à la source attribue un préréglage au
// fichier (équivalent du choix manuel « clic droit › Préréglage »).
// Pur (aucune dépendance Svelte / Tauri) → testable seul.

import type { EncodePreset, MediaKind, StreamInfo } from "../types";

/**
 * Critère testé : type de contenu (film / série / animé), résolution, codec vidéo,
 * ou codec d'au moins une piste audio.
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

/** Valeurs du critère « type de contenu » (= `MediaKind`). */
export const CONTENT_KIND_BUCKETS: readonly MediaKind[] = ["movie", "series", "anime"];

export const CONTENT_KIND_LABELS: Record<MediaKind, string> = {
  movie: "Film",
  series: "Série",
  anime: "Animé",
};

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
  contentKind: "Type de contenu",
  resolution: "Résolution",
  codec: "Codec vidéo",
  audioCodec: "Codec audio",
};

/** Précisions affichées en infobulle (le codec audio porte une nuance : « au moins une piste »). */
export const KIND_HINTS: Record<AutoRuleKind, string> = {
  contentKind: "Film, série ou animé (détecté automatiquement, corrigeable par clic droit sur le fichier)",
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

/** Résolution, codec vidéo et codecs audio (sans doublon) de la source. */
export interface SourceInfo {
  resolution: ResolutionBucket | null;
  codec: string | null;
  audioCodecs: string[];
  /** Type de contenu du fichier (null = inconnu : un critère « type de contenu » ne correspond alors jamais). */
  contentKind: MediaKind | null;
}

export function sourceInfo(streams: readonly StreamInfo[], contentKind: MediaKind | null = null): SourceInfo {
  const audio = new Set<string>();
  for (const s of streams) {
    if (s.codec_type !== "audio") continue;
    const c = audioCodecBucket(s.codec_name);
    if (c) audio.add(c);
  }
  return { ...sourceVideoInfo(streams), audioCodecs: [...audio], contentKind };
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
  if (kind === "contentKind") return "anime";
  if (kind === "resolution") return RESOLUTION_BUCKETS[1];
  if (kind === "codec") return CODEC_BUCKETS[0];
  return AUDIO_CODEC_BUCKETS[0];
}

function sanitizeCondition(c: unknown): AutoCondition | null {
  if (!c || typeof c !== "object") return null;
  const o = c as Record<string, unknown>;
  if (!AUTO_RULE_KINDS.includes(o.kind as AutoRuleKind)) return null;
  if (typeof o.value !== "string" || !o.value) return null;
  if (o.kind === "contentKind" && !CONTENT_KIND_BUCKETS.includes(o.value as MediaKind)) return null;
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

export function newAutoRuleId(): string {
  return `auto-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function conditionMatches(c: AutoCondition, info: SourceInfo): boolean {
  switch (c.kind) {
    case "contentKind": return info.contentKind !== null && info.contentKind === c.value;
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
 * Id du préréglage à attribuer à une source, ou null (= réglages globaux).
 * La première règle activée qui correspond ET dont le préréglage existe l'emporte.
 * `contentKind` = type de contenu du fichier (film / série / animé), pour les règles « type de contenu ».
 */
export function pickAutoPreset(
  streams: readonly StreamInfo[],
  rules: readonly AutoPresetRule[],
  presets: readonly Pick<EncodePreset, "id">[],
  contentKind: MediaKind | null = null,
): string | null {
  const info = sourceInfo(streams, contentKind);
  const known = new Set(presets.map((p) => p.id));
  for (const r of rules) {
    if (!r.enabled || !known.has(r.presetId)) continue;
    if (ruleMatches(r, info)) return r.presetId;
  }
  return null;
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
