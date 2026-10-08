// appearanceModel.ts
// Modèle pur des réglages d'apparence (taille, densité, arrondi, barre latérale,
// polices, couleurs d'état, thèmes personnalisés) : valeurs par défaut,
// nettoyage de ce qui vient du stockage, conversion en variables CSS, import /
// export de thèmes. Aucune dépendance Svelte / Tauri / DOM → testable seul.
// Application au DOM et persistance : appearance.svelte.ts.

import { isValidHex } from "./theme.svelte";

export type Density = "compact" | "normal" | "comfortable";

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

export interface AppearanceSettings {
  /** Zoom de l'interface en % (90–150). */
  uiScale:        number;
  density:        Density;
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
}

export const UI_SCALES: readonly number[] = [90, 100, 110, 125, 150];
export const RADIUS_RANGE    = { min: 0,   max: 16,  default: 6 } as const;
export const SIDEBAR_RANGE   = { min: 160, max: 320, default: 200 } as const;

export const DEFAULT_FONT_UI =
  '"Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial';
export const DEFAULT_FONT_MONO =
  '"Cascadia Mono", Consolas, "SF Mono", Menlo, "Liberation Mono"';

/** Couleurs d'état par défaut (voir app.css), selon le mode. */
export const DEFAULT_STATUS = {
  dark:  { success: "#5a9a6b", danger: "#c2504a", warning: "#86744e" },
  light: { success: "#2f7a4a", danger: "#b03a34", warning: "#94702a" },
} as const;

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  uiScale: 100,
  density: "normal",
  radius: RADIUS_RANGE.default,
  sidebarWidth: SIDEBAR_RANGE.default,
  showNavDesc: true,
  fontUi: "",
  fontMono: "",
  status: {},
  customThemes: [],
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

/** Réglages valides à partir de n'importe quoi (stockage ancien, corrompu, partiel). */
export function sanitizeAppearance(raw: unknown): AppearanceSettings {
  const d = DEFAULT_APPEARANCE;
  if (!raw || typeof raw !== "object") return { ...d, status: {}, customThemes: [] };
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
    radius: clamp(Math.round(num(r.radius, d.radius)), RADIUS_RANGE.min, RADIUS_RANGE.max),
    sidebarWidth: clamp(Math.round(num(r.sidebarWidth, d.sidebarWidth)), SIDEBAR_RANGE.min, SIDEBAR_RANGE.max),
    showNavDesc: r.showNavDesc !== false,
    fontUi: sanitizeFontName(r.fontUi),
    fontMono: sanitizeFontName(r.fontMono),
    status: sanitizeStatus(r.status),
    customThemes: themes,
  };
}

/** Variables CSS posées sur <html>. `null` = retirer la variable (valeur par défaut de app.css). */
export function cssVars(s: AppearanceSettings): Record<string, string | null> {
  const f = DENSITY_FACTOR[s.density];
  const r = s.radius;
  const px = (n: number) => `${Math.round(n * 10) / 10}px`;
  return {
    "--radius-xs": px(r * 0.67),
    "--radius-sm": px(r),
    "--radius-md": px(r * 1.33),
    "--radius-lg": px(r * 1.67),
    "--sidebar-w": px(s.sidebarWidth),
    "--nav-item-h": px(48 * f),
    "--row-h": px(44 * f),
    "--row-h-done": px(58 * f),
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