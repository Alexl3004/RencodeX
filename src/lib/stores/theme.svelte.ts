// Svelte 5 runes-based theme store

const DEFAULT_ACCENT_DARK  = "#b8adad";
const DEFAULT_BG_DARK      = "#212121";
const DEFAULT_ACCENT_LIGHT = "#2f74ad";
const DEFAULT_BG_LIGHT     = "#f0f0f0";

// Anciennes valeurs par défaut (violet). Si elles sont encore enregistrées, on
// considère que l'utilisateur n'a rien personnalisé et on applique le nouveau
// thème. Les couleurs choisies volontairement sont conservées.
const LEGACY_DEFAULT_ACCENTS = ["#7c6af7", "#5b4bd6", "#6b93b8", "#c5c8cd", "#3f6a94", "#3a7cb5"];
const LEGACY_DEFAULT_BGS     = ["#14151b", "#f4f5f9", "#1c1d1f", "#f3f4f6", "#303030"];

const ACCENT_STORAGE_KEY = "accentColor";
const BG_STORAGE_KEY     = "bgColor";
const THEME_STORAGE_KEY  = "theme";

export type ThemeCombo = {
  id:     string;
  label:  string;
  bg:     string;
  accent: string;
  dark:   boolean;
};

export const DARK_COMBOS: ThemeCombo[] = [
  { id: "default",  label: "Default",  bg: "#212121", accent: "#b8adad", dark: true },
  { id: "classic",  label: "Classic",  bg: "#1d1d1d", accent: "#b5524d", dark: true },
  { id: "midnight", label: "Midnight", bg: "#0f1319", accent: "#5b87b5", dark: true },
  { id: "forest",   label: "Forest",   bg: "#141915", accent: "#5f9573", dark: true },
  { id: "crimson",  label: "Crimson",  bg: "#1a1415", accent: "#b05a5a", dark: true },
  { id: "violet",   label: "Violet",   bg: "#15131a", accent: "#8f78ad", dark: true },
  { id: "slate",    label: "Slate",    bg: "#15191e", accent: "#6f8a9f", dark: true },
];

export const LIGHT_COMBOS: ThemeCombo[] = [
  { id: "default-light", label: "Default", bg: "#f0f0f0", accent: "#2f74ad", dark: false },
  { id: "paper",   label: "Paper",   bg: "#f5f4f2", accent: "#a94442", dark: false },
  { id: "stone",   label: "Stone",   bg: "#efede9", accent: "#3f7a55", dark: false },
  { id: "sky",     label: "Sky",     bg: "#eef2f7", accent: "#386c9c", dark: false },
  { id: "rose",    label: "Rose",    bg: "#f8f0f0", accent: "#a5423d", dark: false },
  { id: "sage",    label: "Sage",    bg: "#eff2ee", accent: "#4a7458", dark: false },
  { id: "sand",    label: "Sand",    bg: "#f7f4ee", accent: "#94702a", dark: false },
];

/** Assombrit une couleur hex de `amount` (0-1). */
export function darkenHex(hex: string, amount = 0.12): string {
  const m = hex.replace("#", "");
  const full = m.length === 3 ? m.split("").map((c) => c + c).join("") : m;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return hex;
  const r = Math.max(0, Math.round(((num >> 16) & 0xff) * (1 - amount)));
  const g = Math.max(0, Math.round(((num >> 8) & 0xff) * (1 - amount)));
  const b = Math.max(0, Math.round((num & 0xff) * (1 - amount)));
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Éclaircit ou assombrit selon la direction donnée. */
export function shiftHex(hex: string, amount: number): string {
  const m = hex.replace("#", "");
  const full = m.length === 3 ? m.split("").map((c) => c + c).join("") : m;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return hex;
  const shift = Math.round(255 * Math.abs(amount));
  const op = amount > 0 ? (v: number) => Math.min(255, v + shift) : (v: number) => Math.max(0, v - shift);
  const r = op((num >> 16) & 0xff);
  const g = op((num >> 8) & 0xff);
  const b = op(num & 0xff);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export function isValidHex(hex: string): boolean {
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex);
}

/** Estime si une couleur hex est claire (luminosité > 0.5). */
export function isLight(hex: string): boolean {
  const m = hex.replace("#", "");
  const full = m.length === 3 ? m.split("").map((c) => c + c).join("") : m;
  const num = parseInt(full, 16);
  const r = (num >> 16) & 0xff;
  const g = (num >> 8) & 0xff;
  const b = num & 0xff;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.55;
}

/**
 * Aligne la barre de titre de la fenêtre sur la couleur de fond du thème.
 * - setTheme : mode clair/sombre natif (boutons et texte lisibles, Windows 10 et 11)
 * - set_titlebar_color : couleur exacte du fond (Windows 11 uniquement)
 * Hors Tauri (tests, navigateur) ou en cas d'échec : silencieux.
 */
async function syncTitleBar(bg: string, light: boolean) {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().setTheme(light ? "light" : "dark");
  } catch { /* non supporté : on garde la barre par défaut */ }
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("set_titlebar_color", { bg, fg: light ? "#1a1a1a" : "#e0e0e0" });
  } catch { /* Windows 10 ou autre OS : ignoré */ }
}

function createTheme() {
  let dark            = $state(true);
  let accent          = $state(DEFAULT_ACCENT_DARK);
  let backgroundColor = $state(DEFAULT_BG_DARK);

  function applyAccent(color: string) {
    document.documentElement.style.setProperty("--color-accent", color);
    document.documentElement.style.setProperty("--color-accent2", darkenHex(color));
    // Texte lisible sur l'accent : sombre si l'accent est clair (ex. gris clair), blanc sinon.
    document.documentElement.style.setProperty("--color-on-accent", isLight(color) ? "#1c1d1f" : "#ffffff");
  }

  function applyBackground(color: string) {
    const light = isLight(color);
    const sign  = light ? -1 : 1; // dark bg → lighten; light bg → darken

    document.documentElement.style.setProperty("--color-surface", color);
    void syncTitleBar(color, light);
    document.documentElement.style.setProperty("--color-panel",   shiftHex(color, sign * 0.03));
    document.documentElement.style.setProperty("--color-panel2",  shiftHex(color, sign * 0.015));
    // Bordures franches en thème clair (cadres nets, comme une app de bureau classique)
    document.documentElement.style.setProperty("--color-border",  shiftHex(color, sign * (light ? 0.13 : 0.08)));
    document.documentElement.style.setProperty("--color-border2", shiftHex(color, sign * (light ? 0.19 : 0.11)));
    // Champs de saisie : blancs en clair, plus sombres que la fenêtre en sombre
    document.documentElement.style.setProperty("--color-field", light ? "#ffffff" : shiftHex(color, -0.05));
    document.documentElement.style.setProperty("--color-muted",   shiftHex(color, sign * 0.14));

    // Text colors
    if (light) {
      document.documentElement.style.setProperty("--color-text",     "#1a1a1a");
      document.documentElement.style.setProperty("--color-subtext",  "#555555");
      document.documentElement.style.setProperty("--color-subtext2", "#666666");
    } else {
      document.documentElement.style.setProperty("--color-text",     "#e0e0e0");
      document.documentElement.style.setProperty("--color-subtext",  "#a0a0a0");
      document.documentElement.style.setProperty("--color-subtext2", "#919191");
    }
  }

  function toggle() {
    dark = !dark;
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.classList.toggle("light", !dark);
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(THEME_STORAGE_KEY, dark ? "dark" : "light");
    }
    // Reset bg & accent to defaults for the new mode
    const defaultBg     = dark ? DEFAULT_BG_DARK     : DEFAULT_BG_LIGHT;
    const defaultAccent = dark ? DEFAULT_ACCENT_DARK  : DEFAULT_ACCENT_LIGHT;
    setBackground(defaultBg);
    setAccent(defaultAccent);
  }

  function setAccent(color: string) {
    if (!isValidHex(color)) return;
    accent = color;
    applyAccent(color);
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(ACCENT_STORAGE_KEY, color);
    }
  }

  function resetAccent() {
    setAccent(dark ? DEFAULT_ACCENT_DARK : DEFAULT_ACCENT_LIGHT);
  }

  function setBackground(color: string) {
    if (!isValidHex(color)) return;
    backgroundColor = color;
    applyBackground(color);
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(BG_STORAGE_KEY, color);
    }
  }

  function resetBackground() {
    setBackground(dark ? DEFAULT_BG_DARK : DEFAULT_BG_LIGHT);
  }

  function applyCombo(combo: ThemeCombo) {
    if (combo.dark !== dark) {
      dark = combo.dark;
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.classList.toggle("light", !dark);
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(THEME_STORAGE_KEY, dark ? "dark" : "light");
      }
    }
    setAccent(combo.accent);
    setBackground(combo.bg);
  }

  function init() {
    const saved = typeof localStorage !== "undefined"
      ? localStorage.getItem(THEME_STORAGE_KEY)
      : null;
    dark = saved !== "light";
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.classList.toggle("light", !dark);

    const savedAccent = typeof localStorage !== "undefined"
      ? localStorage.getItem(ACCENT_STORAGE_KEY)
      : null;
    accent = savedAccent && isValidHex(savedAccent)
      && !LEGACY_DEFAULT_ACCENTS.includes(savedAccent.toLowerCase())
      ? savedAccent
      : (dark ? DEFAULT_ACCENT_DARK : DEFAULT_ACCENT_LIGHT);
    applyAccent(accent);

    const savedBg = typeof localStorage !== "undefined"
      ? localStorage.getItem(BG_STORAGE_KEY)
      : null;
    backgroundColor = savedBg && isValidHex(savedBg)
      && !LEGACY_DEFAULT_BGS.includes(savedBg.toLowerCase())
      ? savedBg
      : (dark ? DEFAULT_BG_DARK : DEFAULT_BG_LIGHT);
    applyBackground(backgroundColor);
  }

  return {
    get dark()            { return dark; },
    get accent()          { return accent; },
    get backgroundColor() { return backgroundColor; },
    defaultAccentDark:  DEFAULT_ACCENT_DARK,
    defaultAccentLight: DEFAULT_ACCENT_LIGHT,
    defaultBgDark:      DEFAULT_BG_DARK,
    defaultBgLight:     DEFAULT_BG_LIGHT,
    toggle,
    setAccent,
    resetAccent,
    setBackground,
    resetBackground,
    applyCombo,
    init,
  };
}

export const theme = createTheme();