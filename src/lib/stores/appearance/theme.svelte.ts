// Svelte 5 runes-based theme store
import { contrastRatio, onAccentFor } from "./colorContrast";

// Thème par défaut : Minimal Neutral (tweakcn) — gris neutres, accent gris clair (action principale, sélection, progression).
const DEFAULT_ACCENT = "#e5e5e5";
const DEFAULT_BG     = "#171717";

// Anciennes valeurs par défaut (violet). Si elles sont encore enregistrées, on
// considère que l'utilisateur n'a rien personnalisé et on applique le nouveau
// thème. Les couleurs choisies volontairement sont conservées.
const LEGACY_DEFAULT_ACCENTS = ["#6fa8f0", "#cccccc", "#7c6af7", "#5b4bd6", "#6b93b8", "#c5c8cd", "#3f6a94", "#3a7cb5", "#b8adad", "#4cc2ff"];
const LEGACY_DEFAULT_BGS     = ["#14151b", "#f4f5f9", "#1c1d1f", "#f3f4f6", "#303030", "#212121", "#1c1f24"];

const ACCENT_STORAGE_KEY = "accentColor";
const MODE_STORAGE_KEY   = "themeMode";
const BG_STORAGE_KEY     = "bgColor";
const THEME_STORAGE_KEY  = "theme";

/**
 * Version claire d'un thème (le thème reste identifié par son couple sombre) : son fond, son accent LISIBLE (texte,
 * focus, traits fins : ≥ 4,5:1) et, s'il diffère, son accent de SURFACE (`fill` : bouton principal, barres, cases
 * cochées, graphiques), la couleur d'origine du thème, que l'assombrissement pour le texte dénaturerait.
 */
export type LightPair = { bg: string; accent: string; fill?: string };

export type ThemeCombo = {
  id:     string;
  label:  string;
  bg:     string;
  accent: string;
  dark:   boolean;
  /** Version claire (thèmes intégrés) ; absente = dérivée automatiquement (`lightPairFor`). */
  light?: LightPair;
};

/** Mode d'affichage : sombre, clair, ou celui de Windows. */
export type ThemeMode = "dark" | "light" | "system";
export const THEME_MODES: readonly { id: ThemeMode; label: string }[] = [
  { id: "dark", label: "Sombre" },
  { id: "light", label: "Clair" },
  { id: "system", label: "Système" },
];
const isThemeMode = (v: unknown): v is ThemeMode => v === "dark" || v === "light" || v === "system";

/**
 * Texte secondaire (indications de raccourci, méta, en-têtes). `#909090` tombait à 4,13:1 sur layer-3 (menus, modales) de
 * l'ancien Default ; `#989898` tombait à 4,45:1 sur le champ de Cute Spring ; `#9b9b9b` passe 4,5:1 sur les 4 couches et le
 * champ des thèmes intégrés (4,62:1 au plus juste), et reste sous `subtext` (#a6a6a6).
 */
export const SUBTEXT2 = "#9b9b9b";

/**
 * Part du texte dans `--color-control-stroke` (mélangé au champ), par mode : doit rester identique aux `color-mix` d'app.css.
 * 3:1 minimum sur le champ et les 4 couches (WCAG 1.4.11), vérifié par colorContrast.test.ts.
 */
export const CONTROL_STROKE_MIX = { dark: 0.4, light: 0.55 } as const;

/**
 * Part du texte dans le liseré des barres d'accent en mode clair (`--sh-fill-edge`, app.css), posé sur l'accent de surface :
 * 3:1 minimum sur les couches claires et la piste, vérifié par colorContrast.test.ts. Aucun liseré en sombre.
 */
export const FILL_EDGE_MIX = 0.5;

/** Textes du mode clair : ≥ 4,5:1 sur les 4 couches claires des thèmes intégrés (voir colorContrast.test.ts). */
export const LIGHT_TEXT = { text: "#1b1b1b", subtext: "#4d4d4d", subtext2: "#5c5c5c" } as const;

/**
 * Couches du mode SOMBRE, dérivées du fond : contenu plus sombre que le cadre (comme l'Explorateur), puis barres,
 * cartes et menus de plus en plus clairs.
 */
export function darkLayers(bg: string): [string, string, string, string] {
  return [shiftHex(bg, -0.025), shiftHex(bg, 0.012), shiftHex(bg, 0.04), shiftHex(bg, 0.067)];
}

/**
 * Couches du mode CLAIR : le contenu est le plus clair (blanc sur Minimal Neutral), barres et cartes un peu plus
 * sombres que le cadre ; les menus et dialogues restent clairs (l'ombre les détache).
 */
export function lightLayers(bg: string): [string, string, string, string] {
  return [shiftHex(bg, 0.02), shiftHex(bg, -0.02), shiftHex(bg, -0.04), shiftHex(bg, 0.03)];
}

/** Fond clair utilisé pour un thème sans version claire (personnalisé, modifié) : gris très clair neutre. */
const DERIVED_LIGHT_BG = "#f6f6f6";

/** Assombrit `accent` jusqu'à 4,5:1 sur toutes les couches claires de `bg` (accent d'un thème personnalisé, de Windows). */
export function readableOnLight(accent: string, bg: string): string {
  const layers = lightLayers(bg);
  let c = accent;
  for (let i = 0; i < 40 && Math.min(...layers.map((l) => contrastRatio(c, l))) < 4.5; i++) c = darkenHex(c, 0.06);
  return c;
}

/**
 * Thèmes intégrés, repris de la communauté tweakcn (fond sombre + couleur principale de chaque thème ; l'app dérive
 * elle-même couches, textes et bordures), choisis pour couvrir des teintes distinctes. Valeurs ajustées pour passer
 * 4,5:1 : l'accent de Vermillion (#d24730 → #e46b55 : 3,4:1 en texte d'accent), de VTRON (#2b65ff → #497aff : 4,2:1) et
 * de Whim (#b300a4 → #cd53c1 : 2,9:1). designbyte et VTRON ont un fond noir pur à l'origine : il passe à un presque-noir
 * (#0a0a0a) pour que la couche contenu (plus sombre que le cadre) reste distincte. Le premier est le thème par défaut.
 */
export const DARK_COMBOS: ThemeCombo[] = [
  { id: "minimal-neutral", label: "Minimal Neutral", bg: "#171717", accent: "#e5e5e5", dark: true, light: { bg: "#ffffff", accent: "#171717" } },
  { id: "portfolio",       label: "Portfolio",       bg: "#141412", accent: "#d4bc8b", dark: true, light: { bg: "#f8f7f2", accent: "#746546", fill: "#c1a875" } },
  { id: "vermillion",      label: "Vermillion",      bg: "#131416", accent: "#e46b55", dark: true, light: { bg: "#f7f8f9", accent: "#b53d29", fill: "#d1462f" } },
  { id: "light-green",     label: "Light Green",     bg: "#020617", accent: "#aff33e", dark: true, light: { bg: "#fbfcf8", accent: "#54741e", fill: "#aff33e" } },
  { id: "designbyte",      label: "designbyte",      bg: "#0a0a0a", accent: "#51f0a8", dark: true, light: { bg: "#fdfdfd", accent: "#287956", fill: "#51f0a8" } },
  { id: "polaris",         label: "Polaris",         bg: "#020608", accent: "#03a2bc", dark: true, light: { bg: "#f5fafb", accent: "#02677f" } },
  { id: "vtron",           label: "VTRON",           bg: "#0a0a0a", accent: "#497aff", dark: true, light: { bg: "#fcfcfc", accent: "#2b61f0", fill: "#2e67ff" } },
  { id: "chalk",           label: "Chalk",           bg: "#141d2b", accent: "#d7dfe5", dark: true, light: { bg: "#f3f7fc", accent: "#101723" } },
  { id: "whim",            label: "Whim",            bg: "#05020a", accent: "#cd53c1", dark: true, light: { bg: "#fdfaff", accent: "#b300a4" } },
  { id: "cute-spring",     label: "Cute Spring",     bg: "#2d1b22", accent: "#ff8da1", dark: true, light: { bg: "#fff9fb", accent: "#89626a", fill: "#ffb7c5" } },
];

/**
 * Version claire du thème identifié par son couple sombre (fond + accent) : celle du thème intégré s'il correspond,
 * sinon un fond clair neutre et l'accent assombri jusqu'à 4,5:1. Versions claires reprises de tweakcn ; accents de
 * Portfolio (#c1a875), Vermillion (#d24730), Light Green (#aff33e), designbyte (#51f0a8), VTRON (#2e67ff) et Cute Spring
 * (#ffb7c5) assombris pour passer 4,5:1 en texte ; en surface ils gardent leur couleur (Vermillion : #d1462f, un rien
 * plus sombre, pour le texte blanc posé dessus à 4,5:1).
 */
export function lightPairFor(bg: string, accent: string): LightPair {
  const b = bg.toLowerCase();
  const a = accent.toLowerCase();
  const builtin = DARK_COMBOS.find((c) => c.bg === b && c.accent === a)?.light;
  return builtin ?? { bg: DERIVED_LIGHT_BG, accent: readableOnLight(accent, DERIVED_LIGHT_BG), fill: accent };
}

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
 * Thèmes intégrés retirés. Audit design D5 : Classic et Crimson passaient mal 4,5:1 en texte d'accent, Violet et Slate
 * étaient trop proches de Default et Midnight. Puis Default, Midnight et Forest, remplacés par les thèmes tweakcn
 * (anciens et nouveaux accents de Midnight / Forest), puis Japan Blues, LastChat et damon, trop proches entre eux. Une
 * préférence (fond + accent) qui correspond exactement à l'un d'eux retombe sur le thème par défaut ; toute autre
 * couleur reste intacte.
 */
const RETIRED_COMBOS: ReadonlyArray<{ bg: string; accent: string }> = [
  { bg: "#20201e", accent: "#b8e6fe" }, // Japan Blues
  { bg: "#0a0a0a", accent: "#5f8c8d" }, // LastChat
  { bg: "#0a0a0d", accent: "#c8d9f3" }, // damon
  { bg: "#1f1f1f", accent: "#a8b4c4" }, // Default
  { bg: "#0f1319", accent: "#668fba" }, // Midnight
  { bg: "#0f1319", accent: "#5b87b5" }, // Midnight (ancien accent)
  { bg: "#141915", accent: "#6a9c7d" }, // Forest
  { bg: "#141915", accent: "#5f9573" }, // Forest (ancien accent)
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
 * Fenêtre sans cadre + Mica (tauri.conf.json, effet « mica » qui suit le thème de la fenêtre) : on pose le thème natif
 * du mode affiché, pour que Mica soit sombre en mode sombre et clair en mode clair, quel que soit le mode de Windows.
 * Hors Tauri (tests, navigateur) ou en cas d'échec : silencieux.
 */
async function syncNativeTheme(light: boolean) {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().setTheme(light ? "light" : "dark");
  } catch { /* non supporté : ignoré */ }
}

function createTheme() {
  // Le thème est identifié par son couple SOMBRE (fond + accent), enregistré tel quel : `dark` reste vrai pour les
  // appelants existants (listes de thèmes, sauvegardes). Le mode clair affiche la version claire de ce thème.
  const dark = true;
  let accent          = $state(DEFAULT_ACCENT);
  let backgroundColor = $state(DEFAULT_BG);
  /** Accent de Windows (option) : prime sur `accent` à l'affichage, sans toucher à l'accent enregistré du thème. */
  let accentOverride = $state<string | null>(null);
  let mode = $state<ThemeMode>("dark");
  /** Windows est-il en mode sombre ? (mode « Système ») */
  let systemDark = $state(true);
  let systemHooked = false;

  const lightActive = () => mode === "light" || (mode === "system" && !systemDark);

  /**
   * `color` : accent lisible (texte, focus, traits) ; `fill` : accent de surface (bouton principal, barres, cases), le
   * même en sombre. Le texte posé sur l'accent (`--color-on-accent`) se lit sur la SURFACE.
   */
  function applyAccentColor(color: string, fill: string = color) {
    const root = document.documentElement.style;
    root.setProperty("--color-accent", color);
    root.setProperty("--color-accent2", darkenHex(color));
    root.setProperty("--color-accent-fill", fill);
    // Texte lisible sur l'accent : le meilleur contraste des deux (sombre ou blanc), pas un seuil de luminosité.
    root.setProperty("--color-on-accent", onAccentFor(fill));
  }

  function applyLayers(surface: string, layers: [string, string, string, string], light: boolean) {
    const root = document.documentElement.style;
    root.setProperty("--color-surface", surface);
    // Quatre couches nommées (audit design D2). `--color-content`, `--color-panel` et `--color-panel2`
    // sont des alias CSS de layer-0 / layer-2 / layer-1 (app.css) : on ne les pose plus ici.
    layers.forEach((c, i) => root.setProperty(`--color-layer-${i}`, c));
    // Pistes et cases vides : au-dessus des couches en sombre, plus sombres qu'elles en clair (voir app.css).
    root.setProperty("--color-track", light ? shiftHex(surface, -0.085) : layers[3]);
    // Bordures et zones neutres : vers le clair en sombre, vers le sombre en clair.
    const d = light ? -1 : 1;
    root.setProperty("--color-border",  shiftHex(surface, d * (light ? 0.12 : 0.08)));
    root.setProperty("--color-border2", shiftHex(surface, d * (light ? 0.18 : 0.11)));
    // Champs : plus clairs que le fond en sombre (Fluent) ; blancs en clair.
    root.setProperty("--color-field",   light ? shiftHex(surface, 0.03) : shiftHex(surface, 0.07));
    root.setProperty("--color-muted",   shiftHex(surface, d * (light ? 0.24 : 0.14)));
    root.setProperty("--color-text",     light ? LIGHT_TEXT.text : "#ebebeb");
    root.setProperty("--color-subtext",  light ? LIGHT_TEXT.subtext : "#a6a6a6");
    root.setProperty("--color-subtext2", light ? LIGHT_TEXT.subtext2 : SUBTEXT2);
  }

  /** Pose toutes les couleurs du mode affiché à partir du thème enregistré (et de l'accent de Windows, s'il prime). */
  function render() {
    if (typeof document === "undefined") return;
    const light = lightActive();
    if (light) {
      const p = lightPairFor(backgroundColor, accent);
      applyLayers(p.bg, lightLayers(p.bg), true);
      if (accentOverride) applyAccentColor(readableOnLight(accentOverride, p.bg), accentOverride);
      else applyAccentColor(p.accent, p.fill ?? p.accent);
    } else {
      applyLayers(backgroundColor, darkLayers(backgroundColor), false);
      applyAccentColor(accentOverride ?? accent);
    }
    const html = document.documentElement;
    html.classList.toggle("dark", !light);
    html.classList.toggle("light", light);
    html.setAttribute("data-mode", light ? "light" : "dark");
    void syncNativeTheme(light);
  }

  function setAccent(color: string) {
    if (!isValidHex(color)) return;
    accent = color;
    render();
    if (typeof localStorage !== "undefined") localStorage.setItem(ACCENT_STORAGE_KEY, color);
  }

  function resetAccent() { setAccent(DEFAULT_ACCENT); }

  /** Pose (ou retire, avec `null`) l'accent système. Non persisté : l'option et la lecture vivent dans `appearance`. */
  function setAccentOverride(color: string | null) {
    accentOverride = color && isValidHex(color) ? color : null;
    render();
  }

  function setBackground(color: string) {
    // Le fond enregistré est celui du mode sombre (identité du thème) : un fond clair est refusé ici.
    if (!isValidHex(color) || isLight(color)) return;
    backgroundColor = color;
    render();
    if (typeof localStorage !== "undefined") localStorage.setItem(BG_STORAGE_KEY, color);
  }

  function resetBackground() { setBackground(DEFAULT_BG); }

  function applyCombo(combo: ThemeCombo) {
    if (!combo.dark || isLight(combo.bg)) return; // thèmes clairs importés / anciens : ignorés
    setAccent(combo.accent);
    setBackground(combo.bg);
  }

  /** Choisit le mode d'affichage (Sombre / Clair / Système) ; mémorisé. */
  function setMode(m: ThemeMode) {
    if (!isThemeMode(m)) return;
    mode = m;
    try { localStorage.setItem(MODE_STORAGE_KEY, m); } catch { /* ignoré */ }
    render();
  }

  /** Suit le mode de Windows (mode « Système ») : lecture initiale puis changements en direct. */
  function hookSystemMode() {
    if (systemHooked || typeof window === "undefined" || !window.matchMedia) return;
    systemHooked = true;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    systemDark = mq.matches;
    mq.addEventListener?.("change", (e) => {
      systemDark = e.matches;
      if (mode === "system") render();
    });
  }

  function init() {
    try { localStorage.removeItem(THEME_STORAGE_KEY); } catch { /* ignoré */ }

    let savedAccent = typeof localStorage !== "undefined" ? localStorage.getItem(ACCENT_STORAGE_KEY) : null;
    let savedBg = typeof localStorage !== "undefined" ? localStorage.getItem(BG_STORAGE_KEY) : null;
    // Thème intégré retiré : retour au thème par défaut (les couleurs choisies à la main ne sont pas touchées).
    if (isRetiredCombo(savedBg, savedAccent)) {
      savedAccent = null;
      savedBg = null;
      try { localStorage.removeItem(ACCENT_STORAGE_KEY); localStorage.removeItem(BG_STORAGE_KEY); } catch { /* ignoré */ }
    }

    savedAccent = migrateBuiltinAccent(savedBg, savedAccent);
    accent = savedAccent && isValidHex(savedAccent) && !LEGACY_DEFAULT_ACCENTS.includes(savedAccent.toLowerCase())
      ? savedAccent : DEFAULT_ACCENT;
    backgroundColor = savedBg && isValidHex(savedBg) && !isLight(savedBg) && !LEGACY_DEFAULT_BGS.includes(savedBg.toLowerCase())
      ? savedBg : DEFAULT_BG;

    let savedMode: string | null = null;
    try { savedMode = typeof localStorage !== "undefined" ? localStorage.getItem(MODE_STORAGE_KEY) : null; } catch { /* ignoré */ }
    mode = isThemeMode(savedMode) ? savedMode : "dark";
    hookSystemMode();
    render();
  }

  return {
    get dark()            { return dark; },
    /** Mode choisi (Sombre / Clair / Système). */
    get mode()            { return mode; },
    /** Mode réellement affiché : vrai en clair (choisi, ou Windows en clair avec « Système »). */
    get lightActive()     { return lightActive(); },
    /** Accent enregistré du thème (sert à reconnaître le thème actif). */
    get accent()          { return accent; },
    /**
     * Accent du thème tel qu'on le règle : celui de Windows s'il prime, sinon celui du thème (couple sombre, celui
     * qu'on enregistre ; la version claire en est dérivée à l'affichage).
     */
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
    setMode,
    init,
  };
}

export const theme = createTheme();
