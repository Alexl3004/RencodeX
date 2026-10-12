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

export const CONTENT_KINDS: readonly MediaKind[] = ["movie", "series", "anime"];

export const CONTENT_KIND_LABELS: Record<MediaKind, string> = {
  movie: "Film",
  series: "Série",
  anime: "Animé",
};

/** Préréglage par type. Type absent = pas de profil (les règles source / réglages globaux s'appliquent). */
export type ContentProfiles = Partial<Record<MediaKind, string>>;

export const isContentKind = (v: unknown): v is MediaKind => v === "movie" || v === "series" || v === "anime";

export function defaultContentProfiles(): ContentProfiles {
  return {};
}

/** Assainit des profils lus depuis le disque : types inconnus et ids vides écartés. Null si pas un objet. */
export function sanitizeContentProfiles(raw: unknown): ContentProfiles | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: ContentProfiles = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isContentKind(k) && typeof v === "string" && v) out[k] = v;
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

/** Préréglage du profil du type donné, ou null (pas de profil, ou préréglage supprimé depuis). */
export function pickContentProfile(
  kind: MediaKind | null,
  profiles: ContentProfiles,
  presets: readonly Pick<EncodePreset, "id">[],
): string | null {
  if (!kind) return null;
  const id = profiles[kind];
  return id && presets.some((p) => p.id === id) ? id : null;
}

export interface PickPresetInput {
  streams: readonly StreamInfo[];
  kind: MediaKind | null;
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
