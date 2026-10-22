// Refactor nav (1/2) — une fenêtre = une section : garde-fous transverses.
import { describe, expect, it } from "vitest";
import {
  INITIAL_WINDOWS_STATE, MENUS, WINDOWS_CONTENT, WINDOW_IDS, isOverlayWindow, openWindow,
  type WindowContentKey, type WindowId,
} from "../app/windowsModel";
import { NAV_ALLOWED, SECTION_TAB, windowForTab } from "../app/navModel";
import { buildNavEntries } from "../app/paletteModel";
import { ENCODING_INDEX, ENCODING_WINDOW, RENAMING_INDEX, RENAMING_WINDOW } from "../prefs/sectionsIndex";
import { SETTINGS_INDEX, SETTINGS_WINDOW } from "../prefs/settingsIndex";
import { windows } from "../app/windows.svelte";

// Sources lues en texte brut (les .svelte ne se chargent pas sous Vitest : `ldrs` enregistre des éléments personnalisés).
const raw = import.meta.glob<string>(["/src/**/*.{ts,svelte}", "!/src/**/tests/**"], { query: "?raw", import: "default", eager: true });
const src = (suffix: string): string => {
  const k = Object.keys(raw).find((p) => p.endsWith(suffix));
  expect(k, `${suffix} introuvable`).toBeDefined();
  return raw[k!];
};
const code = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const EXPECTED_IDS = [
  "encoding-presets", "encoding-audio", "encoding-verify",
  "renaming-template", "renaming-langtags", "renaming-format-team", "renaming-exclusions", "renaming-preview",
  "stats-encoding", "stats-extraction", "stats-history", "stats-files",
  "settings-appearance", "settings-notifications", "settings-ffmpeg", "settings-paths",
  "settings-shortcuts", "settings-discord", "settings-transfer",
  "help-about", "help-tour", "help-changelog",
  "logs",
];

describe("WindowId — un par section", () => {
  it("les 23 ids de la spec, ni plus ni moins", () => {
    expect([...WINDOW_IDS].sort()).toEqual([...EXPECTED_IDS].sort());
  });

  it("chaque WindowId est mappé dans WINDOWS_CONTENT sur une clé de composant connue", () => {
    const known: WindowContentKey[] = ["EncodingSettings", "RenamingSettings", "Dashboard", "Settings", "LogConsole", "AboutTab", "tour"];
    for (const id of WINDOW_IDS) expect(known, id).toContain(WINDOWS_CONTENT[id]);
  });

  it("AppWindow résout chaque clé de contenu en un composant existant (importé), sans wrapper", () => {
    const app = code(src("/ui/AppWindow.svelte"));
    const keys = new Set(Object.values(WINDOWS_CONTENT).filter((k) => k !== "tour"));
    for (const k of keys) {
      expect(app, `import de ${k}`).toMatch(new RegExp(`import ${k} from "\\$components/[^"]+/${k === "LogConsole" ? "LogConsole" : k}\\.svelte"`));
      expect(app, `${k} dans COMPONENTS`).toMatch(new RegExp(`COMPONENTS[^=]*=\\s*\\{[^}]*\\b${k}\\b`));
    }
    expect(app).toContain("WINDOWS_CONTENT[id]");
  });

  it("les composants de groupe existent toujours (prompt 2) et aucun wrapper n'a été créé", () => {
    for (const f of ["/ui/encoding/EncodingSettings.svelte", "/ui/renaming/RenamingSettings.svelte", "/ui/setting/Settings.svelte", "/ui/dashboard/Dashboard.svelte"]) {
      expect(Object.keys(raw).some((p) => p.endsWith(f)), f).toBe(true);
    }
    expect(Object.keys(raw).filter((p) => /Window\.svelte$/.test(p) && !p.endsWith("/AppWindow.svelte") && !p.endsWith("/WindowControls.svelte"))).toEqual([]);
  });
});

describe("MenuBar — chaque WindowId de section est présent", () => {
  it("toutes les sections sont dans MENUS (une seule fois), Logs excepté (bouton du dock, inchangé)", () => {
    const inMenus = MENUS.flatMap((m) => m.entries.map((e) => e.windowId));
    expect(new Set(inMenus).size).toBe(inMenus.length);
    for (const id of WINDOW_IDS) expect(inMenus.includes(id), id).toBe(id !== "logs");
  });

  it("MenuBar.svelte ouvre l'id de l'entrée tel quel : plus de `section` ni de `kind`, plus d'accès direct à la visite", () => {
    const bar = code(src("/ui/MenuBar.svelte"));
    expect(bar).toContain("entry.windowId");
    expect(bar).toMatch(/windows\.open\(\{ id \}\)/);
    expect(bar).not.toMatch(/\bsection\b|action\.kind|entry\.action|tour\.start/);
  });

  it("Logs reste ouvert par son bouton, avec l'id « logs »", () => {
    expect(code(src("/ui/LogsButton.svelte"))).toContain('windows.open({ id: "logs" })');
  });
});

describe("aucun id multi-section ne subsiste", () => {
  const OLD = ["encoding", "renaming", "stats", "settings", "about"];
  const files = [
    "/lib/stores/app/windowsModel.ts", "/lib/stores/app/windows.svelte.ts", "/lib/stores/app/navModel.ts",
    "/lib/stores/app/paletteModel.ts", "/lib/stores/prefs/settingsIndex.ts", "/lib/stores/prefs/sectionsIndex.ts",
    "/lib/stores/prefs/shortcutsModel.ts", "/ui/MenuBar.svelte", "/ui/CommandPalette.svelte", "/ui/AppWindow.svelte",
  ];

  it("aucune requête `{ id: \"encoding\" | … }` ni `\"about\"` comme WindowId dans le code", () => {
    for (const f of files) {
      const c = code(src(f));
      for (const old of OLD) {
        // `id: "encoding", label: …` = identifiant du MENU (MenuId, titre de la barre), pas un WindowId : toléré.
        expect(c, `${f} : id: "${old}"`).not.toMatch(new RegExp(`\\bid:\\s*"${old}"(?!,\\s*label:)`));
        expect(c, `${f} : isOpen/registerGuard("${old}")`).not.toMatch(new RegExp(`(isOpen|registerGuard|unregisterGuard|requestClose)\\("${old}"`));
      }
    }
    expect(code(src("/routes/+page.svelte"))).not.toMatch(/windows\.open\(\{ id: "encoding" \}\)/);
  });

  it("le store et le modèle ne parlent plus de section interne : ni WINDOW_NAV_KEY, ni resolveSection, ni navMemory", () => {
    for (const f of ["/lib/stores/app/windows.svelte.ts", "/lib/stores/app/windowsModel.ts", "/lib/stores/app/paletteModel.ts", "/ui/MenuBar.svelte", "/ui/CommandPalette.svelte"]) {
      expect(code(src(f)), f).not.toMatch(/WINDOW_NAV_KEY|resolveSection|shownSection|navMemory/);
    }
    expect(code(src("/lib/stores/app/windowsModel.ts"))).not.toMatch(/\bsection\??:/);
  });

  it("aucun usage de `.section` d'une demande de fenêtre dans les consommateurs", () => {
    for (const f of ["/ui/MenuBar.svelte", "/ui/CommandPalette.svelte", "/lib/stores/app/windows.svelte.ts"]) {
      expect(code(src(f)), f).not.toMatch(/\.section\b|\bsection:/);
    }
  });

  it("le pont navMemory n'existe que dans AppWindow (transitoire) : lui seul écrit les onglets internes", () => {
    const writers = Object.entries(raw).filter(([p, s]) => /navMemory\[[^\]]+\]\s*=/.test(code(s)) && !p.includes("/tests/")).map(([p]) => p);
    expect(writers.map((p) => p.replace(/^.*\/src/, ""))).toEqual(["/ui/AppWindow.svelte"]);
  });
});

describe("palette = destinations par section", () => {
  const entries = buildNavEntries();

  it("chaque WindowId a exactement une destination « section » (sans ancre), aucune multi-section", () => {
    const bySection = entries.filter((e) => e.target.anchor === undefined).map((e) => e.target.id);
    expect(bySection.sort()).toEqual([...WINDOW_IDS].sort());
  });

  it("chaque ligne d'un index pointe la fenêtre de SA section, cohérente avec le pont", () => {
    for (const e of ENCODING_INDEX) expect(e.window, e.label).toBe(ENCODING_WINDOW[e.tab]);
    for (const e of RENAMING_INDEX) expect(e.window, e.label).toBe(RENAMING_WINDOW[e.tab]);
    for (const e of SETTINGS_INDEX) expect(e.window, e.label).toBe(SETTINGS_WINDOW[e.tab]);
    for (const e of [...ENCODING_INDEX, ...RENAMING_INDEX, ...SETTINGS_INDEX]) {
      const t = SECTION_TAB[e.window];
      expect(t, `${e.label} : ${e.window} sans onglet`).toBeDefined();
      expect(t!.tab, e.label).toBe(e.tab);
    }
  });

  it("les tables window ↔ tab couvrent tous les onglets de NAV_ALLOWED, sans trou ni doublon", () => {
    const tables: [keyof typeof NAV_ALLOWED, Record<string, WindowId>][] = [
      ["encoding", ENCODING_WINDOW], ["renaming", RENAMING_WINDOW], ["settings", SETTINGS_WINDOW],
    ];
    for (const [key, table] of tables) {
      expect(Object.keys(table).sort(), key).toEqual([...NAV_ALLOWED[key]].sort());
      expect(new Set(Object.values(table)).size, key).toBe(Object.values(table).length);
    }
  });

  it("windowForTab : sens inverse de SECTION_TAB, tous onglets de pages couverts", () => {
    for (const [id, t] of Object.entries(SECTION_TAB)) expect(windowForTab(t!.key, t!.tab), id).toBe(id);
    for (const key of ["encoding", "renaming", "dashboard", "settings"] as const) {
      for (const tab of NAV_ALLOWED[key]) expect(windowForTab(key, tab), `${key}/${tab}`).toBeDefined();
    }
    expect(windowForTab("settings", "about")).toBeUndefined();
  });

  it("CommandPalette ouvre la destination telle quelle (windows.open(target))", () => {
    expect(code(src("/ui/CommandPalette.svelte"))).toContain("windows.open({ ...it.entry.target })");
  });
});

describe("openWindow refuse un second id", () => {
  it("modèle pur : toute paire d'ids distincts → même état", () => {
    for (const a of WINDOW_IDS) {
      if (isOverlayWindow(a)) continue;
      const s = openWindow(INITIAL_WINDOWS_STATE, { id: a });
      for (const b of WINDOW_IDS) if (b !== a) expect(openWindow(s, { id: b }), `${a} → ${b}`).toBe(s);
    }
  });

  it("store : open retourne false pour le second id, true pour le même", async () => {
    windows.close();
    expect(await windows.open({ id: "renaming-langtags" })).toBe(true);
    expect(await windows.open({ id: "renaming-preview" })).toBe(false);
    expect(await windows.open({ id: "logs" })).toBe(false);
    expect(await windows.open({ id: "renaming-langtags", anchor: "Tag produit" })).toBe(true);
    expect(windows.current?.id).toBe("renaming-langtags");
    windows.close();
  });
});
