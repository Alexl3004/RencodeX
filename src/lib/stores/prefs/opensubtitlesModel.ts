/**
 * Paramètres › OpenSubtitles : logique pure (aucune dépendance Svelte / Tauri), testable seule.
 *
 * Miroir TS de `OpenSubtitlesConfig` (`models.rs`, champs en snake_case). Les secrets (clé API, mot de passe)
 * ne sont JAMAIS gardés dans l'état de l'interface : le store n'en retient que la présence (`hasApiKey`,
 * `hasPassword`). À l'enregistrement, seuls les champs réellement saisis remplacent la valeur du disque.
 */

export interface OpenSubtitlesConfig {
  enabled: boolean;
  api_key: string | null;
  username: string | null;
  password: string | null;
  /** Codes ISO 639-1, par ordre de préférence. */
  preferred_languages: string[];
}

export const OS_DEFAULTS: Readonly<OpenSubtitlesConfig> = {
  enabled: false,
  api_key: null,
  username: null,
  password: null,
  preferred_languages: ["fr"],
};

/** Valeur affichée à la place d'un secret déjà enregistré (jamais la vraie valeur). */
export const SECRET_MASK = "••••••••";

/** Champs du compte dans Paramètres › OpenSubtitles : l'en-tête y mène quand il en manque un. */
export const OS_FIELD_IDS = { key: "os-api-key", user: "os-username", pass: "os-password" } as const;

export interface LanguageOption { code: string; label: string }

/** Langues proposées (ISO 639-1). Un code déjà enregistré mais absent de cette liste reste affiché (voir `languageEntries`). */
export const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  { code: "fr", label: "Français" },
  { code: "en", label: "Anglais" },
  { code: "es", label: "Espagnol" },
  { code: "de", label: "Allemand" },
  { code: "it", label: "Italien" },
  { code: "pt", label: "Portugais" },
  { code: "ru", label: "Russe" },
  { code: "ja", label: "Japonais" },
  { code: "zh-cn", label: "Chinois" },
];

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

/** Bloc `opensubtitles` de `load_config` (absent, partiel ou mal typé → valeurs d'usine pour les champs manquants). */
export function parseOpenSubtitles(raw: unknown): OpenSubtitlesConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const langs = Array.isArray(r.preferred_languages)
    ? r.preferred_languages.filter((l): l is string => typeof l === "string" && l.trim() !== "").map((l) => l.trim().toLowerCase())
    : [...OS_DEFAULTS.preferred_languages];
  return {
    enabled: r.enabled === true,
    api_key: str(r.api_key),
    username: str(r.username),
    password: str(r.password),
    preferred_languages: [...new Set(langs)],
  };
}

/** Clé, identifiant et mot de passe présents (même règle que `client_from_config` côté Rust). */
export function isConfigured(c: Pick<OpenSubtitlesConfig, "api_key" | "username" | "password">): boolean {
  return !!c.api_key?.trim() && !!c.username?.trim() && !!c.password;
}

/** La recherche peut partir : activée ET configurée. */
export function isOpenSubtitlesActive(c: OpenSubtitlesConfig): boolean {
  return c.enabled && isConfigured(c);
}

/** `current` = config complète lue (`load_config`) ; le reste de la config est conservé, seul `opensubtitles` change. */
export function withOpenSubtitles(current: Record<string, unknown>, patch: Partial<OpenSubtitlesConfig>): Record<string, unknown> {
  return { ...current, opensubtitles: { ...parseOpenSubtitles(current.opensubtitles), ...patch } };
}

// ── Formulaire : brouillon, modification, patch ─────────────────────────────

/** Ce que le store retient d'un enregistrement : aucun secret, seulement leur présence. */
export interface SavedSnapshot {
  enabled: boolean;
  username: string;
  languages: string[];
  hasApiKey: boolean;
  hasPassword: boolean;
}

/** Saisie en cours. Un secret vide = inchangé. */
export interface FormDraft {
  enabled: boolean;
  username: string;
  languages: string[];
  apiKey: string;
  password: string;
}

export function snapshotOf(c: OpenSubtitlesConfig): SavedSnapshot {
  return {
    enabled: c.enabled,
    username: c.username ?? "",
    languages: [...c.preferred_languages],
    hasApiKey: !!c.api_key?.trim(),
    hasPassword: !!c.password,
  };
}

export function draftOf(s: SavedSnapshot): FormDraft {
  return { enabled: s.enabled, username: s.username, languages: [...s.languages], apiKey: "", password: "" };
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Des modifications ne sont pas enregistrées. */
export function isDirty(saved: SavedSnapshot, d: FormDraft): boolean {
  return (
    d.enabled !== saved.enabled ||
    d.username.trim() !== saved.username ||
    !sameList(d.languages, saved.languages) ||
    d.apiKey.trim() !== "" ||
    d.password !== ""
  );
}

/**
 * Champs à écrire. Un secret non modifié est ABSENT du patch : `withOpenSubtitles` garde alors la valeur du disque
 * (relue juste avant, jamais conservée dans l'état).
 */
export function buildPatch(d: FormDraft): Partial<OpenSubtitlesConfig> {
  const patch: Partial<OpenSubtitlesConfig> = {
    enabled: d.enabled,
    username: d.username.trim() === "" ? null : d.username.trim(),
    preferred_languages: [...d.languages],
  };
  if (d.apiKey.trim() !== "") patch.api_key = d.apiKey.trim();
  if (d.password !== "") patch.password = d.password;
  return patch;
}

/** « Configuration incomplète » : activée, mais il manque la clé ou les identifiants (en tenant compte de la saisie). */
export function isIncomplete(saved: SavedSnapshot, d: FormDraft): boolean {
  const key = d.apiKey.trim() !== "" || saved.hasApiKey;
  const pass = d.password !== "" || saved.hasPassword;
  return d.enabled && !(key && d.username.trim() !== "" && pass);
}

export function activationStatus(enabled: boolean, incomplete: boolean): string {
  if (!enabled) return "Désactivée : aucune requête n'est envoyée à OpenSubtitles.";
  if (incomplete) return "Configuration incomplète : ajoutez une clé API et vos identifiants.";
  return "Active : la recherche de sous-titres est disponible dans l'inspecteur.";
}

// ── Langues ─────────────────────────────────────────────────────────────────

/** Liste affichée : les langues proposées, puis les codes enregistrés qui n'y figurent pas. */
export function languageEntries(selected: readonly string[]): LanguageOption[] {
  const known = new Set(LANGUAGE_OPTIONS.map((l) => l.code));
  const extra = selected.filter((c) => !known.has(c)).map((c) => ({ code: c, label: c.toUpperCase() }));
  return [...LANGUAGE_OPTIONS, ...extra];
}

/** Ajoute (en dernier) ou retire une langue ; l'ordre des autres est conservé. */
export function toggleLanguage(list: readonly string[], code: string): string[] {
  return list.includes(code) ? list.filter((c) => c !== code) : [...list, code];
}

/** Monte (`-1`) ou descend (`+1`) une langue dans l'ordre de préférence ; hors bornes ou absente : inchangé. */
export function moveLanguage(list: readonly string[], code: string, dir: -1 | 1): string[] {
  const i = list.indexOf(code);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return [...list];
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

export const languageLabel = (code: string): string => languageEntries([code]).find((l) => l.code === code)?.label ?? code.toUpperCase();

// ── Quota ───────────────────────────────────────────────────────────────────

export interface Quota { remaining: number | null; reset_at: string | null }

export function quotaLine(q: Quota | null): string {
  if (!q || q.remaining === null) return "—";
  return `${q.remaining} téléchargement${q.remaining > 1 ? "s" : ""}`;
}

/** « dans 3 h », « dans 20 min », « imminente ». `null` si la date est absente ou illisible. */
export function resetIn(resetAt: string | null, now: number): string | null {
  if (!resetAt) return null;
  const t = Date.parse(resetAt);
  if (!Number.isFinite(t)) return null;
  const min = Math.round((t - now) / 60_000);
  if (min <= 0) return "imminente";
  if (min < 60) return `dans ${min} min`;
  const h = Math.round(min / 60);
  return `dans ${h} h`;
}

// ── Attribution ─────────────────────────────────────────────────────────────

/** ⚠ Formulation à vérifier sur opensubtitles.com avant diffusion. */
export const OS_ATTRIBUTION_EN = "Subtitles provided by OpenSubtitles.com";
export const OS_ATTRIBUTION_FR = "Sous-titres fournis par OpenSubtitles.com.";
