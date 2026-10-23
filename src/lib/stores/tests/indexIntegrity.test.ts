// Refactor nav (3/3) — intégrité des index (NAV_ALLOWED, sectionsIndex, settingsIndex, palette) et du tour guidé.
import { describe, expect, it } from "vitest";
import { MENUS, WINDOWS_CONTENT, WINDOW_IDS, isOverlayWindow } from "../app/windowsModel";
import { NAV_ALLOWED } from "../app/navModel";
import { TOUR_STEPS } from "../app/tourModel";
import { buildNavEntries } from "../app/paletteModel";
import { ENCODING_INDEX, RENAMING_INDEX } from "../prefs/sectionsIndex";
import { SETTINGS_INDEX, norm } from "../prefs/settingsIndex";

const raw = import.meta.glob<string>(["/src/**/*.{ts,svelte}", "!/src/**/tests/**"], { query: "?raw", import: "default", eager: true });
const code = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const find = (suffix: string) => Object.keys(raw).filter((p) => p.endsWith(suffix));

const GROUPS = [
  { name: "ENCODING_INDEX", index: ENCODING_INDEX, prefix: "encoding-", menu: "encoding" },
  { name: "RENAMING_INDEX", index: RENAMING_INDEX, prefix: "renaming-", menu: "renaming" },
  { name: "SETTINGS_INDEX", index: SETTINGS_INDEX, prefix: "settings-", menu: "settings" },
] as const;

describe("index — chaque entrée pointe vers un WindowId existant", () => {
  it.each(GROUPS)("$name : fenêtre existante, rendue par un wrapper, listée dans le menu $menu", ({ index, prefix, menu }) => {
    const inMenu = new Set(MENUS.find((m) => m.id === menu)!.entries.map((e) => e.windowId as string));
    expect(index.length).toBeGreaterThan(0);
    for (const e of index) {
      expect(WINDOW_IDS as readonly string[], e.label).toContain(e.window);
      expect(e.window.startsWith(prefix), `${e.label} : ${e.window}`).toBe(true);
      expect(isOverlayWindow(e.window), `${e.label} : recouvrement`).toBe(false);
      expect(find(`/ui/windows/${WINDOWS_CONTENT[e.window]}.svelte`), `${e.label} : wrapper`).toHaveLength(1);
      expect(inMenu.has(e.window), `${e.label} : ${e.window} absent du menu`).toBe(true);
    }
  });

  it("aucune entrée n'est un identifiant multi-sections : plus de champ `tab`, plus de table window ↔ tab", () => {
    for (const e of [...ENCODING_INDEX, ...RENAMING_INDEX, ...SETTINGS_INDEX]) expect("tab" in e, e.label).toBe(false);
    for (const f of ["/lib/stores/prefs/sectionsIndex.ts", "/lib/stores/prefs/settingsIndex.ts"]) {
      const c = code(raw[find(f)[0]]);
      expect(c, f).not.toMatch(/ENCODING_WINDOW|RENAMING_WINDOW|SETTINGS_WINDOW|EncodingSectionId|RenamingSectionId|SettingsTabId|searchEncoding|searchRenaming|searchSettings/);
    }
  });

  it("aucun doublon (fenêtre + vue + libellé) ni libellé vide", () => {
    for (const { name, index } of GROUPS) {
      const keys = index.map((e) => `${e.window}|${"sub" in e ? e.sub ?? "" : ""}|${e.label}`);
      expect(new Set(keys).size, name).toBe(keys.length);
      for (const e of index) {
        expect(e.label.trim(), name).not.toBe("");
        expect(e.section.trim(), `${name} / ${e.label}`).not.toBe("");
      }
    }
  });

  it("chaque fenêtre de menu Encodage / Nommage / Paramètres a au moins une entrée (aucune section sans ligne)", () => {
    for (const { index, menu } of GROUPS) {
      for (const entry of MENUS.find((m) => m.id === menu)!.entries) {
        expect(index.some((e) => e.window === entry.windowId), entry.windowId).toBe(true);
      }
    }
  });
});

describe("index — aucune entrée orpheline (navigation supprimée)", () => {
  const ALL = [...ENCODING_INDEX, ...RENAMING_INDEX, ...SETTINGS_INDEX];

  it("« Navigation globale », « Navigation des pages », « Barre latérale » (réglages supprimés) ne sont plus indexés", () => {
    const gone = ["navigation globale", "navigation des pages", "barre laterale", "mise en page de la navigation"];
    for (const e of ALL) {
      expect(gone, e.label).not.toContain(norm(e.label));
      expect(norm(e.section), e.label).not.toMatch(/^apparence › navigation/);
    }
  });

  it("les sections ne portent plus les groupes de l'ancienne barre latérale (Profil, Contrôle, Règles, Résultat)", () => {
    for (const e of ALL) expect(e.section, e.label).not.toMatch(/^(Profil|Contrôle|Règles|Résultat)(?: ›|$)/);
  });

  it("aucune entrée n'est rattachée à l'Aide, à Statistiques ou à Logs (pas de ligne fantôme)", () => {
    for (const e of ALL) expect(e.window).toMatch(/^(encoding|renaming|settings)-/);
  });

  it("palette : une destination « section » par WindowId, et chaque destination de ligne vise un WindowId existant", () => {
    const entries = buildNavEntries();
    for (const e of entries) expect(WINDOW_IDS as readonly string[], e.breadcrumb).toContain(e.target.id);
    expect(entries.filter((e) => e.target.anchor === undefined).map((e) => e.target.id).sort()).toEqual([...WINDOW_IDS].sort());
    expect(entries.some((e) => /^Paramètres › (Navigation|À propos)\b/.test(e.breadcrumb))).toBe(false);
  });
});

describe("NAV_ALLOWED — cohérent avec les fenêtres", () => {
  it("la vue Discord = exactement les deux vues rendues par la fenêtre Discord", () => {
    // Les deux vues sont déclarées dans windowTabs.ts (DISCORD_TABS) et rendues par <Tabs> dans la fenêtre Discord.
    const w = code(raw[find("/ui/windows/SettingsDiscordWindow.svelte")[0]]);
    expect(w).toMatch(/tabs=\{DISCORD_SUBTABS\}/);
    const t = code(raw[find("/lib/ui/windowTabs.ts")[0]]);
    const discord = t.slice(t.indexOf("DISCORD_TABS ="));
    expect([...discord.matchAll(/\{ id: "(\w+)", label:/g)].map((m) => m[1])).toEqual([...NAV_ALLOWED.settingsDiscord]);
  });

  it("les vues Discord visées par l'index existent dans NAV_ALLOWED, et seulement pour settings-discord", () => {
    for (const e of SETTINGS_INDEX.filter((x) => x.sub)) {
      expect(e.window).toBe("settings-discord");
      expect(NAV_ALLOWED.settingsDiscord).toContain(e.sub);
    }
  });

  it("la période des Statistiques = celles que propose StatsFrame", () => {
    const f = code(raw[find("/ui/dashboard/parts/StatsFrame.svelte")[0]] + raw[find("/lib/stores/app/statsView.svelte.ts")[0]]);
    for (const p of NAV_ALLOWED.dashboardPeriod) expect(f, p).toContain(`"${p}"`);
  });
});

describe("visite guidée — cibles de menus inchangées, aucune coquille supprimée", () => {
  it("les six cibles de menu et de dock sont celles du lot 6, dans l'ordre", () => {
    expect(TOUR_STEPS.map((s) => s.target).filter((t) => t.startsWith("menu-") || t === "logs")).toEqual([
      "menu-encoding", "menu-renaming", "menu-stats", "logs", "menu-settings", "menu-help",
    ]);
  });

  it("chaque cible de menu correspond à un `dataTour` de MENUS (posé par MenuBar), Logs par son bouton du dock", () => {
    const menuTargets = new Set(MENUS.map((m) => m.dataTour));
    for (const s of TOUR_STEPS.filter((x) => x.target.startsWith("menu-"))) expect(menuTargets.has(s.target), s.target).toBe(true);
    expect(code(raw[find("/ui/LogsButton.svelte")[0]])).toContain('data-tour="logs"');
  });

  it("aucune étape (id, cible, titre, texte) ne cite une coquille supprimée, une barre latérale ou un onglet interne", () => {
    for (const s of TOUR_STEPS) {
      const all = `${s.id} ${s.target} ${s.title} ${s.text}`;
      expect(all, s.id).not.toMatch(/EncodingSettings|RenamingSettings|Dashboard|(?<![-\w])Settings(?![-\w])/); // noms de composants (sensibles à la casse)
      expect(all, s.id).not.toMatch(/barre latérale|sidebar|\btab-|onglet/i);
    }
  });

  it("le code de la visite (modèle, store, recouvrement) ne référence aucune coquille supprimée", () => {
    for (const f of ["/lib/stores/app/tourModel.ts", "/lib/stores/app/tour.svelte.ts", "/ui/TourOverlay.svelte"]) {
      expect(code(raw[find(f)[0]]), f).not.toMatch(/EncodingSettings|RenamingSettings|Dashboard\b|setting\/Settings/);
    }
  });
});

describe("aucune référence résiduelle aux coquilles supprimées (code applicatif hors commentaires)", () => {
  const SHELL = /\b(EncodingSettings|RenamingSettings)\b|dashboard\/Dashboard\b|setting\/Settings\.svelte|\$components\/Settings\b|\$components\/Dashboard\b/;

  it("ni import, ni composant, ni fichier", () => {
    const hits = Object.entries(raw).filter(([, s]) => SHELL.test(code(s))).map(([p]) => p);
    expect(hits).toEqual([]);
    for (const f of ["/ui/encoding/EncodingSettings.svelte", "/ui/renaming/RenamingSettings.svelte", "/ui/dashboard/Dashboard.svelte", "/ui/setting/Settings.svelte"]) {
      expect(find(f), f).toHaveLength(0);
    }
  });

  it("les anciennes fonctions de recherche inter-sections et le champ `tab` des index ont disparu", () => {
    const hits = Object.entries(raw).filter(([, s]) => /\b(searchEncoding|searchRenaming|searchSettings)\b|SettingsSearch/.test(code(s))).map(([p]) => p);
    expect(hits).toEqual([]);
  });
});
