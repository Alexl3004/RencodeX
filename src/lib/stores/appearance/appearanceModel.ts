// appearanceModel.ts
// Modèle pur des réglages d'apparence (taille, densité, arrondi, barre latérale,
// polices, couleurs d'état, thèmes personnalisés) : valeurs par défaut,
// nettoyage de ce qui vient du stockage, conversion en variables CSS, import /
// export de thèmes. Aucune dépendance Svelte / Tauri / DOM → testable seul.
// Application au DOM et persistance : appearance.svelte.ts.

import { isValidHex, DARK_COMBOS } from "./theme.svelte";
import { DEFAULT_CODEC_ALERT_PREFS, sanitizeCodecAlertPrefs, type CodecAlertPrefs } from "./codecAlertPrefsModel";
import { DEFAULT_NOTICE_PREFS, sanitizeNoticePrefs, type NoticePrefs } from "./noticePrefsModel";
import { DEFAULT_MOTION, sanitizeMotion, type MotionPrefs } from "./motionModel";

export type Density = "compact" | "normal" | "comfortable";
/** Lignes de la liste de fichiers : « two » = nom + détails (56 px), « one » = nom seul, façon Explorateur (32 px). */
export type ListLines = "two" | "one";
/** Hauteur de base (px) d'une ligne de la liste, avant le facteur de densité. */
export const LIST_ROW_BASE: Record<ListLines, number> = { two: 56, one: 32 };
export type FontScale = "small" | "normal" | "large" | "xlarge";

export interface StatusColors {
  success?: string;
  danger?:  string;
  warning?: string;
}

export interface CustomTheme {
  id:     string;
  label:  string;
  dark:   boolean;
  bg:     string;
  accent: string;
  status?: StatusColors;
}

/** Modifications apportées à un thème par défaut (le thème d'origine reste intact). */
export interface ThemeOverride {
  label?:  string;
  dark?:   boolean;
  bg?:     string;
  accent?: string;
}

/** Thème tel qu'affiché dans la liste : par défaut ou personnalisé, avec ses modifications appliquées. */
export interface ListedTheme {
  id:       string;
  label:    string;
  dark:     boolean;
  bg:       string;
  accent:   string;
  status?:  StatusColors;
  builtin:  boolean;
  /** Thème par défaut dont les valeurs ont été modifiées. */
  modified: boolean;
}

export interface AppearanceSettings {
  /** Zoom de l'interface en % (90–150). */
  uiScale:        number;
  density:        Density;
  /** Une ou deux lignes par fichier dans la liste. */
  listLines:      ListLines;
  /** Taille du texte seul (échelle `--fs-*`), sans toucher aux icônes ni aux marges. */
  fontScale:      FontScale;
  /** Rayon de base des coins en px (0–16) = `--radius-sm`. */
  radius:         number;
  /** Largeur de la barre latérale dépliée, en px (160–320). */
  sidebarWidth:   number;
  showNavDesc:    boolean;
  /** "" = police par défaut de l'application. */
  fontUi:         string;
  fontMono:       string;
  status:         StatusColors;
  customThemes:   CustomTheme[];
  /** Modifications des thèmes par défaut, par id. */
  themeOverrides: Record<string, ThemeOverride>;
  /** Ids des thèmes par défaut supprimés de la liste. */
  hiddenThemes:   string[];
  /** Alertes « source déjà en HEVC / AV1 » : codecs, portée, affichage. */
  codecAlert:     CodecAlertPrefs;
  /** Messages flottants de l'app (NoticeBar) : catégories, durées, position, apparence. */
  notice:         NoticePrefs;
  /** Animations de l'interface : niveau, vitesse globale, une option par famille. */
  motion:         MotionPrefs;
  /** Accent « couleur de Windows » (désactivé par défaut) : remplace l'accent du thème à l'affichage. */
  systemAccent:   boolean;
}

export const FONT_SCALE_FACTOR: Record<FontScale, number> = { small: 0.92, normal: 1, large: 1.1, xlarge: 1.2 };
/** Tailles de base (px) des variables `--fs-*` — doit rester aligné sur app.css. */
export const FONT_SIZES_BASE = { "--fs-2xs": 11, "--fs-xs": 12, "--fs-sm": 13, "--fs-md": 14, "--fs-lg": 16 } as const;

export const UI_SCALES: readonly number[] = [90, 100, 110, 125, 150];
export const RADIUS_RANGE    = { min: 0,   max: 16,  default: 6 } as const;
export const SIDEBAR_RANGE   = { min: 160, max: 320, default: 200 } as const;

export const DEFAULT_FONT_UI =
  '"Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial';
export const DEFAULT_FONT_MONO =
  '"Cascadia Mono", Consolas, "SF Mono", Menlo, "Liberation Mono"';

/** Couleurs d'état par défaut (voir app.css), selon le mode. */
export const DEFAULT_STATUS = {
  dark:  { success: "#6fb383", danger: "#e57368", warning: "#c4a25f" },  // ≥ 4,5:1 sur #272727
  light: { success: "#296b41", danger: "#a93832", warning: "#79591e" },  // ≥ 4,5:1 sur les couches claires (app.css, mode clair)
} as const;

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  uiScale: 100,
  density: "normal",
  listLines: "one",  // direction Studio : tableau dense de 32 px par défaut ; « two » = mode Confort
  fontScale: "normal",
  radius: RADIUS_RANGE.default,
  sidebarWidth: SIDEBAR_RANGE.default,
  showNavDesc: true,
  fontUi: "",
  fontMono: "",
  status: {},
  customThemes: [],
  themeOverrides: {},
  hiddenThemes: [],
  codecAlert: { ...DEFAULT_CODEC_ALERT_PREFS },
  notice: { ...DEFAULT_NOTICE_PREFS },
  motion: { ...DEFAULT_MOTION },
  systemAccent: false,
};

const DENSITY_FACTOR: Record<Density, number> = { compact: 0.85, normal: 1, comfortable: 1.15 };

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const num = (v: unknown, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;

/** Nom de police sûr : retire guillemets, barres, point-virgule, accolades, retours. */
export function sanitizeFontName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/["'\;{}<>\n\r]/g, "").trim().slice(0, 60);
}

function sanitizeStatus(raw: unknown): StatusColors {
  const out: StatusColors = {};
  if (raw && typeof raw === "object") {
    for (const k of ["success", "danger", "warning"] as const) {
      const v = (raw as Record<string, unknown>)[k];
      if (typeof v === "string" && isValidHex(v)) out[k] = v.toLowerCase();
    }
  }
  return out;
}

export function sanitizeCustomTheme(raw: unknown): CustomTheme | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const label = typeof r.label === "string" ? r.label.trim().slice(0, 40) : "";
  if (!label || typeof r.bg !== "string" || typeof r.accent !== "string") return null;
  if (!isValidHex(r.bg) || !isValidHex(r.accent)) return null;
  const status = sanitizeStatus(r.status);
  return {
    id: typeof r.id === "string" && r.id ? r.id : "",
    label,
    dark: r.dark !== false,
    bg: r.bg.toLowerCase(),
    accent: r.accent.toLowerCase(),
    ...(Object.keys(status).length ? { status } : {}),
  };
}

export const BUILTIN_THEMES = [...DARK_COMBOS];
const BUILTIN_IDS = new Set(BUILTIN_THEMES.map((t) => t.id));

function sanitizeOverrides(raw: unknown): Record<string, ThemeOverride> {
  const out: Record<string, ThemeOverride> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!BUILTIN_IDS.has(id) || !v || typeof v !== "object") continue;
    const r = v as Record<string, unknown>;
    const o: ThemeOverride = {};
    if (typeof r.label === "string" && r.label.trim()) o.label = r.label.trim().slice(0, 40);
    if (typeof r.dark === "boolean") o.dark = r.dark;
    if (typeof r.bg === "string" && isValidHex(r.bg)) o.bg = r.bg.toLowerCase();
    if (typeof r.accent === "string" && isValidHex(r.accent)) o.accent = r.accent.toLowerCase();
    if (Object.keys(o).length) out[id] = o;
  }
  return out;
}

function sanitizeHidden(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x): x is string => typeof x === "string" && BUILTIN_IDS.has(x)))];
}

/** Liste complète des thèmes (par défaut non supprimés + personnalisés), modifications appliquées. */
export function listThemes(s: Pick<AppearanceSettings, "customThemes" | "themeOverrides" | "hiddenThemes">): ListedTheme[] {
  const hidden = new Set(s.hiddenThemes);
  const builtin: ListedTheme[] = BUILTIN_THEMES
    .filter((t) => !hidden.has(t.id))
    .map((t) => {
      const o = s.themeOverrides[t.id];
      return {
        id: t.id,
        label:  o?.label  ?? t.label,
        dark:   o?.dark   ?? t.dark,
        bg:     o?.bg     ?? t.bg,
        accent: o?.accent ?? t.accent,
        builtin: true,
        modified: !!o && Object.keys(o).length > 0,
      };
    });
  const custom: ListedTheme[] = s.customThemes.map((t) => ({ ...t, builtin: false, modified: false }));
  return [...builtin, ...custom];
}

/** Réglages valides à partir de n'importe quoi (stockage ancien, corrompu, partiel). */
export function sanitizeAppearance(raw: unknown): AppearanceSettings {
  const d = DEFAULT_APPEARANCE;
  if (!raw || typeof raw !== "object") return { ...d, status: {}, customThemes: [], themeOverrides: {}, hiddenThemes: [], codecAlert: { ...DEFAULT_CODEC_ALERT_PREFS }, notice: { ...DEFAULT_NOTICE_PREFS }, motion: { ...DEFAULT_MOTION } };
  const r = raw as Record<string, unknown>;

  const scale = num(r.uiScale, d.uiScale);
  const themes: CustomTheme[] = [];
  if (Array.isArray(r.customThemes)) {
    for (const t of r.customThemes) {
      const ok = sanitizeCustomTheme(t);
      if (ok && ok.id && !themes.some((x) => x.id === ok.id)) themes.push(ok);
    }
  }

  return {
    uiScale: clamp(Math.round(scale), UI_SCALES[0], UI_SCALES[UI_SCALES.length - 1]),
    density: r.density === "compact" || r.density === "comfortable" ? r.density : "normal",
    // Valeur enregistrée conservée telle quelle ; absente ou invalide → défaut (une ligne).
    listLines: r.listLines === "one" || r.listLines === "two" ? r.listLines : d.listLines,
    fontScale: r.fontScale === "small" || r.fontScale === "large" || r.fontScale === "xlarge" ? r.fontScale : "normal",
    radius: clamp(Math.round(num(r.radius, d.radius)), RADIUS_RANGE.min, RADIUS_RANGE.max),
    sidebarWidth: clamp(Math.round(num(r.sidebarWidth, d.sidebarWidth)), SIDEBAR_RANGE.min, SIDEBAR_RANGE.max),
    showNavDesc: r.showNavDesc !== false,
    fontUi: sanitizeFontName(r.fontUi),
    fontMono: sanitizeFontName(r.fontMono),
    status: sanitizeStatus(r.status),
    customThemes: themes,
    themeOverrides: sanitizeOverrides(r.themeOverrides),
    hiddenThemes: sanitizeHidden(r.hiddenThemes),
    codecAlert: sanitizeCodecAlertPrefs(r.codecAlert),
    notice: sanitizeNoticePrefs(r.notice),
    // Anciennes configs : la vitesse / le mouvement étaient réglés dans l'ancienne clé `toast` (lue ici, plus jamais écrite).
    motion: sanitizeMotion(r.motion, r.toast),
    systemAccent: r.systemAccent === true,
  };
}

/** Variables CSS posées sur <html>. `null` = retirer la variable (valeur par défaut de app.css). */
export function cssVars(s: AppearanceSettings): Record<string, string | null> {
  const f = DENSITY_FACTOR[s.density];
  const r = s.radius;
  const px = (n: number) => `${Math.round(n * 10) / 10}px`;
  const fs = FONT_SCALE_FACTOR[s.fontScale];
  const fsVars = Object.fromEntries(
    Object.entries(FONT_SIZES_BASE).map(([k, base]) => [k, fs === 1 ? null : px(base * fs)]),
  ) as Record<string, string | null>;
  return {
    ...fsVars,
    "--radius-xs": px(r * 0.67),
    "--radius-sm": px(r),
    "--radius-md": px(r * 1.33),
    "--radius-lg": px(r * 1.67),
    "--sidebar-w": px(s.sidebarWidth),
    "--nav-item-h": px(48 * f),
    "--row-h": px(44 * f),
    "--row-h-done": px(LIST_ROW_BASE[s.listLines] * f),
    // Vue grille de la file (cellules jointives) : largeur minimale d'une cellule et largeur de sa vignette suivent la densité.
    "--cell-min": px(300 * f),
    "--cell-thumb": px(96 * f),
    "--font-ui":   s.fontUi   ? `"${s.fontUi}", ${DEFAULT_FONT_UI}`     : null,
    "--font-mono": s.fontMono ? `"${s.fontMono}", ${DEFAULT_FONT_MONO}` : null,
    "--color-success": s.status.success ?? null,
    "--color-danger":  s.status.danger  ?? null,
    "--color-warning": s.status.warning ?? null,
  };
}

// ── Thèmes personnalisés : export / import ─────────────────────────────────

export const THEME_FILE_KIND = "rencodex-themes";

export function exportThemes(themes: CustomTheme[]): string {
  return JSON.stringify(
    { kind: THEME_FILE_KIND, version: 1, themes: themes.map(({ label, dark, bg, accent, status }) => ({ label, dark, bg, accent, ...(status ? { status } : {}) })) },
    null, 2,
  );
}

/** Lit un fichier d'export (ou un thème isolé). Ignore les entrées invalides. */
export function parseThemesFile(text: string): { themes: Omit<CustomTheme, "id">[]; skipped: number } {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error("Fichier JSON invalide."); }
  const list: unknown[] = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as { themes?: unknown }).themes)
      ? (data as { themes: unknown[] }).themes
      : data && typeof data === "object" ? [data] : [];
  const themes: Omit<CustomTheme, "id">[] = [];
  let skipped = 0;
  for (const raw of list.slice(0, 200)) {
    const t = sanitizeCustomTheme(raw);
    if (!t) { skipped++; continue; }
    const { id: _id, ...rest } = t;
    themes.push(rest);
  }
  if (themes.length === 0) throw new Error("Aucun thème valide dans ce fichier.");
  return { themes, skipped };
}

/** Libellé libre sans doublon : « Nom », « Nom (2) », « Nom (3) »… */
export function uniqueLabel(label: string, existing: string[]): string {
  const base = label.trim().slice(0, 40) || "Thème";
  const taken = new Set(existing.map((l) => l.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) {
    const cand = `${base} (${i})`;
    if (!taken.has(cand.toLowerCase())) return cand;
  }
}