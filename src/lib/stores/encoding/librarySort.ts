// librarySort.ts — tri du fichier ENCODÉ dans une bibliothèque (helpers purs, sans store ni Tauri).
// Miroir de `services::library_sort` côté Rust : mêmes valeurs, mêmes défauts. La LOGIQUE de chemin
// (modèle, saison, assainissement Windows) n'existe que côté Rust ; le front l'interroge via la commande
// `preview_library_path`, ce qui garantit que l'aperçu et le rangement réel ne divergent jamais.

import { isPersonal } from "../files/personalVideo";
import type {
  AppFile, LibraryAttachmentField, LibraryAttachmentOp, LibraryAttachmentRule, LibraryCustomType, LibraryCustomTypeId,
  LibraryExistsPolicy, LibraryFileMode, LibraryProfile, LibraryRule, LibrarySortConfig,
  LibraryReviewMode, LibrarySortJob, LibrarySortResult, LibraryTypeRef, NoSeasonPolicy, TitleSource,
} from "../types";
import {
  LIBRARY_ATTACHMENT_FIELDS, LIBRARY_ATTACHMENT_OPS, LIBRARY_EXISTS_POLICIES, LIBRARY_FILE_MODES,
  LIBRARY_REVIEW_MODES, NO_SEASON_POLICIES,
} from "../types";
import { detectProfileKey, PROFILE_LABELS } from "./contentProfiles";
import { applyTmdbToCleaned, isTitleSource, tmdbNamingOf } from "../tmdbNaming";
import { canSetFilePreset } from "../files/presetAssign";
import { cleanDir } from "../files/outputDir";

/**
 * Les 5 types de contenu INTÉGRÉS, dans l'ordre d'affichage. Les types personnalisés ne s'y ajoutent jamais :
 * ils vivent dans `LibrarySortConfig.custom_types` (liste ordonnée complète : `libraryTypeEntries`).
 */
export const LIBRARY_PROFILES: readonly LibraryProfile[] = [
  "movie", "series", "anime", "animation_movie", "animation_series",
];

export const LIBRARY_PROFILE_LABELS: Record<LibraryProfile, string> = PROFILE_LABELS;

/** Modèles par défaut (identiques à `DEFAULT_*` de `library_sort.rs`). */
export const DEFAULT_LIBRARY_TEMPLATES: Record<LibraryProfile, string> = {
  movie: "Films/{title} ({year})",
  series: "Séries/{title}/Saison {season}",
  anime: "Animés/{title}/Saison {season}",
  animation_movie: "Films d'animation/{title} ({year})",
  animation_series: "Séries d'animation/{title}/Saison {season}",
};

// ─── Structure de dossiers « par blocs » (éditeur simple des réglages) ──────────────────────────────────
// Le modèle reste une chaîne (c'est ce que lit Rust). L'éditeur simple en est une VUE : catégorie / titre (+ année) /
// saison. Un modèle qui n'entre pas dans ce schéma (jeton {kind}, plusieurs niveaux, antislash…) reste « personnalisé » :
// il n'est jamais réécrit tant que l'utilisateur ne revient pas explicitement à la structure par défaut.

export type SeasonStyle = "none" | "pad" | "plain";

export interface TemplateParts {
  /** Un seul dossier devant le titre (« Séries »). Vide = aucun. */
  category: string;
  /** `{title} ({year})` au lieu de `{title}`. */
  year: boolean;
  /** Dossier de saison : aucun · `{season}` (02) · `{season_n}` (2). */
  season: SeasonStyle;
  /** Texte devant le numéro de saison (« Saison »). */
  seasonLabel: string;
  /** `true` = texte collé au numéro, sans espace (« S02 » au lieu de « S 02 »). Absent = espace (« Saison 02 »). */
  seasonJoined?: boolean;
}

export const SEASON_STYLE_OPTIONS: readonly { id: SeasonStyle; label: string }[] = [
  { id: "none",  label: "Aucun" },
  { id: "pad",   label: "Saison 02" },
  { id: "plain", label: "Saison 2" },
];

/** Types qui ont une notion de saison (les films n'en ont pas : le choix « saison » leur est caché). */
export function profileHasSeason(p: LibraryProfile): boolean {
  return p === "series" || p === "anime" || p === "animation_series";
}

/** Modèle texte des blocs. `parseLibraryTemplate(buildLibraryTemplate(p))` redonne `p`. */
export function buildLibraryTemplate(p: TemplateParts): string {
  const segs: string[] = [];
  const category = p.category.replace(/[{}/\\]/g, "");
  if (category.trim()) segs.push(category);
  segs.push(p.year ? "{title} ({year})" : "{title}");
  if (p.season !== "none") {
    const label = p.seasonLabel.replace(/[{}/\\]/g, "");
    const token = p.season === "pad" ? "{season}" : "{season_n}";
    segs.push(label ? `${label}${p.seasonJoined ? "" : " "}${token}` : token);
  }
  return segs.join("/");
}

/** Blocs d'un modèle, ou `null` s'il n'entre pas dans le schéma simple (→ modèle personnalisé). */
export function parseLibraryTemplate(template: string): TemplateParts | null {
  if (template.includes("\\")) return null;
  const segs = template.split("/");
  const ti = segs.findIndex((x) => x.includes("{title}"));
  if (ti < 0 || ti > 1 || segs.length - ti > 2) return null;
  const titleSeg = segs[ti];
  if (titleSeg !== "{title}" && titleSeg !== "{title} ({year})") return null;
  const category = ti === 1 ? segs[0] : "";
  if (ti === 1 && (!category.trim() || /[{}]/.test(category))) return null;
  let season: SeasonStyle = "none";
  let seasonLabel = "Saison";
  let seasonJoined = false;
  if (segs.length - ti === 2) {
    const m = /^(?:(.*?)( ?))?\{(season|season_n)\}$/.exec(segs[ti + 1]);
    if (!m || (m[1] && /[{}]/.test(m[1]))) return null;
    season = m[3] === "season" ? "pad" : "plain";
    seasonLabel = m[1] ?? "";
    seasonJoined = !!m[1] && m[2] === "";
  }
  return { category, year: titleSeg === "{title} ({year})", season, seasonLabel, ...(seasonJoined ? { seasonJoined } : {}) };
}

// ─── Schémas d'organisation (choix visuel de l'écran de réglages) ───────────────────────────────────────
// Un schéma = un jeu de 5 modèles de dossier. L'écran propose ces 3 cartes ; « personnalisé » = les modèles ne
// correspondent à aucune (réglés à la main dans les options avancées) et n'est jamais réécrit sans action explicite.

export type LibraryLayoutId = "by_category" | "by_title" | "no_season";

export interface LibraryLayout {
  id: LibraryLayoutId;
  label: string;
  desc: string;
  templates: Record<LibraryProfile, string>;
  /**
   * Modèle de départ d'un type PERSONNALISÉ avec ce schéma. `{kind}` = nom du type. Le dossier de saison est
   * omis tout seul pour un contenu sans saison (politique `no_season` « omit », par défaut).
   */
  customTemplate: string;
}

export const LIBRARY_LAYOUTS: readonly LibraryLayout[] = [
  {
    id: "by_category", label: "Par catégorie", desc: "Chaque type a son dossier, puis un dossier par titre et par saison.",
    templates: { ...DEFAULT_LIBRARY_TEMPLATES },
    customTemplate: "{kind}/{title}/Saison {season}",
  },
  {
    id: "no_season", label: "Sans saisons", desc: "Comme « Par catégorie », mais tous les épisodes d'une série dans le même dossier.",
    templates: {
      movie: "Films/{title} ({year})", series: "Séries/{title}", anime: "Animés/{title}",
      animation_movie: "Films d'animation/{title} ({year})", animation_series: "Séries d'animation/{title}",
    },
    customTemplate: "{kind}/{title}",
  },
  {
    id: "by_title", label: "Directement par titre", desc: "Pas de dossier de catégorie : un dossier par titre, directement dans la bibliothèque.",
    templates: {
      movie: "{title} ({year})", series: "{title}/Saison {season}", anime: "{title}/Saison {season}",
      animation_movie: "{title} ({year})", animation_series: "{title}/Saison {season}",
    },
    customTemplate: "{title}/Saison {season}",
  },
];

/** Modèle de départ d'un type personnalisé pour le schéma `id` (« Par catégorie » si inconnu). */
export function libraryCustomTemplateFor(id: LibraryLayoutId = "by_category"): string {
  return (LIBRARY_LAYOUTS.find((l) => l.id === id) ?? LIBRARY_LAYOUTS[0]).customTemplate;
}

/** Schéma dont les 5 modèles sont exactement ceux de `c`, sinon `"custom"`. */
export function detectLibraryLayout(c: LibrarySortConfig): LibraryLayoutId | "custom" {
  const hit = LIBRARY_LAYOUTS.find((l) => LIBRARY_PROFILES.every((p) => c[p].template === l.templates[p]));
  return hit ? hit.id : "custom";
}

/** `c` avec les 5 modèles du schéma `id` (interrupteurs, racines et politiques inchangés). */
export function withLibraryLayout(c: LibrarySortConfig, id: LibraryLayoutId): LibrarySortConfig {
  const layout = LIBRARY_LAYOUTS.find((l) => l.id === id);
  const next = cloneLibrarySortConfig(c);
  if (!layout) return next;
  for (const p of LIBRARY_PROFILES) next[p] = { ...next[p], template: layout.templates[p] };
  return next;
}

/**
 * Dossiers d'un modèle pour un exemple (illustration des cartes : AUCUNE logique de chemin ici, le vrai
 * aperçu vient de Rust). Les parenthèses vides (`()` sans année) sont retirées.
 */
export function illustrateTemplate(
  template: string,
  ex: { title: string; year: string; season_episode: string },
  /** Valeur de `{kind}` : le nom d'un type personnalisé (vide pour un type intégré, comme avant). */
  kind = "",
): string[] {
  const m = /S(\d+)/i.exec(ex.season_episode);
  const n = m ? parseInt(m[1], 10) : null;
  return template
    .replace(/\{title\}/g, ex.title)
    .replace(/\{year\}/g, ex.year)
    .replace(/\{season_n\}/g, n === null ? "" : String(n))
    .replace(/\{season\}/g, n === null ? "" : String(n).padStart(2, "0"))
    .replace(/\{kind\}/g, () => kind)
    .split("/")
    .map((x) => x.replace(/\(\s*\)/g, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** Arborescence à dessiner : racine, dossiers sous la racine (dans l'ordre), nom du fichier. */
export interface LibraryTree {
  root: string;
  folders: string[];
  file: string;
}

/**
 * Découpe le chemin calculé par Rust (`preview_library_path`) en arborescence. `root` est la racine réglée
 * (celle du type, sinon la globale) : si le chemin commence par elle, elle devient le dossier du haut et le reste
 * les niveaux dessous ; sinon (racine saisie autrement, séparateurs différents…) le premier segment sert de racine.
 */
export function libraryTreeOf(path: string | null | undefined, root: string): LibraryTree | null {
  if (!path) return null;
  const norm = (x: string) => x.replace(/\\/g, "/").replace(/\/+$/, "");
  const full = norm(path);
  const r = norm(root.trim());
  const split = (x: string) => x.split("/").filter(Boolean);
  let rootLabel: string;
  let rest: string[];
  if (r && full.toLowerCase().startsWith(r.toLowerCase() + "/")) {
    rootLabel = root.trim().replace(/[\\/]+$/, "");
    rest = split(full.slice(r.length));
  } else {
    const segs = split(full);
    rootLabel = segs[0] ?? "";
    rest = segs.slice(1);
  }
  const file = rest.pop() ?? "";
  return file ? { root: rootLabel, folders: rest, file } : null;
}

/** Jetons utilisables dans un modèle (documentation affichée dans les réglages). */
export const LIBRARY_TOKENS: readonly { token: string; desc: string; example: string }[] = [
  { token: "{title}",    desc: "Titre (nettoyé du nom, ou officiel TMDB)", example: "Dark" },
  { token: "{year}",     desc: "Année (vide = les parenthèses vides sont retirées)", example: "2017" },
  { token: "{season}",   desc: "Saison sur 2 chiffres", example: "02" },
  { token: "{season_n}", desc: "Saison sans zéro", example: "2" },
  { token: "{kind}",     desc: "Nom du type de contenu", example: "Documentaire" },
];

export const NO_SEASON_OPTIONS: readonly { id: NoSeasonPolicy; label: string; desc: string }[] = [
  { id: "omit",    label: "Omettre le dossier",  desc: "Épisode sans saison (« One Piece 1180 ») : pas de dossier de saison." },
  { id: "season1", label: "Saison 1",            desc: "Sans saison détectée, le fichier est rangé en saison 1." },
  { id: "skip",    label: "Ne pas trier",        desc: "Sans saison détectée, le fichier reste dans le dossier de sortie." },
];

export const EXISTS_OPTIONS: readonly { id: LibraryExistsPolicy; label: string; desc: string }[] = [
  { id: "number", label: "Numéroter",    desc: "« Nom (1).mkv » : un fichier existant n'est jamais écrasé." },
  { id: "skip",   label: "Ne pas trier", desc: "Le fichier reste dans le dossier de sortie, l'existant est intact." },
];

export const REVIEW_OPTIONS: readonly { id: LibraryReviewMode; label: string; desc: string }[] = [
  { id: "before", label: "Avant le lot",        desc: "Un tableau « fichier → destination » s'ouvre au lancement. Une case décochée laisse le fichier dans le dossier de sortie (ce lot seulement)." },
  { id: "after",  label: "Avant de déplacer",   desc: "Tout est encodé d'abord ; le tableau s'ouvre en fin de lot et rien ne bouge avant votre validation." },
  { id: "off",    label: "Désactivée",          desc: "Les fichiers sont rangés sans question ; un récapitulatif des déplacements s'ouvre en fin de lot." },
];

export const FILE_MODE_OPTIONS: readonly { id: LibraryFileMode; label: string; desc: string }[] = [
  { id: "auto",   label: "Auto",       desc: "Règles d'Encodage › Rangement." },
  { id: "off",    label: "Jamais",     desc: "Ce fichier n'est pas trié." },
  { id: "custom", label: "Dossier…",   desc: "Ce fichier est rangé dans un dossier précis." },
];

export const TITLE_SOURCE_OPTIONS: readonly { id: TitleSource; label: string }[] = [
  { id: "file",       label: "Nom du fichier" },
  { id: "tmdb_exact", label: "TMDB · exacte" },
  { id: "tmdb_close", label: "TMDB · exacte + proche" },
];

// ─── Défauts et assainissement ───────────────────────────────────────────────

function defaultRule(profile: LibraryProfile): LibraryRule {
  return { enabled: true, root: "", template: DEFAULT_LIBRARY_TEMPLATES[profile] };
}

/** Nouvelle configuration par défaut (objet frais à chaque appel : jamais partagé entre états). */
export function defaultLibrarySortConfig(): LibrarySortConfig {
  return {
    enabled: false,
    root: "",
    movie: defaultRule("movie"),
    series: defaultRule("series"),
    anime: defaultRule("anime"),
    animation_movie: defaultRule("animation_movie"),
    animation_series: defaultRule("animation_series"),
    custom_types: [],
    no_season: "omit",
    if_exists: "number",
    only_if_verified: true,
    title_source: "file",
    merge_variants: true,
    review: "before",
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export const isNoSeasonPolicy = (v: unknown): v is NoSeasonPolicy => NO_SEASON_POLICIES.includes(v as NoSeasonPolicy);
export const isLibraryExistsPolicy = (v: unknown): v is LibraryExistsPolicy => LIBRARY_EXISTS_POLICIES.includes(v as LibraryExistsPolicy);
export const isLibraryFileMode = (v: unknown): v is LibraryFileMode => LIBRARY_FILE_MODES.includes(v as LibraryFileMode);

/**
 * Règle lue d'une config. Les chaînes sont CONSERVÉES telles quelles (pas de `trim()`) : ces réglages sont
 * mis à jour à chaque frappe et rogner les espaces en cours de saisie les avalerait. Un modèle vidé reste
 * vide (Rust signale « aucun modèle » plutôt que d'inventer un dossier).
 */
export function sanitizeLibraryRule(v: unknown, profile: LibraryProfile): LibraryRule {
  const d = defaultRule(profile);
  if (!isObj(v)) return d;
  return {
    enabled: typeof v.enabled === "boolean" ? v.enabled : d.enabled,
    root: typeof v.root === "string" ? v.root : d.root,
    template: typeof v.template === "string" ? v.template : d.template,
  };
}

// ─── Types de contenu personnalisés ──────────────────────────────────────────

/** Longueur maximale du nom d'un type personnalisé (en caractères, pas en unités UTF-16). */
export const LIBRARY_TYPE_NAME_MAX = 40;
/** Nombre maximal de types personnalisés (garde-fou contre un fichier de préférences corrompu). */
export const LIBRARY_CUSTOM_TYPES_MAX = 50;
/** Nombre maximal de règles de rattachement par type. */
export const LIBRARY_ATTACHMENT_RULES_MAX = 20;
/** Longueur maximale de la valeur d'une règle de rattachement. */
export const LIBRARY_ATTACHMENT_VALUE_MAX = 200;

/** Modèle d'un type personnalisé neuf : celui du schéma « Par catégorie ». */
export const DEFAULT_CUSTOM_TYPE_TEMPLATE = libraryCustomTemplateFor("by_category");

/** Premiers `max` caractères (points de code : un emoji ne se coupe pas en deux). */
const clampChars = (v: string, max: number): string => {
  const chars = Array.from(v);
  return chars.length > max ? chars.slice(0, max).join("") : v;
};

/**
 * Nom tel que conservé par `sanitize*` : sans espaces au début ni caractères de contrôle, tronqué à 40 caractères.
 * Les espaces de FIN sont gardés (le nom est relu à chaque frappe : les rogner empêcherait de taper « Mon type »).
 * Validation à la saisie : `validateLibraryTypeName`.
 */
export function clampLibraryTypeName(raw: string): string {
  return clampChars(raw.replace(/[\u0000-\u001f\u007f]/g, "").replace(/^\s+/, ""), LIBRARY_TYPE_NAME_MAX);
}

/** Nom final à enregistrer : espaces rognés et réduits à un seul, tronqué à 40 caractères. */
export function normalizeLibraryTypeName(raw: string): string {
  return clampChars(raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim(), LIBRARY_TYPE_NAME_MAX);
}

/** Clé de comparaison de deux noms : casse et espaces de bord ignorés. */
export const libraryTypeNameKey = (name: string): string => normalizeLibraryTypeName(name).normalize("NFC").toLowerCase();

/** Noms réservés : les étiquettes des 5 types intégrés (un `{kind}` ambigu n'aurait aucun sens). */
const builtinNameKeys = (): Set<string> => new Set(LIBRARY_PROFILES.map((p) => libraryTypeNameKey(LIBRARY_PROFILE_LABELS[p])));

export type LibraryTypeNameValidation =
  | { ok: true; name: string }
  | { ok: false; error: "empty" | "duplicate"; message: string };

/**
 * Valide un nom saisi pour un type personnalisé. `existing` = les types actuels ; `selfId` = le type en cours de
 * renommage (il ne se heurte pas à lui-même). Ne modifie rien : à appeler AVANT d'enregistrer (la saisie en cours
 * reste dans un brouillon ; passer un nom invalide à `sanitize*` ferait écarter le type).
 */
export function validateLibraryTypeName(
  raw: string,
  existing: readonly Pick<LibraryCustomType, "id" | "name">[],
  selfId?: LibraryCustomTypeId,
): LibraryTypeNameValidation {
  const name = normalizeLibraryTypeName(raw);
  if (!name) return { ok: false, error: "empty", message: "Le nom du type ne peut pas être vide." };
  const key = libraryTypeNameKey(name);
  const clash = builtinNameKeys().has(key) || existing.some((t) => t.id !== selfId && libraryTypeNameKey(t.name) === key);
  if (clash) return { ok: false, error: "duplicate", message: `Un type nommé « ${name} » existe déjà.` };
  return { ok: true, name };
}

/** Garde de type d'un id stable de type personnalisé. */
export const isLibraryCustomTypeId = (v: unknown): v is LibraryCustomTypeId =>
  typeof v === "string" && /^ct_[a-z0-9]{8,32}$/.test(v);

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** Nouvel id stable (`ct_` + 10 caractères), absent de `taken`. `rand` est injectable pour les tests. */
export function newLibraryCustomTypeId(taken: ReadonlySet<string> = new Set(), rand: () => number = Math.random): LibraryCustomTypeId {
  for (;;) {
    let id = "ct_";
    for (let i = 0; i < 10; i++) id += ID_ALPHABET[Math.floor(rand() * ID_ALPHABET.length) % ID_ALPHABET.length];
    if (!taken.has(id)) return id as LibraryCustomTypeId;
  }
}

export const isLibraryAttachmentField = (v: unknown): v is LibraryAttachmentField => LIBRARY_ATTACHMENT_FIELDS.includes(v as LibraryAttachmentField);
export const isLibraryAttachmentOp = (v: unknown): v is LibraryAttachmentOp => LIBRARY_ATTACHMENT_OPS.includes(v as LibraryAttachmentOp);

/** Règle de rattachement lue d'une config ; `null` si inexploitable (champ / opérateur inconnu, valeur vide). */
export function sanitizeLibraryAttachmentRule(v: unknown): LibraryAttachmentRule | null {
  if (!isObj(v) || !isLibraryAttachmentField(v.field) || !isLibraryAttachmentOp(v.op)) return null;
  if (typeof v.value !== "string" || !v.value.trim()) return null;
  const rule: LibraryAttachmentRule = { field: v.field, op: v.op, value: clampChars(v.value, LIBRARY_ATTACHMENT_VALUE_MAX) };
  if (LIBRARY_PROFILES.includes(v.base as LibraryProfile)) rule.base = v.base as LibraryProfile;
  return rule;
}

/** Liste de règles : les règles inexploitables sont écartées, 20 au plus. Pas un tableau → aucune règle. */
export function sanitizeLibraryAttachmentRules(v: unknown): LibraryAttachmentRule[] {
  if (!Array.isArray(v)) return [];
  const out: LibraryAttachmentRule[] = [];
  for (const r of v) {
    const rule = sanitizeLibraryAttachmentRule(r);
    if (rule) out.push(rule);
    if (out.length >= LIBRARY_ATTACHMENT_RULES_MAX) break;
  }
  return out;
}

/**
 * Type personnalisé lu d'une config ; `null` si ce n'est pas un objet ou si le nom est vide. Un id absent ou invalide
 * est régénéré (le doublon d'id est traité par `sanitizeLibraryCustomTypes`, qui voit toute la liste). Mêmes règles
 * que `sanitizeLibraryRule` pour `root` / `template` : chaînes conservées telles quelles.
 */
export function sanitizeLibraryCustomType(v: unknown): LibraryCustomType | null {
  if (!isObj(v) || typeof v.name !== "string") return null;
  const name = clampLibraryTypeName(v.name);
  if (!name.trim()) return null;
  return {
    id: isLibraryCustomTypeId(v.id) ? v.id : newLibraryCustomTypeId(),
    name,
    enabled: typeof v.enabled === "boolean" ? v.enabled : true,
    root: typeof v.root === "string" ? v.root : "",
    template: typeof v.template === "string" ? v.template : DEFAULT_CUSTOM_TYPE_TEMPLATE,
    rules: sanitizeLibraryAttachmentRules(v.rules),
  };
}

/**
 * Liste de types personnalisés lue d'une config, ordre conservé. Sont écartés : les entrées inexploitables, les noms
 * vides, les doublons de nom (casse ignorée ; le PREMIER gagne) et les noms égaux à ceux des 5 types intégrés ; au-delà
 * de 50 types, le surplus. Un id déjà pris par un type précédent est régénéré. Pas un tableau → `[]`.
 */
export function sanitizeLibraryCustomTypes(v: unknown): LibraryCustomType[] {
  if (!Array.isArray(v)) return [];
  const names = builtinNameKeys();
  const ids = new Set<string>();
  const out: LibraryCustomType[] = [];
  for (const raw of v) {
    if (out.length >= LIBRARY_CUSTOM_TYPES_MAX) break;
    const t = sanitizeLibraryCustomType(raw);
    if (!t) continue;
    const key = libraryTypeNameKey(t.name);
    if (names.has(key)) continue;
    if (ids.has(t.id)) t.id = newLibraryCustomTypeId(ids);
    names.add(key);
    ids.add(t.id);
    out.push(t);
  }
  return out;
}

/**
 * Type personnalisé neuf (id généré). Le nom est normalisé (pas validé : `validateLibraryTypeName` d'abord) ;
 * `layout` choisit le modèle de départ (« Par catégorie » par défaut).
 */
export function createLibraryCustomType(
  name: string,
  layout: LibraryLayoutId = "by_category",
  taken: ReadonlySet<string> = new Set(),
): LibraryCustomType {
  return {
    id: newLibraryCustomTypeId(taken),
    name: normalizeLibraryTypeName(name),
    enabled: true,
    root: "",
    template: libraryCustomTemplateFor(layout),
    rules: [],
  };
}

/** Type personnalisé `ref` de `c`, ou `undefined` (type intégré, ou id inconnu). */
export function findLibraryCustomType(c: LibrarySortConfig, ref: LibraryTypeRef): LibraryCustomType | undefined {
  return c.custom_types.find((t) => t.id === ref);
}

/** Un type de la bibliothèque, intégré ou personnalisé, vu de façon uniforme (listes et écrans de réglages). */
export interface LibraryTypeEntry {
  ref: LibraryTypeRef;
  label: string;
  builtin: boolean;
  /** Seuls les types personnalisés peuvent être supprimés / renommés. */
  removable: boolean;
  renamable: boolean;
  rule: LibraryRule;
}

/** Les 5 types intégrés (ordre fixe) puis les types personnalisés (ordre de la config). */
export function libraryTypeEntries(c: LibrarySortConfig): LibraryTypeEntry[] {
  const builtin = LIBRARY_PROFILES.map<LibraryTypeEntry>((p) => ({
    ref: p, label: LIBRARY_PROFILE_LABELS[p], builtin: true, removable: false, renamable: false, rule: c[p],
  }));
  const custom = c.custom_types.map<LibraryTypeEntry>((t) => ({
    ref: t.id, label: t.name, builtin: false, removable: true, renamable: true,
    rule: { enabled: t.enabled, root: t.root, template: t.template },
  }));
  return [...builtin, ...custom];
}

/** Configuration lue d'un fichier de préférences / d'une sauvegarde : champ par champ, repli sur le défaut. */
export function sanitizeLibrarySortConfig(v: unknown): LibrarySortConfig {
  const d = defaultLibrarySortConfig();
  if (!isObj(v)) return d;
  return {
    enabled: typeof v.enabled === "boolean" ? v.enabled : d.enabled,
    root: typeof v.root === "string" ? v.root : d.root,
    movie: sanitizeLibraryRule(v.movie, "movie"),
    series: sanitizeLibraryRule(v.series, "series"),
    anime: sanitizeLibraryRule(v.anime, "anime"),
    animation_movie: sanitizeLibraryRule(v.animation_movie, "animation_movie"),
    animation_series: sanitizeLibraryRule(v.animation_series, "animation_series"),
    custom_types: sanitizeLibraryCustomTypes(v.custom_types),
    no_season: isNoSeasonPolicy(v.no_season) ? v.no_season : d.no_season,
    if_exists: isLibraryExistsPolicy(v.if_exists) ? v.if_exists : d.if_exists,
    only_if_verified: typeof v.only_if_verified === "boolean" ? v.only_if_verified : d.only_if_verified,
    title_source: isTitleSource(v.title_source) ? v.title_source : d.title_source,
    merge_variants: typeof v.merge_variants === "boolean" ? v.merge_variants : d.merge_variants,
    review: LIBRARY_REVIEW_MODES.includes(v.review as LibraryReviewMode) ? (v.review as LibraryReviewMode) : d.review,
  };
}

/** Copie profonde (le job ne partage rien avec le store). */
export function cloneLibrarySortConfig(c: LibrarySortConfig): LibrarySortConfig {
  return {
    ...c,
    movie: { ...c.movie },
    series: { ...c.series },
    anime: { ...c.anime },
    animation_movie: { ...c.animation_movie },
    animation_series: { ...c.animation_series },
    custom_types: c.custom_types.map((t) => ({ ...t, rules: t.rules.map((r) => ({ ...r })) })),
  };
}

// ─── Migration des configs d'avant les types personnalisés ───────────────────

/**
 * `true` pour une config d'avant les types personnalisés : un objet SANS clé `custom_types` (5 règles fixes seulement).
 * Un `custom_types` présent mais invalide n'est pas « ancien » : c'est une donnée corrompue, que `sanitize*` ramène à `[]`.
 */
export function isLegacyLibrarySortConfig(v: unknown): boolean {
  return isObj(v) && !("custom_types" in v);
}

/**
 * Charge une config de n'importe quelle époque. Une config d'avant (5 champs fixes) est reprise SANS PERTE : mêmes
 * règles, mêmes racines, mêmes modèles, mêmes politiques, avec `custom_types: []`. Une config actuelle est simplement
 * assainie. Pure et idempotente : `migrate(migrate(x))` = `migrate(x)`. Aucun numéro de version n'est stocké : l'absence
 * de `custom_types` suffit à reconnaître l'ancien format, ce qui laisse les fichiers lisibles par les versions d'avant.
 */
export function migrateLibrarySortConfig(v: unknown): LibrarySortConfig {
  return sanitizeLibrarySortConfig(v);
}

/** `true` si la config est identique au défaut (sert au bouton « Réinitialiser »). */
export function isDefaultLibrarySortConfig(c: LibrarySortConfig): boolean {
  return JSON.stringify(c) === JSON.stringify(defaultLibrarySortConfig());
}

/** Dossier saisi ou collé : espaces et guillemets (« Copier en tant que chemin ») retirés ; vide → `null`. */
export function cleanLibraryDir(raw: string | null | undefined): string | null {
  return cleanDir(typeof raw === "string" ? raw.trim().replace(/^"+|"+$/g, "") : raw);
}

// ─── Job d'un fichier ────────────────────────────────────────────────────────

/**
 * Ce que reçoit Rust pour trier `f`. Le type de contenu est celui de la détection (correction manuelle >
 * base distante > heuristique) ; le titre et l'année viennent de `cleaned`, remplacés par ceux de TMDB selon
 * `config.title_source` (même règle que le nommage). Sans analyse (`cleaned` absent) : titre vide → Rust
 * répond « titre introuvable » plutôt que de ranger sous un nom inventé.
 * Après un renommage à la main, `renamed_to` fait suivre au dossier ce qui a changé dans le nom (côté Rust).
 */
export function libraryJobFor(
  f: Pick<AppFile, "cleaned" | "remote_kind" | "remote_state" | "library_mode" | "library_dir" | "library_type" | "content_kind_override" | "animation_override" | "filename" | "duration_secs" | "path" | "output_name" | "output_name_edited">,
  config: LibrarySortConfig,
): LibrarySortJob {
  const tmdb = tmdbNamingOf(f.remote_kind, f.remote_state, config.title_source);
  const cleaned = f.cleaned ? applyTmdbToCleaned(f.cleaned, tmdb) : null;
  return {
    config: cloneLibrarySortConfig(config),
    // Affectation manuelle > règles des types personnalisés > détection intégrée (`resolveLibraryType`, phase 2/3).
    profile: detectProfileKey(f as never, { customTypes: config.custom_types, manual: f.library_type ?? null }),
    title: cleaned?.title ?? "",
    year: cleaned?.year ?? "",
    season_episode: cleaned?.season_episode ?? "",
    file_mode: isLibraryFileMode(f.library_mode) ? f.library_mode : "auto",
    custom_dir: cleanLibraryDir(f.library_dir) ?? "",
    ...(f.output_name_edited ? { renamed_to: f.output_name } : {}),
  };
}

// ─── Surcharge par fichier (onglet Sortie) ────────────────────────────

/** Même règle que le préréglage et le dossier de sortie : plus modifiable une fois le fichier en file / terminé. */
export const canSetFileLibrary = canSetFilePreset;

/** Mode effectif d'un fichier (absent = « auto »). */
export function fileLibraryMode(f: Pick<AppFile, "library_mode"> & Partial<AppFile>): LibraryFileMode {
  if (isLibraryFileMode(f.library_mode)) return f.library_mode;
  // Vidéo personnelle : jamais rangée avec les films, sauf type de bibliothèque choisi à la main.
  return f.filename && !f.library_type && isPersonal(f as AppFile) ? "off" : "auto";
}

/**
 * Attribue `mode` (et `dir` pour « custom ») aux fichiers `paths` éligibles. « auto » retire les deux champs
 * (le fichier hérite des règles globales). « custom » sans dossier est refusé : Rust n'aurait rien à utiliser.
 */
export function assignFileLibrary(
  files: AppFile[],
  paths: string[],
  mode: LibraryFileMode,
  dir: string | null = null,
): { files: AppFile[]; changed: number } {
  const wanted = new Set(paths);
  const nextDir = mode === "custom" ? cleanLibraryDir(dir) : null;
  if (mode === "custom" && !nextDir) return { files, changed: 0 };
  let changed = 0;
  const out = files.map((f) => {
    if (!wanted.has(f.path) || !canSetFileLibrary(f)) return f;
    if (fileLibraryMode(f) === mode && cleanLibraryDir(f.library_dir) === nextDir) return f;
    changed++;
    const { library_mode: _m, library_dir: _d, ...rest } = f;
    if (mode === "auto") return rest as AppFile;
    return (nextDir ? { ...rest, library_mode: mode, library_dir: nextDir } : { ...rest, library_mode: mode }) as AppFile;
  });
  return { files: out, changed };
}

/**
 * Affecte à la main le type personnalisé `typeId` aux fichiers `paths` éligibles (`null` = retour à la détection normale).
 * Même règle d'éligibilité que `assignFileLibrary` (pas de modification d'un fichier en file / terminé).
 */
export function assignFileLibraryType(
  files: AppFile[],
  paths: string[],
  typeId: LibraryCustomTypeId | null,
): { files: AppFile[]; changed: number } {
  const wanted = new Set(paths);
  let changed = 0;
  const out = files.map((f) => {
    if (!wanted.has(f.path) || !canSetFileLibrary(f)) return f;
    if ((f.library_type ?? null) === typeId) return f;
    changed++;
    const { library_type: _t, ...rest } = f;
    return (typeId ? { ...rest, library_type: typeId } : rest) as AppFile;
  });
  return { files: out, changed };
}

// ─── Retour utilisateur ──────────────────────────────────────────────────────

export interface LibrarySortFeedback {
  level: "success" | "warn" | "info";
  log: string;
}

/** Une ligne de journal en fin de fichier : rangé → succès ; en attente → info ; non fait / impossible → avertissement. */
export function librarySortFeedback(r: LibrarySortResult): LibrarySortFeedback {
  if (r.outcome === "pending") return { level: "info", log: `🗂 ${r.message}` };
  const done = r.outcome === "moved";
  return { level: done ? "success" : "warn", log: done ? `🗂 ${r.message}` : r.message };
}

// ─── Exemples pour l'aperçu des réglages ─────────────────────────────────────

/** Données d'exemple d'un type de contenu (aperçu : « un fichier de ce type serait rangé dans… »). */
export const LIBRARY_EXAMPLES: Record<LibraryProfile, { title: string; year: string; season_episode: string; file: string }> = {
  movie:            { title: "Dune",            year: "2021", season_episode: "",       file: "Dune (2021).mkv" },
  series:           { title: "Dark",            year: "2017", season_episode: "S02E05", file: "Dark S02E05.mkv" },
  anime:            { title: "Frieren",         year: "2023", season_episode: "S01E12", file: "Frieren S01E12.mkv" },
  animation_movie:  { title: "Spider-Man Across the Spider-Verse", year: "2023", season_episode: "", file: "Spider-Man Across the Spider-Verse (2023).mkv" },
  animation_series: { title: "Arcane",          year: "2021", season_episode: "S01E03", file: "Arcane S01E03.mkv" },
};

/** Exemple d'un type personnalisé (même forme que `LIBRARY_EXAMPLES`) : un contenu avec saisons, `{kind}` = son nom. */
export const LIBRARY_CUSTOM_EXAMPLE = {
  title: "Planète Terre", year: "2006", season_episode: "S01E03", file: "Planète Terre S01E03.mkv",
} as const;

/** Exemple d'un type de la bibliothèque, intégré ou personnalisé (`ref` inconnu = exemple personnalisé). */
export function libraryExampleFor(ref: LibraryTypeRef): { title: string; year: string; season_episode: string; file: string } {
  return LIBRARY_PROFILES.includes(ref as LibraryProfile) ? LIBRARY_EXAMPLES[ref as LibraryProfile] : { ...LIBRARY_CUSTOM_EXAMPLE };
}

/** Job d'exemple pour l'aperçu d'un type (jamais envoyé à l'encodeur). */
export function exampleLibraryJob(profile: LibraryProfile, config: LibrarySortConfig): { job: LibrarySortJob; fileName: string } {
  const ex = LIBRARY_EXAMPLES[profile];
  return {
    fileName: ex.file,
    job: {
      config: cloneLibrarySortConfig(config),
      profile,
      title: ex.title,
      year: ex.year,
      season_episode: ex.season_episode,
      file_mode: "auto",
      custom_dir: "",
    },
  };
}
