// appearance.svelte.ts — réglages d'apparence (zoom, densité, arrondi, barre
// latérale, polices, couleurs d'état, thèmes personnalisés).
// Persistés en localStorage (comme le thème) et appliqués au DOM via des
// variables CSS posées sur <html>. Logique pure : appearanceModel.ts.

import { theme, isValidHex, type ThemeCombo } from "./theme.svelte";
import { DEFAULT_CODEC_ALERT_PREFS, sanitizeCodecAlertPrefs, type CodecAlertPrefs } from "./codecAlertPrefsModel";
import { DEFAULT_NOTICE_PREFS, sanitizeNoticePrefs, type NoticePrefs } from "./noticePrefsModel";
import { DEFAULT_MOTION, motionAttrs, motionCssVars, resolveMotion, sanitizeMotion, type MotionPrefs, type ResolvedMotion } from "./motionModel";
import {
  DEFAULT_APPEARANCE, DEFAULT_STATUS, cssVars, exportThemes, listThemes, parseThemesFile,
  sanitizeAppearance, sanitizeFontName, uniqueLabel,
  type AppearanceSettings, type CustomTheme, type Density, type FontScale, type ListLines, type ListedTheme, type StatusColors,
} from "./appearanceModel";

export const APPEARANCE_STORAGE_KEY = "rencodex.appearance";

const newId = () => `ct-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/** Zoom : webview natif sous Tauri (rendu net, tailles de fenêtre correctes), `zoom` CSS sinon. */
async function applyZoom(percent: number) {
  const factor = percent / 100;
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    try {
      const { getCurrentWebview } = await import("@tauri-apps/api/webview");
      await getCurrentWebview().setZoom(factor);
      document.documentElement.style.removeProperty("zoom");
      return;
    } catch { /* permission absente : repli CSS */ }
  }
  if (typeof document !== "undefined") {
    if (percent === 100) document.documentElement.style.removeProperty("zoom");
    else document.documentElement.style.setProperty("zoom", String(factor));
  }
}

/** Accent de Windows (`#rrggbb`), ou `null` : hors Tauri / hors Windows / lecture impossible. */
async function readSystemAccent(): Promise<string | null> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const hex = await invoke<string | null>("get_system_accent");
    return hex && isValidHex(hex) ? hex : null;
  } catch {
    return null;
  }
}

/** Mica effectif ? `false` = barre de titre à rendre opaque (Windows < 22H2, économiseur de batterie, transparence coupée). Hors Tauri : `false`. */
async function readChromeOpaque(): Promise<boolean> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return false;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return (await invoke<boolean>("get_chrome_opaque")) === true;
  } catch {
    return false; // doute : on garde le rendu Mica
  }
}

/** Pose / retire `data-chrome="opaque"` sur <html> (règle CSS : `html[data-chrome="opaque"]` dans app.css). */
async function syncChrome() {
  const opaque = await readChromeOpaque();
  if (typeof document === "undefined") return;
  if (opaque) document.documentElement.setAttribute("data-chrome", "opaque");
  else document.documentElement.removeAttribute("data-chrome");
}

function createAppearance() {
  let s = $state<AppearanceSettings>(sanitizeAppearance(null));

  function apply() {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    for (const [k, v] of Object.entries(cssVars(s))) {
      if (v === null) root.style.removeProperty(k);
      else root.style.setProperty(k, v);
    }
    root.classList.toggle("hide-nav-desc", !s.showNavDesc);
    root.classList.toggle("list-one-line", s.listLines === "one");
    // Animations : `--motion-scale` (durées) + attributs data-* lus par app.css.
    const m = resolveMotion(s.motion);
    for (const [k, v] of Object.entries(motionCssVars(m))) root.style.setProperty(k, v);
    for (const [k, v] of Object.entries(motionAttrs(m))) root.setAttribute(k, v);
    root.setAttribute("data-motion-os", s.motion.os);
  }

  /** « off » : option coupée · « ok » : accent de Windows appliqué · « unavailable » : option cochée mais accent illisible (accent du thème gardé). */
  let systemAccentState = $state<"off" | "ok" | "unavailable">("off");

  /** Aligne l'accent affiché sur l'option : lit l'accent de Windows si elle est cochée, retire la surcharge sinon. */
  async function syncSystemAccent() {
    if (!s.systemAccent) {
      systemAccentState = "off";
      theme.setAccentOverride(null);
      return;
    }
    const hex = await readSystemAccent();
    if (!s.systemAccent) return; // décochée pendant la lecture
    theme.setAccentOverride(hex);
    systemAccentState = hex ? "ok" : "unavailable";
  }

  let focusHooked = false;

  function persist() {
    try { localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify($state.snapshot(s))); }
    catch { /* stockage indisponible : réglage conservé en mémoire */ }
  }

  function update(patch: Partial<AppearanceSettings>) {
    s = sanitizeAppearance({ ...$state.snapshot(s), ...patch });
    apply();
    persist();
  }

  function init() {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem(APPEARANCE_STORAGE_KEY) : null;
      s = sanitizeAppearance(raw ? JSON.parse(raw) : null);
    } catch {
      s = sanitizeAppearance(null);
    }
    apply();
    void applyZoom(s.uiScale);
    void syncSystemAccent();
    void syncChrome();
    // L'accent de Windows et l'économiseur de batterie / les effets de transparence se changent hors de l'application :
    // on les relit au retour sur la fenêtre.
    if (!focusHooked && typeof window !== "undefined") {
      focusHooked = true;
      window.addEventListener("focus", () => {
        if (s.systemAccent) void syncSystemAccent();
        void syncChrome();
      });
    }
  }

  // ── Thèmes personnalisés ─────────────────────────────────────────────────
  function currentStatusOrNull(): StatusColors | undefined {
    return Object.keys(s.status).length ? { ...s.status } : undefined;
  }

  function saveCurrentTheme(label: string): CustomTheme {
    const t: CustomTheme = {
      id: newId(),
      label: uniqueLabel(label, s.customThemes.map((x) => x.label)),
      dark: theme.dark,
      bg: theme.backgroundColor.toLowerCase(),
      accent: theme.accent.toLowerCase(),
      status: currentStatusOrNull(),
    };
    update({ customThemes: [...s.customThemes, t] });
    return t;
  }

  function applyCustomTheme(t: CustomTheme) {
    const combo: ThemeCombo = { id: t.id, label: t.label, dark: t.dark, bg: t.bg, accent: t.accent };
    theme.applyCombo(combo);
    update({ status: t.status ?? {} });
  }

  function renameCustomTheme(id: string, label: string) {
    const others = s.customThemes.filter((t) => t.id !== id).map((t) => t.label);
    update({ customThemes: s.customThemes.map((t) => (t.id === id ? { ...t, label: uniqueLabel(label, others) } : t)) });
  }

  function duplicateCustomTheme(id: string) {
    const src = s.customThemes.find((t) => t.id === id);
    if (!src) return;
    update({ customThemes: [...s.customThemes, { ...src, id: newId(), label: uniqueLabel(src.label, s.customThemes.map((t) => t.label)) }] });
  }

  function deleteCustomTheme(id: string) {
    update({ customThemes: s.customThemes.filter((t) => t.id !== id) });
  }

  // ── Liste unifiée (thèmes par défaut + perso) : modifier / supprimer tout ──
  function applyTheme(t: ListedTheme) {
    const combo: ThemeCombo = { id: t.id, label: t.label, dark: t.dark, bg: t.bg, accent: t.accent };
    theme.applyCombo(combo);
    update({ status: t.status ?? {} });
  }

  /** Modifie un thème (par défaut ou perso). L'original d'un thème par défaut est conservé et peut être restauré. */
  function updateTheme(id: string, patch: { label?: string; dark?: boolean; bg?: string; accent?: string }) {
    const clean: { label?: string; dark?: boolean; bg?: string; accent?: string } = {};
    if (typeof patch.label === "string" && patch.label.trim()) clean.label = patch.label.trim().slice(0, 40);
    if (typeof patch.dark === "boolean") clean.dark = patch.dark;
    if (patch.bg && isValidHex(patch.bg)) clean.bg = patch.bg.toLowerCase();
    if (patch.accent && isValidHex(patch.accent)) clean.accent = patch.accent.toLowerCase();

    if (s.customThemes.some((t) => t.id === id)) {
      const others = s.customThemes.filter((t) => t.id !== id).map((t) => t.label);
      update({
        customThemes: s.customThemes.map((t) =>
          t.id === id ? { ...t, ...clean, ...(clean.label ? { label: uniqueLabel(clean.label, others) } : {}) } : t),
      });
    } else {
      update({ themeOverrides: { ...s.themeOverrides, [id]: { ...s.themeOverrides[id], ...clean } } });
    }
  }

  /** Supprime un thème : retiré pour un thème perso, masqué pour un thème par défaut (restaurable). */
  function deleteTheme(id: string) {
    if (s.customThemes.some((t) => t.id === id)) { deleteCustomTheme(id); return; }
    if (s.hiddenThemes.includes(id)) return;
    update({ hiddenThemes: [...s.hiddenThemes, id] });
  }

  /** Remet un thème par défaut à son état d'origine (visible, non modifié). */
  function restoreTheme(id: string) {
    const { [id]: _removed, ...rest } = s.themeOverrides;
    update({ themeOverrides: rest, hiddenThemes: s.hiddenThemes.filter((h) => h !== id) });
  }

  /** Restaure tous les thèmes par défaut (les thèmes perso ne sont pas touchés). */
  function restoreBuiltinThemes() {
    update({ themeOverrides: {}, hiddenThemes: [] });
  }

  function duplicateTheme(id: string) {
    const src = listThemes(s).find((t) => t.id === id);
    if (!src) return;
    const t: CustomTheme = {
      id: newId(),
      label: uniqueLabel(src.label, listThemes(s).map((x) => x.label)),
      dark: src.dark, bg: src.bg, accent: src.accent,
      ...(src.status ? { status: src.status } : {}),
    };
    update({ customThemes: [...s.customThemes, t] });
  }

  function exportCustomThemes(): string {
    return exportThemes(s.customThemes);
  }

  /** Ajoute les thèmes d'un fichier ; renvoie { added, skipped }. Lève une Error si le fichier est inutilisable. */
  function importCustomThemes(text: string): { added: number; skipped: number } {
    const { themes, skipped } = parseThemesFile(text);
    const labels = s.customThemes.map((t) => t.label);
    const added: CustomTheme[] = [];
    for (const t of themes) {
      const label = uniqueLabel(t.label, labels);
      labels.push(label);
      added.push({ ...t, label, id: newId() });
    }
    update({ customThemes: [...s.customThemes, ...added] });
    return { added: added.length, skipped };
  }

  /** Réglages d'apparence complets (thèmes perso inclus) — pour l'export de config. */
  function exportSettings(): AppearanceSettings {
    return JSON.parse(JSON.stringify($state.snapshot(s)));
  }

  /** Remplace les réglages d'apparence (import de config) : assainis, appliqués et persistés. */
  function importSettings(raw: unknown) {
    s = sanitizeAppearance(raw);
    apply();
    persist();
    void applyZoom(s.uiScale);
    void syncSystemAccent();
  }

  return {
    exportSettings, importSettings,
    get settings() { return s; },
    get uiScale() { return s.uiScale; },
    get density() { return s.density; },
    get listLines() { return s.listLines; },
    get fontScale() { return s.fontScale; },
    get radius() { return s.radius; },
    /** Alertes « source déjà en HEVC / AV1 ». */
    get codecAlert(): CodecAlertPrefs { return s.codecAlert; },
    /** Messages flottants de l'app (NoticeBar). */
    get notice(): NoticePrefs { return s.notice; },
    /** Réglages d'animation tels que saisis (avant plafond du niveau). */
    get motion(): MotionPrefs { return s.motion; },
    /** Réglages d'animation réellement appliqués (niveau Réduit / Aucun pris en compte). */
    get resolvedMotion(): ResolvedMotion { return resolveMotion(s.motion); },
    get sidebarWidth() { return s.sidebarWidth; },
    get showNavDesc() { return s.showNavDesc; },
    /** Option « Utiliser la couleur d'accent de Windows ». */
    get systemAccent() { return s.systemAccent; },
    get systemAccentState() { return systemAccentState; },
    get fontUi() { return s.fontUi; },
    get fontMono() { return s.fontMono; },
    get status() { return s.status; },
    get customThemes() { return s.customThemes; },
    /** Tous les thèmes affichables : par défaut (non supprimés, modifications appliquées) + personnalisés. */
    get allThemes(): ListedTheme[] { return listThemes(s); },
    /** Nombre de thèmes par défaut modifiés ou supprimés. */
    get builtinChanges(): number { return Object.keys(s.themeOverrides).length + s.hiddenThemes.length; },
    get hiddenThemes() { return s.hiddenThemes; },
    /** Couleur d'état effective (personnalisée ou défaut du mode courant). */
    statusColor(k: keyof StatusColors): string {
      return s.status[k] ?? DEFAULT_STATUS[theme.lightActive ? "light" : "dark"][k];
    },
    setUiScale(v: number)   { update({ uiScale: v }); void applyZoom(s.uiScale); },
    setDensity(v: Density)  { update({ density: v }); },
    setListLines(v: ListLines) { update({ listLines: v }); },
    setFontScale(v: FontScale) { update({ fontScale: v }); },
    setRadius(v: number)    { update({ radius: v }); },
    setCodecAlert(patch: Partial<CodecAlertPrefs>) { update({ codecAlert: sanitizeCodecAlertPrefs({ ...s.codecAlert, ...patch }) }); },
    resetCodecAlert()       { update({ codecAlert: { ...DEFAULT_CODEC_ALERT_PREFS } }); },
    setNotice(patch: Partial<NoticePrefs>) { update({ notice: sanitizeNoticePrefs({ ...s.notice, ...patch }) }); },
    resetNotice()           { update({ notice: { ...DEFAULT_NOTICE_PREFS } }); },
    setMotion(patch: Partial<MotionPrefs>) { update({ motion: sanitizeMotion({ ...s.motion, ...patch }) }); },
    resetMotion()           { update({ motion: { ...DEFAULT_MOTION } }); },
    setSidebarWidth(v: number) { update({ sidebarWidth: v }); },
    setShowNavDesc(v: boolean) { update({ showNavDesc: v }); },
    setSystemAccent(v: boolean) { update({ systemAccent: v }); void syncSystemAccent(); },
    setFontUi(v: string)    { update({ fontUi: sanitizeFontName(v) }); },
    setFontMono(v: string)  { update({ fontMono: sanitizeFontName(v) }); },
    setStatus(k: keyof StatusColors, v: string) { update({ status: { ...s.status, [k]: v } }); },
    clearStatus()           { if (Object.keys(s.status).length) update({ status: {} }); },
    /** Remet tous les réglages d'apparence (hors thèmes enregistrés) aux valeurs par défaut. */
    reset() {
      update({ ...DEFAULT_APPEARANCE, status: {}, customThemes: s.customThemes, themeOverrides: s.themeOverrides, hiddenThemes: s.hiddenThemes });
      void applyZoom(DEFAULT_APPEARANCE.uiScale);
      void syncSystemAccent();
    },
    /** Remise à zéro complète : réglages, couleurs d'état, thèmes créés/modifiés/masqués, alertes codec, animations. */
    resetAll() {
      update({ ...DEFAULT_APPEARANCE, status: {}, customThemes: [], themeOverrides: {}, hiddenThemes: [], codecAlert: { ...DEFAULT_APPEARANCE.codecAlert }, notice: { ...DEFAULT_APPEARANCE.notice }, motion: { ...DEFAULT_APPEARANCE.motion } });
      void applyZoom(DEFAULT_APPEARANCE.uiScale);
      void syncSystemAccent();
    },
    applyTheme, updateTheme, deleteTheme, restoreTheme, restoreBuiltinThemes, duplicateTheme,
    saveCurrentTheme, applyCustomTheme, renameCustomTheme, duplicateCustomTheme, deleteCustomTheme,
    exportCustomThemes, importCustomThemes,
    init,
  };
}

export const appearance = createAppearance();