// contentProfiles.ts
// Profils d'encodage par type de contenu : un préréglage par défaut pour les films,
// un autre pour les séries, un autre pour les animés.
//
// Distinct des « règles automatiques » (autoPreset.ts), qui regardent la SOURCE
// (résolution, codec). Les deux mécanismes ont chacun leur interrupteur et sont
// combinés par `pickPreset` selon une priorité réglable.
// Pur (aucune dépendance Svelte / Tauri) → testable seul.

import type { EncodePreset, MediaKind, StreamInfo } from "../types";
import { pickAutoPreset, type AutoPresetRule } from "./autoPreset";
import { isMediaKind, looksLikeEpisode, type KindInput } from "../files/mediaKind";
import { resolveDetection } from "../files/resolveDetection";

export const CONTENT_KINDS: readonly MediaKind[] = ["movie", "series", "anime"];

export const CONTENT_KIND_LABELS: Record<MediaKind, string> = {
  movie: "Film",
  series: "Série",
  anime: "Animé",
};

/**
 * Clé de profil : les trois types de contenu + deux profils d'animation (hors animé japonais).
 * Elle ne sert qu'au choix du préréglage : le nommage et l'audio par défaut gardent `MediaKind`.
 */
export type ProfileKey = MediaKind | "animation_movie" | "animation_series";

export const PROFILE_KEYS: readonly ProfileKey[] = ["movie", "series", "anime", "animation_movie", "animation_series"];

export const PROFILE_LABELS: Record<ProfileKey, string> = {
  ...CONTENT_KIND_LABELS,
  animation_movie: "Film d'animation",
  animation_series: "Série d'animation",
};

/** Profil de repli : sans profil d'animation, on reprend celui du film / de la série. */
export const PROFILE_FALLBACK: Partial<Record<ProfileKey, ProfileKey>> = {
  animation_movie: "movie",
  animation_series: "series",
};

/** Préréglage par profil. Clé absente = pas de profil (les règles source / réglages globaux s'appliquent). */
export type ContentProfiles = Partial<Record<ProfileKey, string>>;

export const isContentKind = (v: unknown): v is MediaKind => v === "movie" || v === "series" || v === "anime";
export const isProfileKey = (v: unknown): v is ProfileKey => PROFILE_KEYS.includes(v as ProfileKey);

/**
 * Clé de profil pour un type déjà résolu (pure).
 *  - animé + épisode          → `anime`
 *  - animé sans épisode (film) → `animation_movie` (Ghibli, One Piece Red…)
 *  - film / série d'animation → `animation_movie` / `animation_series`
 * Le type (`kind`) reste « anime » pour un film japonais : l'audio par défaut et le nommage le lisent tel quel.
 */
export function profileKeyOf(kind: MediaKind, episode: boolean, animation: boolean): ProfileKey {
  if (kind === "anime") return episode ? "anime" : "animation_movie";
  if (!animation) return kind;
  return kind === "series" || episode ? "animation_series" : "animation_movie";
}

/** Libellé affiché (badge, Inspector, menu) pour un type résolu : « Film d'animation » pour un film japonais. */
export function displayKind(kind: MediaKind, episode: boolean, animation: boolean): string {
  return PROFILE_LABELS[profileKeyOf(kind, episode, animation)];
}

/**
 * Un « animé » est-il un épisode (série japonaise) ou un film ? Un type forcé « Animé » reste Animé ;
 * sinon un verdict exact de la base (`tv` / `movie`) prime sur l'heuristique (marqueur d'épisode, durée, année).
 */
function animeIsEpisode(file: KindInput): boolean {
  if (isMediaKind(file.content_kind_override)) return true;
  const r = file.remote_kind;
  if (r && r.confidence === "exact" && file.remote_state !== "unreachable") {
    if (r.media_type === "tv") return true;
    if (r.media_type === "movie") return false;
  }
  return looksLikeEpisode(file);
}

/**
 * Clé de profil d'un fichier (préréglage, badge, libellés). Type et animation viennent de `resolveDetection`
 * (correction manuelle > base distante > heuristique). Seul le PRÉRÉGLAGE distingue un film japonais d'une série
 * japonaise ; l'audio par défaut (`detectAudioContentKind`) et le nommage gardent `kind`.
 * Hors animé, sans marqueur d'épisode, un fichier d'animation de durée d'épisode et sans année est rangé en série
 * (sauf type corrigé à la main).
 */
export function detectProfileKey(file: KindInput): ProfileKey {
  const { kind, animation } = resolveDetection(file);
  const episode = kind === "anime"
    ? animeIsEpisode(file)
    : !isMediaKind(file.content_kind_override) && looksLikeEpisode(file);
  return profileKeyOf(kind, episode, animation);
}

export function defaultContentProfiles(): ContentProfiles {
  return {};
}

/** Assainit des profils lus depuis le disque : types inconnus et ids vides écartés. Null si pas un objet. */
export function sanitizeContentProfiles(raw: unknown): ContentProfiles | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: ContentProfiles = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isProfileKey(k) && typeof v === "string" && v) out[k] = v;
  }
  return out;
}

/**
 * Migration : une première version rangeait ces profils dans les règles automatiques, sous forme de
 * règles `{ kind: "contentKind", value }`. Retourne les profils qu'on peut en tirer (règles à une seule
 * condition de type) ; la première règle d'un type l'emporte, comme à l'époque.
 */
export function profilesFromLegacyRules(raw: unknown): ContentProfiles {
  const out: ContentProfiles = {};
  if (!Array.isArray(raw)) return out;
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    if (o.enabled === false || typeof o.presetId !== "string" || !o.presetId) continue;
    const conds = Array.isArray(o.conditions) ? o.conditions : [];
    if (conds.length !== 1) continue;
    const c = conds[0] as Record<string, unknown> | null;
    if (c?.kind === "contentKind" && isContentKind(c.value) && !out[c.value]) out[c.value] = o.presetId;
  }
  return out;
}

/**
 * Retire des règles automatiques lues du disque toute règle portant un critère `contentKind` (v1).
 * À faire AVANT `sanitizeAutoRules`, qui se contenterait d'écarter la condition et élargirait la règle
 * (« série ET 1080p » deviendrait « 1080p »).
 */
export function stripLegacyKindRules(raw: unknown): unknown {
  if (!Array.isArray(raw)) return raw;
  return raw.filter((r) => {
    const conds = (r as { conditions?: unknown } | null)?.conditions;
    return !(Array.isArray(conds) && conds.some((c) => (c as { kind?: unknown } | null)?.kind === "contentKind"));
  });
}

/**
 * Préréglage du profil donné, ou null (pas de profil, ou préréglage supprimé depuis).
 * Un profil d'animation absent ou invalide retombe sur celui du film / de la série.
 */
export function pickContentProfile(
  kind: ProfileKey | null,
  profiles: ContentProfiles,
  presets: readonly Pick<EncodePreset, "id">[],
): string | null {
  for (let k: ProfileKey | undefined = kind ?? undefined; k; k = PROFILE_FALLBACK[k]) {
    const id = profiles[k];
    if (id && presets.some((p) => p.id === id)) return id;
  }
  return null;
}

export interface PickPresetInput {
  streams: readonly StreamInfo[];
  kind: ProfileKey | null;
  presets: readonly Pick<EncodePreset, "id">[];
  /** Règles automatiques basées sur la source. */
  rules: readonly AutoPresetRule[];
  rulesEnabled: boolean;
  /** Profils par type de contenu. */
  profiles: ContentProfiles;
  profilesEnabled: boolean;
  /** true = le profil du type passe avant les règles source ; false = l'inverse. */
  profilesFirst: boolean;
}

/**
 * Préréglage à attribuer automatiquement à un fichier, ou null (= réglages globaux).
 * Les deux mécanismes sont indépendants ; si les deux ont une réponse, `profilesFirst` tranche.
 */
export function pickPreset(i: PickPresetInput): string | null {
  const fromProfile = () => (i.profilesEnabled ? pickContentProfile(i.kind, i.profiles, i.presets) : null);
  const fromRules = () => (i.rulesEnabled ? pickAutoPreset(i.streams, i.rules, i.presets) : null);
  return i.profilesFirst ? (fromProfile() ?? fromRules()) : (fromRules() ?? fromProfile());
}
