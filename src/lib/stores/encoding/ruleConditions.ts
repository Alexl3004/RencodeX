// ruleConditions.ts — édition des critères d'une règle « par type de contenu » (langues conservées, sous-titres par
// défaut) : libellés, options des menus et modification d'un critère. Même vocabulaire que l'attribution des
// préréglages (autoPreset.ts). Pur (aucune dépendance Svelte / Tauri) → testable seul.

import {
  AUDIO_CODEC_BUCKETS, AUDIO_CODEC_LABELS, CODEC_BUCKETS, CODEC_LABELS, CONTENT_KIND_OPTIONS, RESOLUTION_BUCKETS,
  RESOLUTION_LABELS, audioCodecBucket, codecBucket, conditionMatches,
  type AutoCondition, type AutoRuleKind, type SourceInfo,
} from "./autoPreset";

/** Critères proposés sous « Plus de critères » (le type, lui, est dans la ligne). */
export const EXTRA_KINDS: readonly Exclude<AutoRuleKind, "contentKind">[] = ["resolution", "codec", "audioCodec"];

/** Valeur « Tous » d'un menu de critère : le critère est ignoré. */
export const ANY_VALUE = "";

export function valueOptions(kind: AutoRuleKind): readonly { value: string; label: string }[] {
  if (kind === "contentKind") return CONTENT_KIND_OPTIONS;
  if (kind === "resolution") return RESOLUTION_BUCKETS.map((v) => ({ value: v, label: RESOLUTION_LABELS[v] }));
  if (kind === "codec") return CODEC_BUCKETS.map((v) => ({ value: v, label: CODEC_LABELS[v] }));
  return AUDIO_CODEC_BUCKETS.map((v) => ({ value: v, label: AUDIO_CODEC_LABELS[v] }));
}

/** Valeur telle qu'affichée dans le menu (alias normalisés : « h265 » → « hevc »). */
export function shownValue(c: AutoCondition): string {
  if (c.kind === "codec") return codecBucket(c.value) ?? c.value;
  if (c.kind === "audioCodec") return audioCodecBucket(c.value) ?? c.value;
  return c.value;
}

export const valueLabel = (c: AutoCondition): string =>
  valueOptions(c.kind).find((o) => o.value === shownValue(c))?.label ?? c.value;

export const conditionOf = (conditions: readonly AutoCondition[], kind: AutoRuleKind): AutoCondition | null =>
  conditions.find((c) => c.kind === kind) ?? null;

/** Une règle a-t-elle d'autres critères que le type ? (sa ligne s'affiche alors dépliée) */
export const hasExtraCriteria = (conditions: readonly AutoCondition[]): boolean => conditions.some((c) => c.kind !== "contentKind");

/** Options du menu d'un critère : « Tous » (impossible pour le seul critère de la règle), valeur inconnue conservée, valeurs. */
export function criterionOptions(conditions: readonly AutoCondition[], kind: AutoRuleKind) {
  const c = conditionOf(conditions, kind);
  const only = !!c && conditions.length === 1;
  const known = c ? valueOptions(kind).some((o) => o.value === shownValue(c)) : true;
  return [
    {
      value: ANY_VALUE,
      label: kind === "contentKind" ? "Tous les types" : "Tous",
      disabled: only,
      title: only ? "Une exception garde au moins un critère" : undefined,
    },
    ...(c && !known ? [{ value: c.value, label: c.value }] : []),
    ...valueOptions(kind).map((o) => ({ value: o.value, label: o.label })),
  ];
}

/**
 * Critères après avoir mis `kind` à `value` (`ANY_VALUE` = retirer le critère), ou null si rien ne change
 * (retrait d'un critère absent, ou du seul critère de la règle).
 */
export function withCriterion(conditions: readonly AutoCondition[], kind: AutoRuleKind, value: string | null): AutoCondition[] | null {
  const v = value ?? ANY_VALUE;
  const c = conditionOf(conditions, kind);
  if (v === ANY_VALUE) {
    if (!c || conditions.length <= 1) return null;
    return conditions.filter((x) => x.kind !== kind);
  }
  if (c) return c.value === v ? null : conditions.map((x) => (x.kind === kind ? { ...x, value: v } : x));
  return [...conditions, { kind, value: v }];
}

/** Toutes les conditions sont vraies (jamais pour une règle sans condition). */
export function conditionsMatch(conditions: readonly AutoCondition[], info: SourceInfo): boolean {
  return conditions.length > 0 && conditions.every((c) => conditionMatches(c, info));
}

/** Clé canonique d'une condition (alias de codec normalisés), pour savoir si une règle en couvre une autre. */
export const conditionKey = (c: AutoCondition): string => `${c.kind}:${shownValue(c).toLowerCase()}`;

/**
 * Index d'une règle antérieure qui rend la règle `index` inatteignable, ou -1 : une règle active A masque B quand
 * toutes les conditions de A figurent aussi dans B. `counts(r)` : la règle compte-t-elle (active et utile) ?
 */
export function shadowedIndex<R extends { enabled: boolean; conditions: AutoCondition[] }>(
  rules: readonly R[],
  index: number,
  counts: (r: R) => boolean = () => true,
): number {
  const target = rules[index];
  if (!target || !target.enabled || target.conditions.length === 0) return -1;
  const keys = new Set(target.conditions.map(conditionKey));
  for (let i = 0; i < index; i++) {
    const r = rules[i];
    if (!r.enabled || r.conditions.length === 0 || !counts(r)) continue;
    if (r.conditions.every((c) => keys.has(conditionKey(c)))) return i;
  }
  return -1;
}

/** Copie de `rules` où l'élément `from` passe à la position `to` (indices hors bornes ignorés). */
export function moveAt<T>(rules: readonly T[], from: number, to: number): T[] {
  const next = [...rules];
  if (from === to || from < 0 || to < 0 || from >= next.length || to >= next.length) return next;
  const [r] = next.splice(from, 1);
  next.splice(to, 0, r);
  return next;
}
