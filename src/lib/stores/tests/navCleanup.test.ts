// Lot 7 — nettoyage de la navigation héritée et alignement des menus sur la cible (récap §2).
import { describe, expect, it } from "vitest";
import { NAV_ALLOWED, NAV_LEGACY, SECTION_TAB, type NavState } from "../app/navModel";
import { MENUS, WINDOW_IDS } from "../app/windowsModel";
import { DEFAULTS } from "../prefs/shortcuts.store.svelte";
import { WINDOW_SHORTCUT_TARGETS } from "../prefs/shortcutsModel";
import { buildNavEntries } from "../app/paletteModel";

// Sources de l'app (hors tests) lues en texte brut : garde-fou « plus aucune référence héritée ».
const sources = import.meta.glob<string>(["/src/**/*.{ts,svelte,css}", "!/src/**/tests/**"], {
  query: "?raw",
  import: "default",
  eager: true,
});

const stripComments = (src: string) =>
  src.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const hits = (re: RegExp) =>
  Object.entries(sources).filter(([, src]) => re.test(stripComments(src))).map(([path]) => path);

describe("lot 7 — plus de navigation héritée dans le code", () => {
  it("sanité : le garde-fou lit bien les sources (sinon les tests ci-dessous passeraient à vide)", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(100);
    expect(Object.keys(sources).some((p) => p.endsWith("/ui/MenuBar.svelte"))).toBe(true);
    expect(Object.keys(sources).some((p) => p.includes("/tests/"))).toBe(false);
  });

  it("aucune référence à innerNavLayout / inner_nav_layout", () => {
    expect(hits(/innerNavLayout|inner_nav_layout/)).toEqual([]);
  });

  it("aucune référence à toggle-sidebar, goto-tab-* ni à la clé rencodex.activeTab", () => {
    expect(hits(/toggle-sidebar|goto-tab-|rencodex\.activeTab|ACTIVE_TAB_KEY/)).toEqual([]);
  });

  it("AppearanceNavGroup et activeTab.ts n'existent plus", () => {
    const paths = Object.keys(sources);
    expect(paths.some((p) => p.endsWith("/AppearanceNavGroup.svelte"))).toBe(false);
    expect(paths.some((p) => p.endsWith("/stores/app/activeTab.ts"))).toBe(false);
  });

  it("aucun raccourci par défaut goto-tab-* / toggle-sidebar, et Ctrl+B n'est lié à rien", () => {
    const ids = DEFAULTS.map((d) => d.id as string);
    expect(ids.filter((id) => id.startsWith("goto-tab-") || id === "toggle-sidebar")).toEqual([]);
    expect(DEFAULTS.some((d) => d.binding.ctrl && !d.binding.shift && !d.binding.alt && d.binding.key.toLowerCase() === "b")).toBe(false);
  });
});

describe("lot 7 — intégrité de NAV_ALLOWED", () => {
  const keys = Object.keys(NAV_ALLOWED) as (keyof NavState)[];

  it("chaque onglet de NAV_ALLOWED porté par une page est joignable par UNE fenêtre de section, elle-même dans un menu", () => {
    const inMenu = new Set(MENUS.flatMap((m) => m.entries.map((e) => e.windowId as string)));
    const reached = new Map<string, Set<string>>();
    for (const [id, t] of Object.entries(SECTION_TAB)) {
      expect(inMenu.has(id), `${id} sans entrée de menu`).toBe(true);
      (reached.get(t!.key) ?? reached.set(t!.key, new Set()).get(t!.key)!).add(t!.tab);
    }
    for (const key of ["renaming", "encoding", "dashboard", "settings"] as const) {
      for (const tab of NAV_ALLOWED[key]) expect(reached.get(key)?.has(tab), `${key}/${tab} sans fenêtre de section`).toBe(true);
    }
  });

  it("chaque fenêtre de section vise un identifiant de NAV_ALLOWED", () => {
    for (const [id, t] of Object.entries(SECTION_TAB)) expect(NAV_ALLOWED[t!.key], id).toContain(t!.tab);
  });

  it("chaque clé de NAV_ALLOWED est portée par une fenêtre (ou est le sous-état d'une fenêtre)", () => {
    const owned = new Set<string>(Object.values(SECTION_TAB).map((t) => t!.key));
    const sub = new Set(["dashboardPeriod", "settingsDiscord"]); // périodes des stats · sous-onglets Discord
    for (const k of keys) expect(owned.has(k) || sub.has(k), `NAV_ALLOWED.${k} orphelin`).toBe(true);
  });

  it("aucun identifiant en double, et NAV_LEGACY ne cible que des identifiants autorisés et jamais un identifiant encore valide", () => {
    for (const k of keys) expect(new Set(NAV_ALLOWED[k]).size, k).toBe(NAV_ALLOWED[k].length);
    for (const [key, map] of Object.entries(NAV_LEGACY) as [keyof NavState, Record<string, string>][]) {
      for (const [from, to] of Object.entries(map)) {
        expect(NAV_ALLOWED[key], `${key}: ${from} → ${to}`).toContain(to);
        expect(NAV_ALLOWED[key], `${key}: « ${from} » est encore valide`).not.toContain(from);
      }
    }
  });
});

describe("lot 7 — menus alignés sur la cible (récap §2)", () => {
  const labels = (id: string) => MENUS.find((m) => m.id === id)!.entries.map((e) => e.label);

  it("Encodage · Nommage · Statistiques · Paramètres · Aide : libellés et ordre cibles", () => {
    expect(labels("encoding")).toEqual(["Préréglages", "Audio", "Vérification"]);
    expect(labels("renaming")).toEqual(["Modèle", "Étiquettes", "Format et groupe", "Exclusions", "Aperçu"]);
    expect(labels("stats")).toEqual(["Encodage", "Extraction", "Historique", "Historique par fichier"]);
    expect(labels("settings")).toEqual(["Apparence", "Notifications", "FFmpeg", "Chemins", "Raccourcis", "Discord", "Transfert"]);
    expect(labels("help")).toEqual(["À propos", "Visite guidée", "Journal des modifications"]);
  });

  it("Aide : « À propos » et « Journal des modifications » et « Visite guidée » ont chacune leur WindowId d'Aide", () => {
    const help = MENUS.find((m) => m.id === "help")!.entries;
    expect(help.map((e) => e.windowId)).toEqual(["help-about", "help-tour", "help-changelog"]);
  });

  it("l'ancien libellé « Détail fichier » / « Fichiers » a disparu de Statistiques", () => {
    expect(labels("stats")).not.toContain("Fichiers");
    expect(labels("stats").some((l) => /détail fichier/i.test(l))).toBe(false);
  });

  it("F1 (open-help) ouvre la fenêtre À propos, qui n'a pas d'onglet de navigation", () => {
    expect(WINDOW_SHORTCUT_TARGETS["open-help"]).toEqual({ id: "help-about" });
    expect(WINDOW_IDS).toContain("help-about");
    expect(SECTION_TAB["help-about"]).toBeUndefined();
  });

  it("palette : « À propos » n'apparaît qu'une fois, et « Journal des modifications » est joignable", () => {
    const entries = buildNavEntries();
    expect(entries.filter((e) => e.label === "À propos")).toHaveLength(1);
    expect(entries.some((e) => e.label === "Journal des modifications" && e.target.id === "help-changelog")).toBe(true);
    expect(entries.some((e) => (e.target.id as string) === "settings-about")).toBe(false);
  });
});
