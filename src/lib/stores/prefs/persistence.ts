// persistence.ts — lecture / écriture localStorage des préférences (préréglages d'encodage,
// préréglages audio, personnalisation des intégrés, préréglage actif / par défaut) et
// fonctions d'assainissement des données lues. Aucune dépendance à l'état du store.

import type { AudioPreset, EncodePreset } from "../types";
import { sanitizeDefaultAudioRules } from "../encoding/defaultAudio";
import { sanitizeTrackRulesState } from "../encoding/autoTracks";
import { sanitizeDefaultSubRules } from "../encoding/autoDefaultSub";
import {
  isChaptersMode,
  isMetadataMode,
  isAttachmentsMode,
  isEncoderTagMode,
  isTitleMode,
  isTrackTitleMode,
} from "../encoding/outputMetadata";
import {
  AUDIO_RULES_SMART,
  BUILTIN_AUDIO_PRESETS,
  BUILTIN_PRESETS,
  FACTORY_DEFAULT_PRESET_ID,
} from "./builtinPresets";

// ─── Clés localStorage ────────────────────────────────────────────────────────

export const ACTIVE_PRESET_KEY   = "rencodeX:activePresetId";
export const DEFAULT_PRESET_KEY  = "rencodeX:defaultEncodePresetId";
export const AUDIO_PRESETS_KEY   = "rencodeX:audioPresets";
export const ENCODE_PRESETS_KEY  = "rencodeX:encodePresets";
export const BUILTIN_HIDDEN_KEY     = "rencodeX:hiddenBuiltinPresets";
export const BUILTIN_OVERRIDES_KEY  = "rencodeX:builtinPresetOverrides";
/** @deprecated Supprimé — les prefs de nommage sont désormais gérées exclusivement par Tauri. */
export const LEGACY_RENAMING_KEY = "rencodeX:renaming";

// ─── Préréglage actif / par défaut (écriture) ────────────────────────────────

/** Mémorise le préréglage actif (`"custom"` = paramètres avancés). */
export function persistActivePresetId(id: string): void {
  try { localStorage.setItem(ACTIVE_PRESET_KEY, id); } catch { /* storage indisponible */ }
}

export function persistDefaultPresetId(id: string): void {
  try { localStorage.setItem(DEFAULT_PRESET_KEY, id); } catch { /* storage indisponible */ }
}

/** Supprime l'ancienne clé « renaming » (source de vérité désormais exclusive : Tauri). */
export function removeLegacyRenamingKey(): void {
  try { localStorage.removeItem(LEGACY_RENAMING_KEY); } catch { /* storage indisponible */ }
}

// ─── Helpers de persistance préréglages audio ─────────────────────────────────

/** Ne garde que les entrées qui ressemblent à un AudioPreset custom valide (et les normalise). */
export function sanitizeAudioPresets(parsed: unknown): AudioPreset[] {
  if (!Array.isArray(parsed)) return [];
  const out: AudioPreset[] = [];
  const seen = new Set<string>(BUILTIN_AUDIO_PRESETS.map((b) => b.id));
  for (const p of parsed) {
    if (
      !p ||
      typeof p.id !== "string" || !p.id || seen.has(p.id) ||
      typeof p.label !== "string" || !p.label.trim() ||
      !p.rules || typeof p.rules !== "object" || Array.isArray(p.rules)
    ) continue;
    seen.add(p.id);
    out.push({ id: p.id, label: p.label.trim(), builtin: false, rules: { ...p.rules } });
  }
  return out;
}

/**
 * Ancien stockage des préréglages audio custom (localStorage). Lu uniquement pour la
 * migration unique vers `encoding_prefs.json` (voir `load()`).
 */
export function readLegacyAudioPresets(): AudioPreset[] {
  try {
    const raw = localStorage.getItem(AUDIO_PRESETS_KEY);
    if (!raw) return [];
    return sanitizeAudioPresets(JSON.parse(raw));
  } catch { return []; }
}

export function removeLegacyAudioPresets(): void {
  try { localStorage.removeItem(AUDIO_PRESETS_KEY); } catch { /* storage indisponible */ }
}

// ─── Helpers de persistance préréglages d'encodage custom ────────────────────

const VALID_MULTIPASS = new Set(["disabled", "qres", "fullres"]);

// ─── Personnalisation des préréglages intégrés ───────────────────────────────
// Les préréglages "intégrés" (par défaut) peuvent être modifiés, dupliqués
// (→ nouveau préréglage perso) ou masqués ("supprimés") au même titre que les
// préréglages créés par l'utilisateur. Une modification est stockée comme un
// "patch" appliqué par-dessus la définition d'origine ; un masquage retire
// simplement l'id de la liste affichée. Rien n'altère jamais le tableau
// BUILTIN_PRESETS lui-même, ce qui permet de tout restaurer.

/** Ne garde que les champs reconnus et valides d'un EncodePreset (patch partiel). */
export function sanitizePresetPatch(p: any): Partial<EncodePreset> {
  const out: Partial<EncodePreset> = {};
  if (!p || typeof p !== "object") return out;
  if (typeof p.label === "string" && p.label.trim()) out.label = p.label.trim().slice(0, 40);
  if (typeof p.crf === "number") out.crf = Math.min(51, Math.max(0, Math.round(p.crf)));
  if (typeof p.preset === "string") out.preset = p.preset;
  if (p.videoMode === "copy" || p.videoMode === "encode") out.videoMode = p.videoMode;
  if (p.videoCodec === "hevc" || p.videoCodec === "h264") out.videoCodec = p.videoCodec;
  if (p.audioCodecRules && typeof p.audioCodecRules === "object") out.audioCodecRules = { ...p.audioCodecRules };
  if (typeof p.audioBitrate === "number") out.audioBitrate = p.audioBitrate;
  if (typeof p.spatialAq === "boolean") out.spatialAq = p.spatialAq;
  if (typeof p.temporalAq === "boolean") out.temporalAq = p.temporalAq;
  if (typeof p.aqStrength === "number") out.aqStrength = p.aqStrength;
  if (VALID_MULTIPASS.has(p.multipass)) out.multipass = p.multipass;
  if (typeof p.preserveDv === "boolean") out.preserveDv = p.preserveDv;
  if (p.container === "mkv" || p.container === "mp4") out.container = p.container;
  if (isTitleMode(p.titleMode)) out.titleMode = p.titleMode;
  if (isEncoderTagMode(p.encoderTag)) out.encoderTag = p.encoderTag;
  if (isTrackTitleMode(p.trackTitleMode)) out.trackTitleMode = p.trackTitleMode;
  if (isChaptersMode(p.chaptersMode)) out.chaptersMode = p.chaptersMode;
  if (isMetadataMode(p.metadataMode)) out.metadataMode = p.metadataMode;
  if (isAttachmentsMode(p.attachmentsMode)) out.attachmentsMode = p.attachmentsMode;
  if (Array.isArray(p.defaultAudioLangs))
    out.defaultAudioLangs = p.defaultAudioLangs.filter((l: unknown) => typeof l === "string");
  if (Array.isArray(p.defaultSubLangs))
    out.defaultSubLangs = p.defaultSubLangs.filter((l: unknown) => typeof l === "string");
  if (typeof p.defaultSubLang === "string") out.defaultSubLang = p.defaultSubLang;
  if (p.defaultAudioRules && typeof p.defaultAudioRules === "object")
    out.defaultAudioRules = sanitizeDefaultAudioRules(p.defaultAudioRules);
  const trackRules = sanitizeTrackRulesState(p.trackRules);
  if (trackRules) out.trackRules = trackRules;
  const defaultSubRules = sanitizeDefaultSubRules(p.defaultSubRules);
  if (defaultSubRules) out.defaultSubRules = defaultSubRules;
  if (typeof p.useTemplate === "boolean") out.useTemplate = p.useTemplate;
  if (p.namingTemplates && typeof p.namingTemplates === "object") out.namingTemplates = { ...p.namingTemplates };
  if (typeof p.description === "string") out.description = p.description.slice(0, 160);
  if (isPresetIconKey(p.icon)) out.icon = p.icon;
  if (typeof p.modifiedAt === "number" && Number.isFinite(p.modifiedAt) && p.modifiedAt > 0) out.modifiedAt = p.modifiedAt;
  return out;
}

export function loadHiddenBuiltinIds(): Set<string> {
  try {
    const raw = localStorage.getItem(BUILTIN_HIDDEN_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return new Set();
    return new Set(
      arr.filter((x): x is string => typeof x === "string" && BUILTIN_PRESETS.some((b) => b.id === x)),
    );
  } catch {
    return new Set();
  }
}

export function saveHiddenBuiltinIds(ids: Set<string>): void {
  try {
    localStorage.setItem(BUILTIN_HIDDEN_KEY, JSON.stringify([...ids]));
  } catch { /* storage indisponible */ }
}

export function loadBuiltinOverrides(): Record<string, Partial<EncodePreset>> {
  try {
    const raw = localStorage.getItem(BUILTIN_OVERRIDES_KEY);
    if (!raw) return {};
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== "object") return {};
    const out: Record<string, Partial<EncodePreset>> = {};
    for (const b of BUILTIN_PRESETS) {
      if (obj[b.id]) out[b.id] = sanitizePresetPatch(obj[b.id]);
    }
    return out;
  } catch {
    return {};
  }
}

export function saveBuiltinOverrides(overrides: Record<string, Partial<EncodePreset>>): void {
  try {
    localStorage.setItem(BUILTIN_OVERRIDES_KEY, JSON.stringify(overrides));
  } catch { /* storage indisponible */ }
}

/** Clé d'icône de préréglage (voir presetIcons.ts) : simple slug ; une clé inconnue est ignorée à l'affichage. */
function isPresetIconKey(v: unknown): v is string {
  return typeof v === "string" && /^[a-z0-9-]{1,24}$/.test(v);
}

/** Ne garde que les entrées qui ressemblent à un EncodePreset valide (et les normalise). */
export function sanitizeEncodePresets(parsed: unknown): EncodePreset[] {
  if (!Array.isArray(parsed)) return [];
  const out: EncodePreset[] = [];
  const seen = new Set<string>(BUILTIN_PRESETS.map((b) => b.id));
  for (const p of parsed) {
    if (
      !p ||
      typeof p.id !== "string" || !p.id || p.id === "custom" || seen.has(p.id) ||
      typeof p.label !== "string" || !p.label.trim() ||
      typeof p.crf !== "number" ||
      typeof p.preset !== "string"
    ) continue;
    seen.add(p.id);
    out.push({
      id:              p.id,
      label:           p.label.trim().slice(0, 40),
      crf:             Math.min(51, Math.max(0, Math.round(p.crf))),
      preset:          p.preset,
      videoMode:       p.videoMode === "copy" ? "copy" : "encode",
      videoCodec:      p.videoCodec === "h264" ? "h264" : undefined,   // absent = HEVC (ancien préréglage)
      audioCodecRules: p.audioCodecRules && typeof p.audioCodecRules === "object"
                         ? { ...p.audioCodecRules }
                         : { ...AUDIO_RULES_SMART },
      audioBitrate:    typeof p.audioBitrate === "number" ? p.audioBitrate : 192,
      spatialAq:       !!p.spatialAq,
      temporalAq:      !!p.temporalAq,
      aqStrength:      typeof p.aqStrength === "number" ? p.aqStrength : 8,
      multipass:       VALID_MULTIPASS.has(p.multipass) ? p.multipass : "disabled",
      preserveDv:      typeof p.preserveDv === "boolean" ? p.preserveDv : undefined,
      container:       p.container === "mp4" || p.container === "mkv" ? p.container : undefined,
      titleMode:       isTitleMode(p.titleMode) ? p.titleMode : undefined,
      encoderTag:      isEncoderTagMode(p.encoderTag) ? p.encoderTag : undefined,
      trackTitleMode:  isTrackTitleMode(p.trackTitleMode) ? p.trackTitleMode : undefined,
      chaptersMode:    isChaptersMode(p.chaptersMode) ? p.chaptersMode : undefined,
      metadataMode:    isMetadataMode(p.metadataMode) ? p.metadataMode : undefined,
      attachmentsMode: isAttachmentsMode(p.attachmentsMode) ? p.attachmentsMode : undefined,
      defaultAudioLangs: Array.isArray(p.defaultAudioLangs)
        ? p.defaultAudioLangs.filter((l: unknown) => typeof l === "string")
        : undefined,
      defaultSubLangs: Array.isArray(p.defaultSubLangs)
        ? p.defaultSubLangs.filter((l: unknown) => typeof l === "string")
        : undefined,
      defaultSubLang:  typeof p.defaultSubLang === "string" ? p.defaultSubLang : undefined,
      defaultAudioRules: p.defaultAudioRules && typeof p.defaultAudioRules === "object"
        ? sanitizeDefaultAudioRules(p.defaultAudioRules)
        : undefined,
      trackRules:      sanitizeTrackRulesState(p.trackRules),
      defaultSubRules: sanitizeDefaultSubRules(p.defaultSubRules),
      useTemplate:     typeof p.useTemplate === "boolean" ? p.useTemplate : undefined,
      namingTemplates: p.namingTemplates && typeof p.namingTemplates === "object"
        ? { ...p.namingTemplates }
        : undefined,
      description:     typeof p.description === "string" ? p.description.slice(0, 160) : undefined,
      icon:            isPresetIconKey(p.icon) ? p.icon : undefined,
      modifiedAt:      typeof p.modifiedAt === "number" && Number.isFinite(p.modifiedAt) && p.modifiedAt > 0 ? p.modifiedAt : undefined,
    });
  }
  return out;
}

export function loadCustomEncodePresets(): EncodePreset[] {
  try {
    const raw = localStorage.getItem(ENCODE_PRESETS_KEY);
    if (!raw) return [];
    return sanitizeEncodePresets(JSON.parse(raw));
  } catch { return []; }
}

export function saveCustomEncodePresets(presets: EncodePreset[]): void {
  try {
    localStorage.setItem(ENCODE_PRESETS_KEY, JSON.stringify(presets));
  } catch { /* storage indisponible */ }
}

/** Retire du localStorage les masquages et modifications des préréglages intégrés. */
export function clearBuiltinCustomization(): void {
  try {
    localStorage.removeItem(BUILTIN_HIDDEN_KEY);
    localStorage.removeItem(BUILTIN_OVERRIDES_KEY);
  } catch { /* storage indisponible */ }
}

/** Lit le préréglage marqué comme "par défaut" (point de départ des nouvelles sessions et de la réinitialisation). */
export function readDefaultPresetId(): string {
  if (typeof localStorage === "undefined") return FACTORY_DEFAULT_PRESET_ID;
  try {
    const v = localStorage.getItem(DEFAULT_PRESET_KEY);
    if (!v) return FACTORY_DEFAULT_PRESET_ID;
    const known =
      (BUILTIN_PRESETS.some((p) => p.id === v) && !loadHiddenBuiltinIds().has(v)) ||
      loadCustomEncodePresets().some((p) => p.id === v);
    return known ? v : FACTORY_DEFAULT_PRESET_ID;
  } catch {
    return FACTORY_DEFAULT_PRESET_ID;
  }
}

export function readActivePresetId(fallbackId: string): string | null {
  if (typeof localStorage === "undefined") return fallbackId;
  try {
    const v = localStorage.getItem(ACTIVE_PRESET_KEY);
    if (v === null) return fallbackId;
    if (v === "custom") return null;
    const known =
      (BUILTIN_PRESETS.some((p) => p.id === v) && !loadHiddenBuiltinIds().has(v)) ||
      loadCustomEncodePresets().some((p) => p.id === v);
    return known ? v : null;
  } catch {
    return fallbackId;
  }
}

let _uidCounter = 0;
/** Identifiant court, unique dans la session (évite les collisions `Date.now()` lors d'un import en rafale). */
export function uid(): string {
  return `${Date.now().toString(36)}${(_uidCounter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}
