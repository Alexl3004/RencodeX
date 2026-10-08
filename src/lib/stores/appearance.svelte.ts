// appearance.svelte.ts — réglages d'apparence (zoom, densité, arrondi, barre
// latérale, polices, couleurs d'état, thèmes personnalisés).
// Persistés en localStorage (comme le thème) et appliqués au DOM via des
// variables CSS posées sur <html>. Logique pure : appearanceModel.ts.

import { theme, type ThemeCombo } from "./theme.svelte";
import {
  DEFAULT_APPEARANCE, DEFAULT_STATUS, cssVars, exportThemes, parseThemesFile,
  sanitizeAppearance, sanitizeFontName, uniqueLabel,
  type AppearanceSettings, type CustomTheme, type Density, type StatusColors,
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
  }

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

  return {
    get settings() { return s; },
    get uiScale() { return s.uiScale; },
    get density() { return s.density; },
    get radius() { return s.radius; },
    get sidebarWidth() { return s.sidebarWidth; },
    get showNavDesc() { return s.showNavDesc; },
    get fontUi() { return s.fontUi; },
    get fontMono() { return s.fontMono; },
    get status() { return s.status; },
    get customThemes() { return s.customThemes; },
    /** Couleur d'état effective (personnalisée ou défaut du mode courant). */
    statusColor(k: keyof StatusColors): string {
      return s.status[k] ?? DEFAULT_STATUS[theme.dark ? "dark" : "light"][k];
    },
    setUiScale(v: number)   { update({ uiScale: v }); void applyZoom(s.uiScale); },
    setDensity(v: Density)  { update({ density: v }); },
    setRadius(v: number)    { update({ radius: v }); },
    setSidebarWidth(v: number) { update({ sidebarWidth: v }); },
    setShowNavDesc(v: boolean) { update({ showNavDesc: v }); },
    setFontUi(v: string)    { update({ fontUi: sanitizeFontName(v) }); },
    setFontMono(v: string)  { update({ fontMono: sanitizeFontName(v) }); },
    setStatus(k: keyof StatusColors, v: string) { update({ status: { ...s.status, [k]: v } }); },
    clearStatus()           { if (Object.keys(s.status).length) update({ status: {} }); },
    /** Remet tous les réglages d'apparence (hors thèmes enregistrés) aux valeurs par défaut. */
    reset() {
      update({ ...DEFAULT_APPEARANCE, status: {}, customThemes: s.customThemes });
      void applyZoom(DEFAULT_APPEARANCE.uiScale);
    },
    saveCurrentTheme, applyCustomTheme, renameCustomTheme, duplicateCustomTheme, deleteCustomTheme,
    exportCustomThemes, importCustomThemes,
    init,
  };
}

export const appearance = createAppearance();