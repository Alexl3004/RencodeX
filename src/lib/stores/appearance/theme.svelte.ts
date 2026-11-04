// Svelte 5 runes-based theme store
import { onAccentFor } from "./colorContrast";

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

/**
 * Texte secondaire (indications de raccourci, méta, en-têtes). `#909090` tombait à 4,13:1 sur layer-3 (menus, modales) de
 * Default ; `#989898` passe 4,5:1 sur les 4 couches des 3 thèmes (4,58:1 au plus juste), et reste sous `subtext` (#a6a6a6).
 */
export const SUBTEXT2 = "#989898";

export const DARK_COMBOS: ThemeCombo[] = [
  { id: "default",  label: "Default",  bg: "#1f1f1f", accent: "#a8b4c4", dark: true },
  { id: "midnight", label: "Midnight", bg: "#0f1319", accent: "#668fba", dark: true },
  { id: "forest",   label: "Forest",   bg: "#141915", accent: "#6a9c7d", dark: true },
];

/**
 * Accents éclaircis (audit design §3.7) : sur les menus et modales (layer-3), `#5b87b5` donnait 4,14:1 et `#5f9573` 4,20:1
 * en texte. Les nouvelles valeurs passent 4,5:1 sur toutes les couches. Un fond + accent enregistrés avec l'ancien
 * accent d'un thème intégré prennent le nouveau ; toute autre couleur reste intacte.
 */
const RENAMED_ACCENTS: ReadonlyArray<{ bg: string; from: string; to: string }> = [
  { bg: "#0f1319", from: "#5b87b5", to: "#668fba" }, // Midnight
  { bg: "#141915", from: "#5f9573", to: "#6a9c7d" }, // Forest
];

/** Accent à utiliser pour un couple (fond, accent) enregistré : le nouvel accent si c'est un ancien thème intégré. */
export function migrateBuiltinAccent(bg: string | null | undefined, accent: string | null | undefined): string | null {
  if (!bg || !accent) return accent ?? null;
  const b = bg.toLowerCase();
  const a = accent.toLowerCase();
  return RENAMED_ACCENTS.find((r) => r.bg === b && r.from === a)?.to ?? accent;
}

/**
 * Thèmes intégrés retirés (audit design D5) : Classic et Crimson passaient mal 4,5:1 en texte d'accent,
 * Violet et Slate étaient trop proches de Default et Midnight. Une préférence (fond + accent) qui
 * correspond exactement à l'un d'eux retombe sur Default ; toute autre couleur reste intacte.
 */
const RETIRED_COMBOS: ReadonlyArray<{ bg: string; accent: string }> = [
  { bg: "#1d1d1d", accent: "#b5524d" }, // Classic
  { bg: "#1a1415", accent: "#b05a5a" }, // Crimson
  { bg: "#15131a", accent: "#8f78ad" }, // Violet
  { bg: "#15191e", accent: "#6f8a9f" }, // Slate
];

/** Vrai si le couple (fond, accent) est celui d'un thème intégré retiré. */
export function isRetiredCombo(bg: string | null | undefined, accent: string | null | undefined): boolean {
  if (!bg || !accent) return false;
  const b = bg.toLowerCase();
  const a = accent.toLowerCase();
  return RETIRED_COMBOS.some((c) => c.bg === b && c.accent === a);
}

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
    // Texte lisible sur l'accent : le meilleur contraste des deux (sombre ou blanc), pas un seuil de luminosité.
    root.setProperty("--color-on-accent", onAccentFor(color));
  }

  function applyBackground(color: string) {
    const root = document.documentElement.style;
    root.setProperty("--color-surface", color);
    // Quatre couches nommées (audit design D2). `--color-content`, `--color-panel` et `--color-panel2`
    // sont des alias CSS de layer-0 / layer-2 / layer-1 (app.css) : on ne les pose plus ici.
    root.setProperty("--color-layer-0", shiftHex(color, -0.025)); // contenu, plus sombre que le cadre (comme l'Explorateur)
    root.setProperty("--color-layer-1", shiftHex(color, 0.012));  // barres, en-têtes
    root.setProperty("--color-layer-2", shiftHex(color, 0.04));   // cartes, groupes de réglages
    root.setProperty("--color-layer-3", shiftHex(color, 0.067));  // menus, popovers, modales
    root.setProperty("--color-border",  shiftHex(color, 0.08));
    root.setProperty("--color-border2", shiftHex(color, 0.11));
    root.setProperty("--color-field",   shiftHex(color, 0.07));    // champs plus clairs que le fond (Fluent)
    root.setProperty("--color-muted",   shiftHex(color, 0.14));
    root.setProperty("--color-text",     "#ebebeb");
    root.setProperty("--color-subtext",  "#a6a6a6");
    root.setProperty("--color-subtext2", SUBTEXT2);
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

    let savedAccent = typeof localStorage !== "undefined" ? localStorage.getItem(ACCENT_STORAGE_KEY) : null;
    let savedBg = typeof localStorage !== "undefined" ? localStorage.getItem(BG_STORAGE_KEY) : null;
    // Thème intégré retiré : retour à Default (les couleurs choisies à la main ne sont pas touchées).
    if (isRetiredCombo(savedBg, savedAccent)) {
      savedAccent = null;
      savedBg = null;
      try { localStorage.removeItem(ACCENT_STORAGE_KEY); localStorage.removeItem(BG_STORAGE_KEY); } catch { /* ignoré */ }
    }

    savedAccent = migrateBuiltinAccent(savedBg, savedAccent);
    accent = savedAccent && isValidHex(savedAccent) && !LEGACY_DEFAULT_ACCENTS.includes(savedAccent.toLowerCase())
      ? savedAccent : DEFAULT_ACCENT;
    applyAccent(accent);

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
