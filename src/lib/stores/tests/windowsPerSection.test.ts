// Refactor nav (1/2) — une fenêtre = une section : garde-fous transverses.
import { describe, expect, it } from "vitest";
import {
  INITIAL_WINDOWS_STATE, MENUS, WINDOWS_CONTENT, WINDOW_IDS, isOverlayWindow, openWindow,
  type WindowContentKey, type WindowId,
} from "../app/windowsModel";
import { buildNavEntries } from "../app/paletteModel";
import { ENCODING_INDEX, RENAMING_INDEX } from "../prefs/sectionsIndex";
import { SETTINGS_INDEX } from "../prefs/settingsIndex";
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
  "encoding-presets", "encoding-preset-editor", "encoding-auto-assign", "encoding-audio", "encoding-verify",
  "renaming-template", "renaming-langtags", "renaming-format-team", "renaming-exclusions", "renaming-preview",
  "stats-encoding", "stats-extraction", "stats-history", "stats-files",
  "settings-appearance", "settings-notifications", "settings-ffmpeg", "settings-paths",
  "settings-shortcuts", "settings-discord", "settings-transfer", "settings-backups",
  "help-about", "help-tour", "help-changelog",
  "logs",
];

describe("WindowId — un par section", () => {
  it("les 26 ids de la spec, ni plus ni moins", () => {
    expect([...WINDOW_IDS].sort()).toEqual([...EXPECTED_IDS].sort());
  });

  it("chaque WindowId est mappé dans WINDOWS_CONTENT sur un wrapper, « logs » (LogConsole) ou « tour » (recouvrement)", () => {
    const known: WindowContentKey[] = ["LogConsole", "tour"];
    for (const id of WINDOW_IDS) {
      const k = WINDOWS_CONTENT[id];
      expect(known.includes(k) || /Window$/.test(k), id).toBe(true);
    }
  });

  it("AppWindow résout chaque clé de contenu en un composant importé (le détail wrapper par wrapper : windowsComponents.test.ts)", () => {
    const app = code(src("/ui/AppWindow.svelte"));
    const keys = new Set(Object.values(WINDOWS_CONTENT).filter((k) => k !== "tour"));
    for (const k of keys) {
      expect(app, `import de ${k}`).toMatch(new RegExp(`import ${k} from "\#components/[^"]+/${k}\\.svelte"`));
      expect(app, `${k} dans COMPONENTS`).toMatch(new RegExp(`COMPONENTS[^=]*=\\s*\\{[^}]*\\b${k}\\b`));
    }
    expect(app).toContain("WINDOWS_CONTENT[id]");
  });

  it("les coquilles à barre latérale (EncodingSettings, RenamingSettings, Dashboard, Settings) n'existent plus", () => {
    for (const f of ["/ui/encoding/EncodingSettings.svelte", "/ui/renaming/RenamingSettings.svelte", "/ui/setting/Settings.svelte", "/ui/dashboard/Dashboard.svelte"]) {
      expect(Object.keys(raw).some((p) => p.endsWith(f)), f).toBe(false);
    }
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

  it("plus aucun pont navMemory : aucun fichier n'écrit un onglet interne (`navMemory[clé] = …`), AppWindow n'y touche plus", () => {
    const writers = Object.entries(raw).filter(([p, s]) => /navMemory\[[^\]]+\]\s*=/.test(code(s)) && !p.includes("/tests/")).map(([p]) => p);
    expect(writers).toEqual([]);
    expect(code(src("/ui/AppWindow.svelte"))).not.toMatch(/navMemory|SECTION_TAB/);
  });
});

describe("palette = destinations par section", () => {
  const entries = buildNavEntries();

  it("chaque WindowId a exactement une destination « section » (sans ancre), aucune multi-section", () => {
    const bySection = entries.filter((e) => e.target.anchor === undefined).map((e) => e.target.id);
    expect(bySection.sort()).toEqual([...WINDOW_IDS].sort());
  });

  it("chaque ligne d'un index pointe une fenêtre de section existante, de SON menu (Encodage / Nommage / Paramètres)", () => {
    const menuOfIndex: [readonly { window: WindowId; label: string }[], string][] = [
      [ENCODING_INDEX, "encoding"], [RENAMING_INDEX, "renaming"], [SETTINGS_INDEX, "settings"],
    ];
    for (const [index, menuId] of menuOfIndex) {
      const ids = new Set(MENUS.find((m) => m.id === menuId)!.entries.map((e) => e.windowId as string));
      for (const e of index) {
        expect(WINDOW_IDS as readonly string[], e.label).toContain(e.window);
        expect(ids.has(e.window), `${e.label} : ${e.window} n'est pas dans le menu ${menuId}`).toBe(true);
      }
    }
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
