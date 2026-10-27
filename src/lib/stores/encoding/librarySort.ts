// librarySort.ts — tri du fichier ENCODÉ dans une bibliothèque (helpers purs, sans store ni Tauri).
// Miroir de `services::library_sort` côté Rust : mêmes valeurs, mêmes défauts. La LOGIQUE de chemin
// (modèle, saison, assainissement Windows) n'existe que côté Rust ; le front l'interroge via la commande
// `preview_library_path`, ce qui garantit que l'aperçu et le rangement réel ne divergent jamais.

import type {
  AppFile, LibraryExistsPolicy, LibraryFileMode, LibraryProfile, LibraryRule, LibrarySortConfig,
  LibraryReviewMode, LibrarySortJob, LibrarySortResult, NoSeasonPolicy, TitleSource,
} from "../types";
import { LIBRARY_EXISTS_POLICIES, LIBRARY_FILE_MODES, LIBRARY_REVIEW_MODES, NO_SEASON_POLICIES } from "../types";
import { detectProfileKey, PROFILE_LABELS } from "./contentProfiles";
import { applyTmdbToCleaned, isTitleSource, tmdbNamingOf } from "../tmdbNaming";
import { canSetFilePreset } from "../files/presetAssign";
import { cleanDir } from "../files/outputDir";

/** Les 5 types de contenu, dans l'ordre d'affichage. */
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
    segs.push(label ? `${label} ${token}` : token);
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
  if (segs.length - ti === 2) {
    const m = /^(?:(.*) )?\{(season|season_n)\}$/.exec(segs[ti + 1]);
    if (!m || (m[1] && /[{}]/.test(m[1]))) return null;
    season = m[2] === "season" ? "pad" : "plain";
    seasonLabel = m[1] ?? "";
  }
  return { category, year: titleSeg === "{title} ({year})", season, seasonLabel };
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
}

export const LIBRARY_LAYOUTS: readonly LibraryLayout[] = [
  {
    id: "by_category", label: "Par catégorie", desc: "Chaque type a son dossier, puis un dossier par titre et par saison.",
    templates: { ...DEFAULT_LIBRARY_TEMPLATES },
  },
  {
    id: "no_season", label: "Sans saisons", desc: "Comme « Par catégorie », mais tous les épisodes d'une série dans le même dossier.",
    templates: {
      movie: "Films/{title} ({year})", series: "Séries/{title}", anime: "Animés/{title}",
      animation_movie: "Films d'animation/{title} ({year})", animation_series: "Séries d'animation/{title}",
    },
  },
  {
    id: "by_title", label: "Directement par titre", desc: "Pas de dossier de catégorie : un dossier par titre, directement dans la bibliothèque.",
    templates: {
      movie: "{title} ({year})", series: "{title}/Saison {season}", anime: "{title}/Saison {season}",
      animation_movie: "{title} ({year})", animation_series: "{title}/Saison {season}",
    },
  },
];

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
export function illustrateTemplate(template: string, ex: { title: string; year: string; season_episode: string }): string[] {
  const m = /S(\d+)/i.exec(ex.season_episode);
  const n = m ? parseInt(m[1], 10) : null;
  return template
    .replace(/\{title\}/g, ex.title)
    .replace(/\{year\}/g, ex.year)
    .replace(/\{season_n\}/g, n === null ? "" : String(n))
    .replace(/\{season\}/g, n === null ? "" : String(n).padStart(2, "0"))
    .replace(/\{kind\}/g, "")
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
  { token: "{kind}",     desc: "Type de contenu", example: "Série" },
];

export const NO_SEASON_OPTIONS: readonly { id: NoSeasonPolicy; label: string; desc: string }[] = [
  { id: "omit",    label: "Omettre le dossier",  desc: "Épisode absolu (EP1180) : le dossier de saison est simplement absent." },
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
  { id: "auto",   label: "Auto",       desc: "Règles de Paramètres › Bibliothèque." },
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
  };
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
 */
export function libraryJobFor(
  f: Pick<AppFile, "cleaned" | "remote_kind" | "remote_state" | "library_mode" | "library_dir" | "content_kind_override" | "animation_override" | "filename" | "duration_secs" | "path">,
  config: LibrarySortConfig,
): LibrarySortJob {
  const tmdb = tmdbNamingOf(f.remote_kind, f.remote_state, config.title_source);
  const cleaned = f.cleaned ? applyTmdbToCleaned(f.cleaned, tmdb) : null;
  return {
    config: cloneLibrarySortConfig(config),
    profile: detectProfileKey(f as never),
    title: cleaned?.title ?? "",
    year: cleaned?.year ?? "",
    season_episode: cleaned?.season_episode ?? "",
    file_mode: isLibraryFileMode(f.library_mode) ? f.library_mode : "auto",
    custom_dir: cleanLibraryDir(f.library_dir) ?? "",
  };
}

// ─── Surcharge par fichier (onglet Configuration) ────────────────────────────

/** Même règle que le préréglage et le dossier de sortie : plus modifiable une fois le fichier en file / terminé. */
export const canSetFileLibrary = canSetFilePreset;

/** Mode effectif d'un fichier (absent = « auto »). */
export function fileLibraryMode(f: Pick<AppFile, "library_mode">): LibraryFileMode {
  return isLibraryFileMode(f.library_mode) ? f.library_mode : "auto";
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

// ─── Retour utilisateur ──────────────────────────────────────────────────────

export interface LibrarySortFeedback {
  level: "success" | "warn" | "info";
  log: string;
}

/** Une ligne de journal en fin de fichier : rangé → succès ; en attente → info ; non fait / impossible → avertissement. */
export function librarySortFeedback(r: LibrarySortResult): LibrarySortFeedback {
  if (r.outcome === "pending") return { level: "info", log: `🗂 ${r.message}` };
  const done = r.outcome === "moved";
  return { level: done ? "success" : "warn", log: `${done ? "🗂" : "⚠"} ${r.message}` };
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
