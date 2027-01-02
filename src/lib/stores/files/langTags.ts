/**
 * Moteur de tags de langue (VF, VFQ, VOSTFR, MULTI…) — fonction pure pilotée
 * par un `LangTagMapping` éditable.
 *
 * ⚠ Le pendant Rust est `src-tauri/src/naming/lang_tags.rs`. Les deux moteurs
 * partagent :
 *   - `shared/lang_tag_default_mapping.json` (mapping par défaut)
 *   - `shared/lang_tag_cases.json`           (jeu de cas testé des deux côtés)
 * Toute modification de sémantique doit être répercutée dans les deux.
 */
import type { LangAlias, LangEntry, LangTagMapping, LangTagRule, LangTagWhen } from "../types";
import defaultMappingJson from "../../../../shared/lang_tag_default_mapping.json";

// ─── Mapping par défaut ───────────────────────────────────────────────────────

/** Copie profonde : le mapping par défaut ne doit jamais être muté. */
export function cloneMapping(m: LangTagMapping): LangTagMapping {
  return JSON.parse(JSON.stringify(m)) as LangTagMapping;
}

export const DEFAULT_LANG_TAG_MAPPING: LangTagMapping = Object.freeze(
  cloneMapping(defaultMappingJson as unknown as LangTagMapping),
) as LangTagMapping;

export function defaultLangTagMapping(): LangTagMapping {
  return cloneMapping(DEFAULT_LANG_TAG_MAPPING);
}

// ─── Moteur ──────────────────────────────────────────────────────────────────

export interface LangTagInput {
  /** Pistes audio sélectionnées, une entrée par langue (voir `collapseByLang`). */
  audio: LangEntry[];
  /** Sous-titres sélectionnés, une entrée par langue. */
  subs: LangEntry[];
}

function eqCI(a: string | undefined, b: string | undefined): boolean {
  return (a ?? "").toLowerCase() === (b ?? "").toLowerCase();
}

function matches(when: LangTagWhen, input: LangTagInput): boolean {
  const { audio, subs } = input;
  const main = audio[0];

  if (when.audioCount != null) {
    const c = audio.length > 1 ? "many" : "one";
    if (c !== when.audioCount) return false;
  }
  if (when.audioLang != null && !eqCI(main?.lang, when.audioLang)) return false;
  if (when.audioRegion != null && !eqCI(main?.region, when.audioRegion)) return false;

  if (when.subsInclude != null && when.subsInclude.length > 0) {
    const wanted = when.subsInclude.map((l) => l.toLowerCase());
    if (!subs.some((s) => wanted.includes(s.lang.toLowerCase()))) return false;
  }
  if (when.subsCount != null) {
    const c = subs.length === 0 ? "none" : subs.length === 1 ? "one" : "many";
    if (c !== when.subsCount) return false;
  }
  return true;
}

/**
 * Calcule le tag de langue. Règles :
 *  - aucune piste audio, ou uniquement `und` → "" (pas de tag) ;
 *  - sinon la première règle activée dont `when` correspond gagne ;
 *  - aucune règle → code de la 1re langue en majuscules (comportement historique).
 * `audioLang` / `audioRegion` portent sur la piste principale (audio[0]).
 */
export function computeLangTag(input: LangTagInput, mapping: LangTagMapping): string {
  const { audio } = input;
  if (audio.length === 0 || audio.every((a) => a.lang === "und")) return "";
  return mapping.rules[winningRule(input, mapping)]?.tag ?? audio[0].lang.toUpperCase();
}

/** Position de la règle qui donne le tag ; -1 si aucune (pas de piste audio connue, ou rien ne correspond). */
export function winningRule(input: LangTagInput, mapping: LangTagMapping): number {
  if (input.audio.every((a) => a.lang === "und")) return -1;
  return mapping.rules.findIndex((r) => r.enabled && matches(r.when, input));
}

/**
 * Regroupe des pistes par langue. Une région n'est conservée que si toutes les
 * pistes de cette langue qui en déclarent une sont d'accord ; sinon elle est
 * ignorée (ambiguïté → on retombe sur le tag sans région).
 * L'ordre d'apparition de la première piste de chaque langue est conservé.
 */
export function collapseByLang(items: LangEntry[]): LangEntry[] {
  const order: string[] = [];
  const regions = new Map<string, Set<string>>();
  for (const it of items) {
    if (!regions.has(it.lang)) { regions.set(it.lang, new Set()); order.push(it.lang); }
    if (it.region) regions.get(it.lang)!.add(it.region.toUpperCase());
  }
  return order.map((lang) => {
    const r = regions.get(lang)!;
    return r.size === 1 ? { lang, region: [...r][0] } : { lang };
  });
}

// ─── Utilitaires liés aux tags ────────────────────────────────────────────────

/** Tous les tags distincts et non vides produits par le mapping. */
export function allTagTexts(mapping: LangTagMapping): string[] {
  return [...new Set(mapping.rules.map((r) => r.tag).filter((t) => t.length > 0))];
}

/** Tags historiques, toujours reconnus dans un nom existant. */
const LEGACY_TAGS = [
  "VF", "VO", "VOSTFR", "VOSTA", "VOSTKR", "VOSTCH", "MULTI-Sub", "MULTI",
  "GER", "SPA", "ITA", "POR", "RUS",
];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Retrouve le tag de langue déjà présent dans un nom de sortie, en tenant
 * compte des tags personnalisés. Les plus longs sont testés en premier
 * (MULTI-Sub avant MULTI, VFQ avant VF…).
 */
export function extractLangTag(name: string, mapping: LangTagMapping): string {
  const tags = [...new Set([...allTagTexts(mapping), ...LEGACY_TAGS])]
    .sort((a, b) => b.length - a.length)
    .map(escapeRe);
  if (tags.length === 0) return "";
  const re = new RegExp(`(?:^|[^\\p{L}\\p{N}_])(${tags.join("|")})(?=$|[^\\p{L}\\p{N}_])`, "u");
  return name.match(re)?.[1] ?? "";
}

// ─── Validation / assainissement ─────────────────────────────────────────────

/** Caractères interdits dans un nom de fichier (Windows + séparateurs). */
// eslint-disable-next-line no-control-regex
const FORBIDDEN_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g;

/** Nettoie le texte d'un tag pour qu'il soit sûr dans un nom de fichier. */
export function sanitizeTagText(raw: string): string {
  return raw
    .replace(FORBIDDEN_CHARS, "")
    .replace(/\s+/g, "-")
    .replace(/^[.\-]+|[.\-]+$/g, "")
    .slice(0, 32);
}

const LANG_RE = /^[a-z]{3}$/;
const REGION_RE = /^[A-Z]{2}$/;

function sanitizeWhen(raw: unknown): LangTagWhen {
  const w = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: LangTagWhen = {};
  if (w.audioCount === "one" || w.audioCount === "many") out.audioCount = w.audioCount;
  if (typeof w.audioLang === "string" && LANG_RE.test(w.audioLang.toLowerCase()))
    out.audioLang = w.audioLang.toLowerCase();
  if (typeof w.audioRegion === "string" && REGION_RE.test(w.audioRegion.toUpperCase()))
    out.audioRegion = w.audioRegion.toUpperCase();
  if (Array.isArray(w.subsInclude)) {
    const l = w.subsInclude
      .filter((x): x is string => typeof x === "string")
      .map((x) => x.toLowerCase())
      .filter((x) => LANG_RE.test(x));
    if (l.length > 0) out.subsInclude = [...new Set(l)];
  }
  if (w.subsCount === "none" || w.subsCount === "one" || w.subsCount === "many")
    out.subsCount = w.subsCount;
  return out;
}

/** Normalise une clé d'alias : minuscules, `_` → `-`, espaces réduits. */
export function normalizeAliasKey(k: string): string {
  return k.trim().toLowerCase().replace(/_/g, "-").replace(/\s+/g, " ");
}

/**
 * Valide un mapping désérialisé (config ancienne, corrompue, importée…).
 * Ne jette jamais : retombe sur le mapping par défaut si rien d'exploitable.
 * - règles invalides ignorées, ids dupliqués régénérés ;
 * - texte de tag nettoyé (caractères interdits) ;
 * - liste de règles vide → mapping par défaut ;
 * - alias absents → alias par défaut.
 * Les tags en double sont autorisés (VOSTFR sert à plusieurs règles).
 */
export function sanitizeLangTagMapping(raw: unknown): LangTagMapping {
  if (!raw || typeof raw !== "object") return defaultLangTagMapping();
  const p = raw as Record<string, unknown>;

  const seen = new Set<string>();
  const rules: LangTagRule[] = [];
  if (Array.isArray(p.rules)) {
    for (const r of p.rules) {
      if (!r || typeof r !== "object") continue;
      const o = r as Record<string, unknown>;
      if (typeof o.tag !== "string") continue;
      let id = typeof o.id === "string" && o.id ? o.id : `rule-${rules.length + 1}`;
      while (seen.has(id)) id = `${id}-${rules.length + 1}`;
      seen.add(id);
      rules.push({
        id,
        enabled: o.enabled !== false,
        when: sanitizeWhen(o.when),
        tag: sanitizeTagText(o.tag),
      });
    }
  }
  if (rules.length === 0) return defaultLangTagMapping();

  const aliases: Record<string, LangAlias> = {};
  if (p.aliases && typeof p.aliases === "object") {
    for (const [k, v] of Object.entries(p.aliases as Record<string, unknown>)) {
      const key = normalizeAliasKey(k);
      if (!key || !v || typeof v !== "object") continue;
      const a = v as Record<string, unknown>;
      const lang = typeof a.lang === "string" ? a.lang.toLowerCase() : "";
      if (!LANG_RE.test(lang)) continue;
      const region = typeof a.region === "string" ? a.region.toUpperCase() : "";
      aliases[key] = REGION_RE.test(region) ? { lang, region } : { lang };
    }
  }
  return {
    version: 1,
    aliases: Object.keys(aliases).length > 0 ? aliases : cloneMapping(DEFAULT_LANG_TAG_MAPPING).aliases,
    rules,
  };
}

/** Applique des surcharges `id de règle → texte` (utilisé par les tests partagés). */
export function withTagOverrides(
  mapping: LangTagMapping,
  overrides: Record<string, string>,
): LangTagMapping {
  const m = cloneMapping(mapping);
  for (const r of m.rules) if (r.id in overrides) r.tag = overrides[r.id];
  return m;
}
