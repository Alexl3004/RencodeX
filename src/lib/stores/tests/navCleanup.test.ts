// Lot 7 — nettoyage de la navigation héritée et alignement des menus sur la cible (récap §2).
import { describe, expect, it } from "vitest";
import { NAV_ALLOWED, NAV_LEGACY, type NavState } from "../app/navModel";
import { MENUS, WINDOW_IDS, WINDOW_NAV_KEY, resolveSection, type WindowId } from "../app/windowsModel";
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

  it("chaque section de fenêtre est joignable par une entrée de menu (aucune entrée orpheline)", () => {
    const reached = new Map<string, Set<string>>();
    for (const m of MENUS) for (const e of m.entries) {
      if (e.action.kind !== "window" || !e.action.section) continue;
      const key = WINDOW_NAV_KEY[e.action.id]!;
      (reached.get(key) ?? reached.set(key, new Set()).get(key)!).add(e.action.section);
    }
    for (const id of Object.keys(WINDOW_NAV_KEY) as WindowId[]) {
      const key = WINDOW_NAV_KEY[id]!;
      for (const sec of NAV_ALLOWED[key]) expect(reached.get(key)?.has(sec), `${id}/${sec} sans entrée de menu`).toBe(true);
    }
  });

  it("chaque entrée de menu vers une section vise un identifiant de NAV_ALLOWED", () => {
    for (const m of MENUS) for (const e of m.entries) {
      if (e.action.kind !== "window" || !e.action.section) continue;
      expect(resolveSection(e.action.id, e.action.section), `${m.label} › ${e.label}`).toBe(e.action.section);
    }
  });

  it("chaque clé de NAV_ALLOWED est portée par une fenêtre (ou est le sous-état d'une fenêtre)", () => {
    const owned = new Set<string>(Object.values(WINDOW_NAV_KEY));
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

  it("Aide : « À propos » et « Journal des modifications » ouvrent la fenêtre À propos ; « Visite guidée » lance la visite", () => {
    const help = MENUS.find((m) => m.id === "help")!.entries;
    expect(help[0].action).toMatchObject({ kind: "window", id: "about" });
    expect(help[1].action).toEqual({ kind: "tour" });
    expect(help[2].action).toMatchObject({ kind: "window", id: "about", anchor: "Journal des modifications" });
  });

  it("l'ancien libellé « Détail fichier » / « Fichiers » a disparu de Statistiques", () => {
    expect(labels("stats")).not.toContain("Fichiers");
    expect(labels("stats").some((l) => /détail fichier/i.test(l))).toBe(false);
  });

  it("F1 (open-help) ouvre la fenêtre À propos, qui n'a pas de section de navigation", () => {
    expect(WINDOW_SHORTCUT_TARGETS["open-help"]).toEqual({ id: "about" });
    expect(WINDOW_IDS).toContain("about");
    expect(WINDOW_NAV_KEY.about).toBeUndefined();
  });

  it("palette : « À propos » n'apparaît qu'une fois, et « Journal des modifications » est joignable", () => {
    const entries = buildNavEntries();
    expect(entries.filter((e) => e.label === "À propos")).toHaveLength(1);
    expect(entries.some((e) => e.label === "Journal des modifications" && e.target.id === "about")).toBe(true);
    expect(entries.some((e) => e.target.id === "settings" && (e.target.section as string) === "about")).toBe(false);
  });
});
