// Svelte 5 runes-based theme store

// Palette « Explorateur Windows 11 » : gris neutres + UN accent gris-bleu discret (action principale, sélection, progression).
const DEFAULT_ACCENT = "#a8b4c4";
const DEFAULT_BG     = "#1f1f1f";

// Anciennes valeurs par défaut (violet). Si elles sont encore enregistrées, on
// considère que l'utilisateur n'a rien personnalisé et on applique le nouveau
// thème. Les couleurs choisies volontairement sont conservées.
const LEGACY_DEFAULT_ACCENTS = ["#6fa8f0", "#cccccc", "#7c6af7", "#5b4bd6", "#6b93b8", "#c5c8cd", "#3f6a94", "#3a7cb5", "#b8adad", "#4cc2ff"];
const LEGACY_DEFAULT_BGS     = ["#14151b", "#f4f5f9", "#1c1d1f", "#f3f4f6", "#303030", "#212121", "#1c1f24"];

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
  { id: "default",  label: "Default",  bg: "#1f1f1f", accent: "#a8b4c4", dark: true },
  { id: "classic",  label: "Classic",  bg: "#1d1d1d", accent: "#b5524d", dark: true },
  { id: "midnight", label: "Midnight", bg: "#0f1319", accent: "#5b87b5", dark: true },
  { id: "forest",   label: "Forest",   bg: "#141915", accent: "#5f9573", dark: true },
  { id: "crimson",  label: "Crimson",  bg: "#1a1415", accent: "#b05a5a", dark: true },
  { id: "violet",   label: "Violet",   bg: "#15131a", accent: "#8f78ad", dark: true },
  { id: "slate",    label: "Slate",    bg: "#15191e", accent: "#6f8a9f", dark: true },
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
 * Fenêtre sans cadre + Mica (tauri.conf.json) : il ne reste qu'à forcer le thème natif
 * sombre, pour que Mica reste sombre même si Windows est en mode clair.
 * Hors Tauri (tests, navigateur) ou en cas d'échec : silencieux.
 */
async function syncNativeTheme() {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().setTheme("dark");
  } catch { /* non supporté : ignoré */ }
}

function createTheme() {
  // Application sombre uniquement : `dark` reste exposé (toujours vrai) pour les appelants existants.
  const dark = true;
  let accent          = $state(DEFAULT_ACCENT);
  let backgroundColor = $state(DEFAULT_BG);
  /** Accent de Windows (option) : prime sur `accent` à l'affichage, sans toucher à l'accent enregistré du thème. */
  let accentOverride = $state<string | null>(null);

  function applyAccent(color: string) {
    const root = document.documentElement.style;
    root.setProperty("--color-accent", color);
    root.setProperty("--color-accent2", darkenHex(color));
    // Texte lisible sur l'accent : sombre si l'accent est clair, blanc sinon.
    root.setProperty("--color-on-accent", isLight(color) ? "#1a1a1a" : "#ffffff");
  }

  function applyBackground(color: string) {
    const root = document.documentElement.style;
    root.setProperty("--color-surface", color);
    root.setProperty("--color-panel",   shiftHex(color, 0.03));
    root.setProperty("--color-panel2",  shiftHex(color, 0.015));
    root.setProperty("--color-border",  shiftHex(color, 0.08));
    root.setProperty("--color-border2", shiftHex(color, 0.11));
    root.setProperty("--color-content", shiftHex(color, -0.025)); // zone de contenu, plus sombre que le cadre (comme l'Explorateur)
    root.setProperty("--color-field",   shiftHex(color, 0.07));    // champs plus clairs que le fond (Fluent)
    root.setProperty("--color-muted",   shiftHex(color, 0.14));
    root.setProperty("--color-text",     "#ebebeb");
    root.setProperty("--color-subtext",  "#a6a6a6");
    root.setProperty("--color-subtext2", "#8c8c8c");
  }

  function setAccent(color: string) {
    if (!isValidHex(color)) return;
    accent = color;
    applyAccent(accentOverride ?? color);
    if (typeof localStorage !== "undefined") localStorage.setItem(ACCENT_STORAGE_KEY, color);
  }

  function resetAccent() { setAccent(DEFAULT_ACCENT); }

  /** Pose (ou retire, avec `null`) l'accent système. Non persisté : l'option et la lecture vivent dans `appearance`. */
  function setAccentOverride(color: string | null) {
    accentOverride = color && isValidHex(color) ? color : null;
    applyAccent(accentOverride ?? accent);
  }

  function setBackground(color: string) {
    // Fond clair refusé : l'interface (textes clairs) n'a plus de thème clair.
    if (!isValidHex(color) || isLight(color)) return;
    backgroundColor = color;
    applyBackground(color);
    if (typeof localStorage !== "undefined") localStorage.setItem(BG_STORAGE_KEY, color);
  }

  function resetBackground() { setBackground(DEFAULT_BG); }

  function applyCombo(combo: ThemeCombo) {
    if (!combo.dark || isLight(combo.bg)) return; // thèmes clairs importés / anciens : ignorés
    setAccent(combo.accent);
    setBackground(combo.bg);
  }

  function init() {
    document.documentElement.classList.add("dark");
    document.documentElement.classList.remove("light");
    try { localStorage.removeItem(THEME_STORAGE_KEY); } catch { /* ignoré */ }

    const savedAccent = typeof localStorage !== "undefined" ? localStorage.getItem(ACCENT_STORAGE_KEY) : null;
    accent = savedAccent && isValidHex(savedAccent) && !LEGACY_DEFAULT_ACCENTS.includes(savedAccent.toLowerCase())
      ? savedAccent : DEFAULT_ACCENT;
    applyAccent(accent);

    const savedBg = typeof localStorage !== "undefined" ? localStorage.getItem(BG_STORAGE_KEY) : null;
    backgroundColor = savedBg && isValidHex(savedBg) && !isLight(savedBg) && !LEGACY_DEFAULT_BGS.includes(savedBg.toLowerCase())
      ? savedBg : DEFAULT_BG;
    applyBackground(backgroundColor);
    void syncNativeTheme();
  }

  return {
    get dark()            { return dark; },
    /** Accent enregistré du thème (sert à reconnaître le thème actif). */
    get accent()          { return accent; },
    /** Accent réellement affiché : celui de Windows si l'option est active et lisible, sinon `accent`. */
    get effectiveAccent() { return accentOverride ?? accent; },
    get backgroundColor() { return backgroundColor; },
    defaultAccent: DEFAULT_ACCENT,
    defaultBg:     DEFAULT_BG,
    setAccent,
    resetAccent,
    setAccentOverride,
    setBackground,
    resetBackground,
    applyCombo,
    init,
  };
}

export const theme = createTheme();
