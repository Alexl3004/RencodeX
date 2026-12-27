// autoDefaultSub.ts
// Piste de sous-titres « par défaut » selon le type de contenu : la première exception activée qui correspond au
// fichier (type, et en option résolution / codecs) fixe la valeur ; sinon, la valeur commune (`defaultSubLang`,
// ligne « Tous les autres »). Valeurs : "" = inchangé (flags de la source), "__none__" = aucune, ou un code langue.
// La valeur est calculée ici pour chaque fichier puis envoyée au backend dans `default_sub_lang` (champ inchangé).
// Pur (aucune dépendance Svelte / Tauri) → testable seul.

import type { StreamInfo } from "../types";
import type { ProfileKey } from "./contentProfiles";
import { AUTO_RULE_KINDS, sourceInfo, type AutoCondition, type AutoRuleKind } from "./autoPreset";
import { isProfileKey } from "./contentProfiles";
import { conditionsMatch, shadowedIndex } from "./ruleConditions";

export interface DefaultSubRule {
  id: string;
  enabled: boolean;
  /** Toutes les conditions doivent être vraies (ET). Au moins une. */
  conditions: AutoCondition[];
  /** "" = inchangé, "__none__" = aucune, sinon code langue (ISO 639-2). */
  lang: string;
}

export interface DefaultSubRulesState {
  /** Interrupteur « Exceptions selon le type de contenu » ; coupé = tous les fichiers prennent la valeur commune. */
  enabled: boolean;
  rules: DefaultSubRule[];
}

/** Exemple proposé (interrupteur coupé) : un animé affiche ses sous-titres français. */
export function defaultDefaultSubRules(): DefaultSubRulesState {
  return {
    enabled: false,
    rules: [{ id: "defsub-anime", enabled: true, conditions: [{ kind: "contentKind", value: "anime" }], lang: "fre" }],
  };
}

export function newDefaultSubRuleId(): string {
  return `defsub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function cloneDefaultSubRules(state: DefaultSubRulesState): DefaultSubRulesState {
  return { enabled: state.enabled, rules: state.rules.map((r) => ({ ...r, conditions: r.conditions.map((c) => ({ ...c })) })) };
}

/** Valeur « par défaut » d'un fichier, et la règle qui l'a donnée (-1 = valeur commune). */
export function pickDefaultSubLang(
  streams: readonly StreamInfo[],
  profileKey: ProfileKey | null,
  state: DefaultSubRulesState | undefined,
  fallback: string,
): { lang: string; ruleIndex: number } {
  if (!state?.enabled) return { lang: fallback, ruleIndex: -1 };
  const info = sourceInfo(streams, profileKey);
  const i = state.rules.findIndex((r) => r.enabled && conditionsMatch(r.conditions, info));
  return i >= 0 ? { lang: state.rules[i].lang, ruleIndex: i } : { lang: fallback, ruleIndex: -1 };
}

/** Le titre annonce un sous-titre forcé ou SDH. Mêmes mots que `is_forced_or_sdh_title` (Rust). */
function isForcedOrSdhTitle(title: string): boolean {
  const t = title.toLowerCase();
  const words = t.split(/[^\p{L}\p{N}]+/u);
  return ["forced", "forcé", "sdh", "malentendant", "sourd", "hearing", "closed caption"].some((k) => t.includes(k))
    || words.includes("cc") || words.includes("force");
}

/**
 * Rang de la piste marquée « par défaut » parmi les sous-titres de SORTIE, -1 si la langue est absente.
 * Même algorithme que `pick_default_subtitle` côté Rust : une piste complète passe avant une piste forcée ou SDH.
 */
export function pickDefaultSubtitle(tracks: readonly { lang: string; title: string }[], wanted: string): number {
  const w = wanted.trim().toLowerCase();
  const hit = (t: { lang: string }) => t.lang.trim().toLowerCase() === w;
  const full = tracks.findIndex((t) => hit(t) && !isForcedOrSdhTitle(t.title));
  return full >= 0 ? full : tracks.findIndex(hit);
}

/** Index d'une exception antérieure qui rend l'exception `index` inatteignable, ou -1. */
export const defaultSubShadowedBy = (rules: readonly DefaultSubRule[], index: number): number => shadowedIndex(rules, index);

// ─── Relecture / enregistrement ─────────────────────────────────────────────

function sanitizeCondition(c: unknown): AutoCondition | null {
  if (!c || typeof c !== "object") return null;
  const o = c as Record<string, unknown>;
  if (!AUTO_RULE_KINDS.includes(o.kind as AutoRuleKind)) return null;
  if (typeof o.value !== "string" || !o.value) return null;
  if (o.kind === "contentKind" && !isProfileKey(o.value)) return null;
  return { kind: o.kind as AutoRuleKind, value: o.value };
}

/** Exceptions relues (disque, import) ; objet invalide → undefined. */
export function sanitizeDefaultSubRules(raw: unknown): DefaultSubRulesState | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const seen = new Set<string>();
  const rules: DefaultSubRule[] = [];
  for (const r of Array.isArray(o.rules) ? o.rules : []) {
    if (!r || typeof r !== "object") continue;
    const x = r as Record<string, unknown>;
    const conditions = Array.isArray(x.conditions)
      ? x.conditions.map(sanitizeCondition).filter((c): c is AutoCondition => c !== null)
      : [];
    if (conditions.length === 0 || typeof x.lang !== "string") continue;
    let id = typeof x.id === "string" && x.id ? x.id : `defsub-${rules.length + 1}`;
    while (seen.has(id)) id += "_";
    seen.add(id);
    rules.push({ id, enabled: x.enabled !== false, conditions, lang: x.lang.trim().toLowerCase() });
  }
  return { enabled: o.enabled === true, rules };
}

// Réglage commun (hors préréglage) : rangé dans la liste JSON `auto_preset_rules` comme un élément marqué
// `defaultSubs` (même principe que les règles de pistes) — aucun champ à ajouter côté Rust.
export const AUTO_DEFAULT_SUBS_ID = "auto-default-subs";

export function readDefaultSubRules(raw: unknown): DefaultSubRulesState | null {
  if (!Array.isArray(raw)) return null;
  for (const r of raw) {
    if (r && typeof r === "object" && (r as Record<string, unknown>).defaultSubs === true) {
      return sanitizeDefaultSubRules(r) ?? null;
    }
  }
  return null;
}

export function defaultSubRulesElement(state: DefaultSubRulesState): Record<string, unknown> {
  return { id: AUTO_DEFAULT_SUBS_ID, defaultSubs: true, ...cloneDefaultSubRules(state) };
}

/** Valeur « par défaut » d'un fichier à partir de ses réglages effectifs (`EncodeSettings` ou équivalent). */
export function defaultSubLangFor(
  settings: { defaultSubLang: string; defaultSubRules?: DefaultSubRulesState },
  streams: readonly StreamInfo[],
  profileKey: ProfileKey | null,
): string {
  return pickDefaultSubLang(streams, profileKey, settings.defaultSubRules, settings.defaultSubLang).lang;
}
