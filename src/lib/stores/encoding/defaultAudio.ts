/**
 * Piste audio « par défaut » du fichier de sortie : règles ordonnées.
 *
 * Miroir TypeScript de `src-tauri/src/services/default_audio.rs` : même règle,
 * utilisée pour l'aperçu dans les réglages. C'est le backend Rust qui écrit
 * réellement le flag `default` dans le fichier de sortie.
 *
 * Même principe que les tags de langue du nommage : pour chaque règle activée,
 * dans l'ordre, (1) ses conditions `when` doivent correspondre au fichier,
 * (2) la piste qu'elle vise (`pick`) doit exister en sortie. La première règle
 * qui remplit les deux gagne ; sinon `ifNone` décide (1re piste, ou source
 * inchangée).
 */
import type { MediaKind } from "../types";
import type { KindInput } from "../files/mediaKind";
import { resolveDetection } from "../files/resolveDetection";

export interface DefaultAudioWhen {
  /** Type de contenu détecté (animé / série / film). */
  kind?: MediaKind;
  /** Nombre de pistes audio en sortie. */
  audioCount?: "one" | "many";
  /** Au moins une de ces langues est présente parmi les pistes audio. */
  audioInclude?: string[];
  /** Au moins une de ces langues est présente parmi les sous-titres. */
  subsInclude?: string[];
  subsCount?: "none" | "one" | "many";
}

export interface DefaultAudioPick {
  /** Langue de la piste à marquer (code ISO 3 lettres : "fre", "jpn"…). */
  lang: string;
  /** Région facultative ("FR", "CA") : pour viser VFF ou VFQ. */
  region?: string;
}

export interface DefaultAudioRule {
  id: string;
  enabled: boolean;
  when: DefaultAudioWhen;
  pick: DefaultAudioPick;
}

/** Que faire si aucune règle ne désigne de piste. */
export type DefaultAudioIfNone = "first" | "keep";

export interface DefaultAudioRules {
  /** `false` → on ne touche pas aux flags « par défaut » de la source. */
  enabled: boolean;
  /** Ordonnées : la première règle activée qui correspond (piste visée présente) gagne. */
  rules: DefaultAudioRule[];
  /** "first" → 1re piste (hors commentaire) · "keep" → flags de la source conservés. */
  ifNone: DefaultAudioIfNone;
}

export const MEDIA_KINDS: MediaKind[] = ["anime", "series", "movie"];

export const MEDIA_KIND_LABELS: Record<MediaKind, string> = {
  anime: "Animé",
  series: "Série",
  movie: "Film",
};

const rule = (id: string, lang: string, kind?: MediaKind): DefaultAudioRule => ({
  id,
  enabled: true,
  when: kind ? { kind } : {},
  pick: { lang },
});

/** Règles d'usine : animé → jpn, série / film → eng, puis repli fre › eng › jpn. */
export function factoryDefaultAudioRules(): DefaultAudioRule[] {
  return [
    rule("anime-jpn", "jpn", "anime"),
    rule("series-eng", "eng", "series"),
    rule("movie-eng", "eng", "movie"),
    rule("any-fre", "fre"),
    rule("any-eng", "eng"),
    rule("any-jpn", "jpn"),
  ];
}

export function defaultAudioRules(): DefaultAudioRules {
  return { enabled: false, rules: factoryDefaultAudioRules(), ifNone: "first" };
}

// ─── Assainissement / migration ──────────────────────────────────────────────

const LANG_RE = /^[a-z]{3}$/;
const REGION_RE = /^[A-Z]{2}$/;
const isKind = (v: unknown): v is MediaKind => v === "anime" || v === "series" || v === "movie";
const isLang = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

function langList(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const l = v
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.trim().toLowerCase())
    .filter((x) => LANG_RE.test(x));
  return l.length > 0 ? [...new Set(l)] : undefined;
}

function sanitizeWhen(raw: unknown): DefaultAudioWhen {
  const w = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: DefaultAudioWhen = {};
  if (isKind(w.kind)) out.kind = w.kind;
  if (w.audioCount === "one" || w.audioCount === "many") out.audioCount = w.audioCount;
  const ai = langList(w.audioInclude);
  if (ai) out.audioInclude = ai;
  const si = langList(w.subsInclude);
  if (si) out.subsInclude = si;
  if (w.subsCount === "none" || w.subsCount === "one" || w.subsCount === "many")
    out.subsCount = w.subsCount;
  return out;
}

function sanitizeRules(raw: unknown[]): DefaultAudioRule[] {
  const seen = new Set<string>();
  const out: DefaultAudioRule[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const p = (o.pick && typeof o.pick === "object" ? o.pick : {}) as Record<string, unknown>;
    if (typeof p.lang !== "string" || !LANG_RE.test(p.lang.trim().toLowerCase())) continue;
    let id = typeof o.id === "string" && o.id ? o.id : `rule-${out.length + 1}`;
    while (seen.has(id)) id = `${id}-${out.length + 1}`;
    seen.add(id);
    const pick: DefaultAudioPick = { lang: p.lang.trim().toLowerCase() };
    if (typeof p.region === "string" && REGION_RE.test(p.region.trim().toUpperCase()))
      pick.region = p.region.trim().toUpperCase();
    out.push({ id, enabled: o.enabled !== false, when: sanitizeWhen(o.when), pick });
  }
  return out;
}

/** Ancien format (langue préférée par type + ordre de repli) → règles équivalentes. */
function migrateLegacy(r: Record<string, unknown>): DefaultAudioRule[] {
  const base = defaultAudioRules();
  const pref = (r.preferred && typeof r.preferred === "object" ? r.preferred : {}) as Record<string, unknown>;
  const out: DefaultAudioRule[] = [];
  const defaults: Record<MediaKind, string> = { anime: "jpn", series: "eng", movie: "eng" };
  for (const kind of MEDIA_KINDS) {
    const l = isLang(pref[kind]) ? (pref[kind] as string).trim().toLowerCase() : defaults[kind];
    out.push(rule(`${kind}-${l}`, l, kind));
  }
  const fallback = Array.isArray(r.fallback)
    ? r.fallback.filter(isLang).map((l) => l.trim().toLowerCase())
    : base.rules.filter((x) => !x.when.kind).map((x) => x.pick.lang);
  for (const l of [...new Set(fallback)]) out.push(rule(`any-${l}`, l));
  return sanitizeRules(out);
}

/** Normalise une valeur lue depuis la config / un préréglage / un import (jamais d'exception). */
export function sanitizeDefaultAudioRules(raw: unknown): DefaultAudioRules {
  const base = defaultAudioRules();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const r = raw as Record<string, unknown>;

  let rules: DefaultAudioRule[];
  if (Array.isArray(r.rules)) rules = sanitizeRules(r.rules);
  else if (r.preferred !== undefined || r.fallback !== undefined) rules = migrateLegacy(r);
  else rules = base.rules;

  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : base.enabled,
    rules,
    ifNone: r.ifNone === "keep" ? "keep" : "first",
  };
}

// ─── Moteur (aperçu) ─────────────────────────────────────────────────────────

export interface AudioTrackInfo {
  lang: string;
  region?: string;
  title?: string;
}

export interface AudioPickContext {
  kind: MediaKind;
  /** Langues des sous-titres de sortie (une entrée par piste). */
  subs: string[];
}

const norm = (l: string | undefined) => (l ?? "").trim().toLowerCase();
const countLabel = (n: number) => (n === 0 ? "none" : n === 1 ? "one" : "many");

/** Vrai si le titre d'une piste indique un commentaire ou une audiodescription. */
export function isCommentaryOrAdTitle(title: string | undefined): boolean {
  const t = (title ?? "").toLowerCase();
  const contains = [
    "commentary", "commentaire", "audio description", "audio-description",
    "audiodescription", "descriptive", "malvoyant", "visually impaired",
  ];
  return contains.some((k) => t.includes(k)) || t.split(/[^\p{L}\p{N}]+/u).includes("ad");
}

export function whenMatches(when: DefaultAudioWhen, tracks: AudioTrackInfo[], ctx: AudioPickContext): boolean {
  if (when.kind && when.kind !== ctx.kind) return false;
  if (when.audioCount && (tracks.length > 1 ? "many" : "one") !== when.audioCount) return false;
  if (when.audioInclude?.length) {
    const have = new Set(tracks.map((t) => norm(t.lang)));
    if (!when.audioInclude.some((l) => have.has(norm(l)))) return false;
  }
  if (when.subsInclude?.length) {
    const have = new Set(ctx.subs.map(norm));
    if (!when.subsInclude.some((l) => have.has(norm(l)))) return false;
  }
  if (when.subsCount && countLabel(ctx.subs.length) !== when.subsCount) return false;
  return true;
}

function findPick(tracks: AudioTrackInfo[], pick: DefaultAudioPick): number {
  if (!norm(pick.lang)) return -1;
  const region = (pick.region ?? "").trim().toUpperCase();
  const hit = (t: AudioTrackInfo) =>
    norm(t.lang) === norm(pick.lang) && (!region || (t.region ?? "").toUpperCase() === region);
  const normal = tracks.findIndex((t) => hit(t) && !isCommentaryOrAdTitle(t.title));
  return normal >= 0 ? normal : tracks.findIndex(hit);
}

export interface DefaultAudioChoice {
  /** Index de la piste marquée « par défaut », ou `null` (rien à changer / aucune piste). */
  index: number | null;
  /** Règle qui a décidé, ou `null` (repli `ifNone`). */
  ruleId: string | null;
}

/** Même algorithme que `pick_default_audio` côté Rust. */
export function pickDefaultAudio(
  tracks: AudioTrackInfo[],
  ctx: AudioPickContext,
  cfg: Pick<DefaultAudioRules, "rules" | "ifNone">,
): DefaultAudioChoice {
  if (tracks.length === 0) return { index: null, ruleId: null };
  for (const r of cfg.rules) {
    if (!r.enabled || !whenMatches(r.when, tracks, ctx)) continue;
    const i = findPick(tracks, r.pick);
    if (i >= 0) return { index: i, ruleId: r.id };
  }
  if (cfg.ifNone === "keep") return { index: null, ruleId: null };
  const first = tracks.findIndex((t) => !isCommentaryOrAdTitle(t.title));
  return { index: first >= 0 ? first : 0, ruleId: null };
}

/**
 * Type de contenu pour le choix de la piste audio.
 *
 * Délègue au résolveur unique (`resolveDetection`), partagé avec le nommage : correction manuelle,
 * verdict de la base distante, sinon heuristique (langue des pistes, numérotation, nom, durée).
 * La règle d'usine `anime → jpn` ne s'applique donc qu'à un fichier réellement classé « animé » ;
 * un animé sans piste japonaise (VF seule) retombe sur les règles suivantes, sautées si leur piste manque.
 */
export function detectAudioContentKind(file: KindInput): MediaKind {
  return resolveDetection(file).kind;
}

/** Copie profonde (les règles sont stockées dans des états réactifs et des préréglages). */
export function cloneDefaultAudioRules(r: DefaultAudioRules): DefaultAudioRules {
  return JSON.parse(JSON.stringify(r)) as DefaultAudioRules;
}
/** Valeur d'une condition, comparable (listes de langues triées, sans casse). */
function whenValue(w: DefaultAudioWhen, key: keyof DefaultAudioWhen): string | undefined {
  const v = w[key];
  if (v === undefined) return undefined;
  return Array.isArray(v) ? [...v].map((l) => l.toLowerCase()).sort().join(",") : String(v);
}

/**
 * Index d'une règle antérieure qui rend la règle `index` inutile, ou -1. Une règle active A rend B inutile quand
 * elle vise la même piste (langue et région) et que chacune de ses conditions figure aussi dans B : tout fichier
 * qui satisfait B satisfait A, et la piste visée est la même (présente → A la choisit avant ; absente → B échoue
 * aussi). Une règle désactivée ne rend rien inutile.
 */
export function defaultAudioShadowedBy(rules: readonly DefaultAudioRule[], index: number): number {
  const b = rules[index];
  if (!b || !b.enabled) return -1;
  const samePick = (a: DefaultAudioRule) =>
    norm(a.pick.lang) === norm(b.pick.lang) && (a.pick.region ?? "").toUpperCase() === (b.pick.region ?? "").toUpperCase();
  for (let i = 0; i < index; i++) {
    const a = rules[i];
    if (!a.enabled || !samePick(a)) continue;
    const keys = Object.keys(a.when) as (keyof DefaultAudioWhen)[];
    if (keys.every((k) => whenValue(a.when, k) === whenValue(b.when, k))) return i;
  }
  return -1;
}
