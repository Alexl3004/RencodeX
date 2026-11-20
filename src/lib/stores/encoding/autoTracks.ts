// autoTracks.ts
// Règles de sélection des pistes : selon ce qui a été détecté (type de contenu, résolution, codecs : mêmes
// conditions que l'attribution des préréglages), la première règle activée qui correspond fixe les langues
// audio et / ou de sous-titres à garder. Priorité, pour chaque type de piste :
//   sélection choisie à la main pour le fichier  >  règle  >  sélection globale.
// Rien n'est recopié dans le fichier : la sélection est recalculée à la lecture, donc modifier une règle
// s'applique tout de suite aux fichiers chargés, et effacer le choix manuel « rend aux règles ».
// Pur (aucune dépendance Svelte / Tauri) → testable seul.

import type { StreamInfo } from "../types";
import type { ProfileKey } from "./contentProfiles";
import { AUTO_RULE_KINDS, conditionMatches, sourceInfo, type AutoCondition, type AutoRuleKind, type SourceInfo } from "./autoPreset";
import { isProfileKey } from "./contentProfiles";

export interface TrackRule {
  id: string;
  enabled: boolean;
  /** Toutes les conditions doivent être vraies (ET). Au moins une. */
  conditions: AutoCondition[];
  /** Langues audio à garder (codes ISO 639-2) ; null = la règle ne touche pas à l'audio (sélection globale). */
  audio: string[] | null;
  /** Langues de sous-titres à garder ; null = la règle ne touche pas aux sous-titres. */
  subs: string[] | null;
}

export type TrackKind = "audio" | "subs";

/** Exemples proposés par défaut : animé en VO japonaise sous-titrée, séries en VO + VF sous-titrées. */
export const DEFAULT_TRACK_RULES: readonly TrackRule[] = [
  { id: "tracks-anime",  enabled: true, conditions: [{ kind: "contentKind", value: "anime"  }], audio: ["jpn"],        subs: ["fre"] },
  { id: "tracks-series", enabled: true, conditions: [{ kind: "contentKind", value: "series" }], audio: ["eng", "fre"], subs: ["fre"] },
];

function cloneRule(r: TrackRule): TrackRule {
  return {
    ...r,
    conditions: r.conditions.map((c) => ({ ...c })),
    audio: r.audio ? [...r.audio] : null,
    subs: r.subs ? [...r.subs] : null,
  };
}

export function defaultTrackRules(): TrackRule[] {
  return DEFAULT_TRACK_RULES.map(cloneRule);
}

export function newTrackRuleId(): string {
  return `tracks-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Code de langue nettoyé (minuscules, sans espace) ; vide → null. */
function cleanLang(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const c = v.trim().toLowerCase();
  return c ? c : null;
}

/** Liste de langues dédoublonnée (ordre conservé) ; tout autre chose que `null` ou un tableau → null. */
export function cleanLangs(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  for (const v of raw) {
    const c = cleanLang(v);
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

/** Une règle agit-elle sur ce type de piste ? (`audio: []` = ne garder aucune piste audio : elle agit.) */
export const ruleActsOn = (r: TrackRule, kind: TrackKind): boolean => (kind === "audio" ? r.audio : r.subs) !== null;

/** Une règle correspond si TOUTES ses conditions sont vraies (jamais si elle n'en a aucune). */
export function trackRuleMatches(rule: TrackRule, info: SourceInfo): boolean {
  return rule.conditions.length > 0 && rule.conditions.every((c) => conditionMatches(c, info));
}

/**
 * Index de la règle qui s'applique, ou -1 : la première règle activée qui correspond ET qui agit sur au moins
 * un type de piste (une règle sans langue ni pour l'audio ni pour les sous-titres ne fait rien, elle est sautée).
 */
export function pickTrackRule(info: SourceInfo, rules: readonly TrackRule[]): number {
  return rules.findIndex((r) => r.enabled && (ruleActsOn(r, "audio") || ruleActsOn(r, "subs")) && trackRuleMatches(r, info));
}

/** Langues imposées par les règles à un fichier (null = la règle ne fixe pas ce type, ou aucune règle). */
export interface TrackRuleSelection {
  ruleIndex: number;
  audio: string[] | null;
  subs: string[] | null;
}

const NO_RULE: TrackRuleSelection = { ruleIndex: -1, audio: null, subs: null };

/** Ce que les règles imposent à un fichier ; `enabled` = false (interrupteur coupé) : rien. */
export function trackRuleSelection(
  streams: readonly StreamInfo[],
  profileKey: ProfileKey | null,
  rules: readonly TrackRule[],
  enabled: boolean,
): TrackRuleSelection {
  if (!enabled) return NO_RULE;
  const i = pickTrackRule(sourceInfo(streams, profileKey), rules);
  if (i < 0) return NO_RULE;
  const r = rules[i];
  return { ruleIndex: i, audio: r.audio ? [...r.audio] : null, subs: r.subs ? [...r.subs] : null };
}

/** Origine de la sélection d'un type de piste pour un fichier. */
export type TrackOrigin = "manual" | "rule" | "global";

/**
 * Sélection effective d'un type de piste : choix manuel du fichier, sinon langues de la règle, sinon globale.
 * Retourne aussi d'où elle vient (affichée dans l'inspecteur et l'aperçu).
 */
export function resolveTrackSelection(
  manual: ReadonlySet<string> | undefined,
  rule: readonly string[] | null,
  global: ReadonlySet<string>,
): { langs: Set<string>; origin: TrackOrigin } {
  if (manual) return { langs: new Set(manual), origin: "manual" };
  if (rule) return { langs: new Set(rule), origin: "rule" };
  return { langs: new Set(global), origin: "global" };
}

// ─── Aperçu sur les fichiers chargés ────────────────────────────────────────

export interface TrackPreviewFile {
  path: string;
  filename: string;
  streams: readonly StreamInfo[];
}

export interface TrackPreview {
  path: string;
  filename: string;
  /** Règle qui correspond (même si un choix manuel la recouvre pour les deux types), ou -1. */
  ruleIndex: number;
  audio: TrackOrigin;
  subs: TrackOrigin;
}

/**
 * Ce que chaque fichier recevrait avec ces règles. `hasManual(path, kind)` : le fichier a-t-il une sélection
 * choisie à la main pour ce type de piste ? `rulesOn` = false : seules les sélections manuelles et globales.
 */
export function previewTrackAssignments(
  files: readonly TrackPreviewFile[],
  rules: readonly TrackRule[],
  keyOf: (f: TrackPreviewFile) => ProfileKey | null,
  hasManual: (path: string, kind: TrackKind) => boolean,
  rulesOn: boolean,
): TrackPreview[] {
  return files.map((f) => {
    const sel = trackRuleSelection(f.streams, keyOf(f), rules, rulesOn);
    const origin = (kind: TrackKind): TrackOrigin =>
      hasManual(f.path, kind) ? "manual" : (kind === "audio" ? sel.audio : sel.subs) !== null ? "rule" : "global";
    return { path: f.path, filename: f.filename, ruleIndex: sel.ruleIndex, audio: origin("audio"), subs: origin("subs") };
  });
}

/**
 * Index d'une règle antérieure qui rend la règle `index` inatteignable, ou -1 : une règle active A masque B
 * quand toutes les conditions de A figurent aussi dans B (tout fichier pris par B est déjà pris par A).
 */
export function trackRuleShadowedBy(rules: readonly TrackRule[], index: number): number {
  const target = rules[index];
  if (!target || !target.enabled || target.conditions.length === 0) return -1;
  const key = (c: AutoCondition) => `${c.kind}:${c.value.toLowerCase()}`;
  const keys = new Set(target.conditions.map(key));
  for (let i = 0; i < index; i++) {
    const r = rules[i];
    if (!r.enabled || r.conditions.length === 0 || (!ruleActsOn(r, "audio") && !ruleActsOn(r, "subs"))) continue;
    if (r.conditions.every((c) => keys.has(key(c)))) return i;
  }
  return -1;
}

/** Copie de `rules` où la règle `from` passe à la position `to` (indices hors bornes ignorés). */
export function moveTrackRule(rules: readonly TrackRule[], from: number, to: number): TrackRule[] {
  const next = [...rules];
  if (from === to || from < 0 || to < 0 || from >= next.length || to >= next.length) return next;
  const [r] = next.splice(from, 1);
  next.splice(to, 0, r);
  return next;
}

/** Égalité structurelle (sert à savoir si on est revenu aux règles par défaut). */
export function sameTrackRules(a: readonly TrackRule[], b: readonly TrackRule[]): boolean {
  const sameLangs = (x: string[] | null, y: string[] | null) =>
    x === null || y === null ? x === y : x.length === y.length && x.every((l, i) => l === y[i]);
  return a.length === b.length && a.every((r, i) => {
    const o = b[i];
    return r.id === o.id && r.enabled === o.enabled && sameLangs(r.audio, o.audio) && sameLangs(r.subs, o.subs)
      && r.conditions.length === o.conditions.length
      && r.conditions.every((c, j) => c.kind === o.conditions[j].kind && c.value === o.conditions[j].value);
  });
}

// ─── Enregistrement ─────────────────────────────────────────────────────────
// Les réglages Rust ne connaissent que `auto_preset_rules` (JSON libre). Les règles de pistes y sont rangées
// dans UN élément marqué `tracks` (comme l'élément « Sinon ») : sans `presetId`, `sanitizeAutoRules` l'ignore,
// et une ancienne version de l'app aussi.

export const AUTO_TRACKS_ID = "auto-tracks";

export interface TrackRulesState {
  enabled: boolean;
  rules: TrackRule[];
}

function sanitizeCondition(c: unknown): AutoCondition | null {
  if (!c || typeof c !== "object") return null;
  const o = c as Record<string, unknown>;
  if (!AUTO_RULE_KINDS.includes(o.kind as AutoRuleKind)) return null;
  if (typeof o.value !== "string" || !o.value) return null;
  if (o.kind === "contentKind" && !isProfileKey(o.value)) return null;
  return { kind: o.kind as AutoRuleKind, value: o.value };
}

export function sanitizeTrackRules(raw: unknown): TrackRule[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: TrackRule[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const conditions = Array.isArray(o.conditions)
      ? o.conditions.map(sanitizeCondition).filter((c): c is AutoCondition => c !== null)
      : [];
    if (conditions.length === 0) continue;
    let id = typeof o.id === "string" && o.id ? o.id : `tracks-${out.length + 1}`;
    while (seen.has(id)) id += "_";
    seen.add(id);
    out.push({ id, enabled: o.enabled !== false, conditions, audio: cleanLangs(o.audio), subs: cleanLangs(o.subs) });
  }
  return out;
}

/**
 * Règles de pistes lues dans la liste JSON `auto_preset_rules`, ou null si elle n'en contient pas
 * (préférences d'avant la fonctionnalité : l'appelant prend alors les règles par défaut, interrupteur coupé).
 */
export function readTrackRules(raw: unknown): TrackRulesState | null {
  if (!Array.isArray(raw)) return null;
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    if (o.tracks !== true) continue;
    return { enabled: o.enabled === true, rules: sanitizeTrackRules(o.rules) };
  }
  return null;
}

/** Élément à ajouter à la liste JSON `auto_preset_rules`. */
export function trackRulesElement(state: TrackRulesState): Record<string, unknown> {
  return { id: AUTO_TRACKS_ID, tracks: true, enabled: state.enabled, rules: state.rules.map(cloneRule) };
}

// ─── Origine affichée (inspecteur) ──────────────────────────────────────────

/**
 * Résumé de l'origine des sélections d'un ou plusieurs fichiers : « Règle de pistes 1 » (un seul fichier, ou tous
 * pareils), sinon « Règle 1 (2) · à la main (1) · globale (3) ». Vide si aucun fichier.
 */
export function trackOriginSummary(items: readonly { origin: TrackOrigin; ruleIndex: number }[]): string {
  const label = (o: TrackOrigin, i: number, long: boolean) =>
    o === "manual" ? (long ? "Choisie à la main" : "à la main")
    : o === "global" ? (long ? "Sélection globale" : "globale")
    : long ? `Règle de pistes ${i + 1}` : `règle ${i + 1}`;
  const counts = new Map<string, { o: TrackOrigin; i: number; n: number }>();
  for (const it of items) {
    const i = it.origin === "rule" ? it.ruleIndex : -1;
    const key = `${it.origin}:${i}`;
    const c = counts.get(key);
    if (c) c.n++;
    else counts.set(key, { o: it.origin, i, n: 1 });
  }
  const groups = [...counts.values()];
  if (groups.length === 0) return "";
  if (groups.length === 1) return label(groups[0].o, groups[0].i, true);
  const rank = (g: { o: TrackOrigin; i: number }) => (g.o === "rule" ? g.i : g.o === "manual" ? 1000 : 2000);
  const text = groups.sort((a, b) => rank(a) - rank(b)).map((g) => `${label(g.o, g.i, false)} (${g.n})`).join(" · ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ─── Règles propres à un préréglage ─────────────────────────────────────────
// Un préréglage peut embarquer ses règles de pistes (`EncodePreset.trackRules`, mémorisées avec les langues :
// onglet Pistes › « Mémoriser avec ce préréglage »). Un fichier suit les règles de SON préréglage ; un fichier sans
// préréglage, ou dont le préréglage n'en embarque pas, suit les règles globales (celles de l'onglet Pistes en cours).

/** Copie profonde (aucun objet partagé avec la source). */
export function cloneTrackRulesState(state: TrackRulesState): TrackRulesState {
  return { enabled: state.enabled, rules: state.rules.map(cloneRule) };
}

/** Règles de pistes d'un préréglage relu (disque, import) ; invalide ou absent → undefined (le préréglage n'en a pas). */
export function sanitizeTrackRulesState(raw: unknown): TrackRulesState | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  return { enabled: o.enabled === true, rules: sanitizeTrackRules(o.rules) };
}

/** Règles qui s'appliquent à un fichier : celles de son préréglage s'il en embarque, sinon les globales. */
export function trackRulesForPreset(
  preset: { trackRules?: TrackRulesState } | null | undefined,
  global: TrackRulesState,
): TrackRulesState {
  return preset?.trackRules ?? global;
}
