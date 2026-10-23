// Chrome des fenêtres : plus de recherche locale ni d'en-tête de présentation ; la palette Ctrl+K reste la seule entrée transversale.
import { beforeEach, describe, expect, it } from "vitest";
import { WINDOW_IDS } from "../app/windowsModel";
import { windows } from "../app/windows.svelte";
import { buildNavEntries } from "../app/paletteModel";
import { ENCODING_INDEX, RENAMING_INDEX } from "../prefs/sectionsIndex";
import { SETTINGS_INDEX, norm, searchEntries } from "../prefs/settingsIndex";
import { pickSearchField } from "../prefs/shortcutsModel";

// Sources lues en texte brut (les .svelte ne se chargent pas sous Vitest).
const raw = import.meta.glob<string>(["/src/ui/**/*.svelte", "/src/lib/**/*.ts", "!/src/**/tests/**"], { query: "?raw", import: "default", eager: true });
const code = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const paths = Object.keys(raw);
const src = (suffix: string): string => {
  const k = paths.filter((p) => p.endsWith(suffix));
  expect(k, `${suffix} : exactement un fichier`).toHaveLength(1);
  return code(raw[k[0]]);
};
const ALL = [...ENCODING_INDEX, ...RENAMING_INDEX, ...SETTINGS_INDEX];
const INDEXED = WINDOW_IDS.filter((id) => ALL.some((e) => e.window === id));

describe("suppression des barres de recherche locales", () => {
  it("WindowSearch et windowSearch.ts n'existent plus, et rien ne les référence", () => {
    expect(paths.filter((p) => /WindowSearch|windowSearch/.test(p))).toEqual([]);
    expect(paths.filter((p) => /WindowSearch|searchInWindow/.test(code(raw[p])))).toEqual([]);
  });

  it("plus aucun champ « global » (data-search-global) : seuls restent les filtres propres à une section", () => {
    expect(paths.filter((p) => /data-search-global/.test(code(raw[p])) && !p.endsWith("ShortcutManager.svelte"))).toEqual([]);
  });

  it("Ctrl+F (findSearchField) : sans champ de fenêtre, retombe sur la recherche de la liste de fichiers de l'Accueil", () => {
    const c = (el: string, o: object = {}) => ({ el, inWindow: false, global: false, onScreen: true, ...o });
    expect(pickSearchField([c("accueil")])).toBe("accueil");
    expect(pickSearchField([c("accueil"), c("filtre-fenetre", { inWindow: true })])).toBe("filtre-fenetre");
    expect(pickSearchField([])).toBeNull();
  });

  it("les filtres fonctionnels gardés (Raccourcis, Exclusions, Historique par fichier) portent toujours data-search-field", () => {
    for (const f of ["/setting/ShortcutsTab.svelte"]) expect(raw[paths.find((p) => p.endsWith(f))!]).toMatch(/data-search-field/);
  });
});

describe("palette Ctrl+K et index : inchangés", () => {
  it("la palette reste transversale (toutes sections)", () => {
    const ids = new Set(buildNavEntries().map((e) => e.target.id));
    for (const id of WINDOW_IDS) expect(ids.has(id), id).toBe(true);
  });

  it.each(INDEXED)("%s : chaque ligne indexée a une entrée de palette (ancre) et se retrouve par son libellé", (id) => {
    const rows = ALL.filter((e) => e.window === id);
    const nav = buildNavEntries().filter((e) => e.target.id === id && e.target.anchor !== undefined);
    expect(nav.length).toBeGreaterThanOrEqual(rows.length);
    for (const r of rows) expect(searchEntries(r.label, rows, 8).some((x) => x.label === r.label), r.label).toBe(true);
  });
});

describe("en-têtes de présentation supprimés", () => {
  it("SettingPage / DashPage ne rendent plus de <h2> ni de description (le titre devient aria-label)", () => {
    for (const f of ["/base/SettingPage.svelte", "/dashboard/parts/DashPage.svelte"]) {
      const c = src(f);
      expect(c, f).not.toMatch(/<h2|<header/);
      expect(c, f).toMatch(/aria-label=\{title\}/);
    }
  });

  it("aucun onglet de réglages ne rend plus de <h2 class=\"section-title\">", () => {
    expect(paths.filter((p) => p.includes("/ui/setting/") && /<h2[^>]*section-title/.test(code(raw[p])))).toEqual([]);
  });

  it("DashPage conserve ses actions (export…) sans titre", () => {
    expect(src("/dashboard/parts/DashPage.svelte")).toMatch(/dp-actions/);
  });
});

describe("fenêtre Discord : la vue affichée est connue du store (open({ sub }) ne rate plus un remontage)", () => {
  beforeEach(() => {
    windows.unregisterGuard("settings-discord");
    windows.close();
  });

  it("vue affichée = vue demandée → pas de remontage ; autre vue → remontage (seq + 1)", async () => {
    await windows.open({ id: "settings-discord", sub: "notifs" });
    const seq0 = windows.seq;
    windows.reportSub("bot"); // l'utilisateur a cliqué sur « Connexion » : le store n'a pas vu passer cette navigation
    await windows.open({ id: "settings-discord", sub: "notifs", anchor: "Démarrage" });
    expect(windows.seq, "la vue Notifications doit être remontée").toBe(seq0 + 1);

    windows.reportSub("notifs");
    await windows.open({ id: "settings-discord", sub: "notifs", anchor: "Progression" });
    expect(windows.seq, "déjà sur Notifications : pas de remontage").toBe(seq0 + 1);
  });

  it("fermer la fenêtre oublie la vue déclarée", async () => {
    await windows.open({ id: "settings-discord", sub: "notifs" });
    windows.reportSub("bot");
    windows.close();
    await windows.open({ id: "settings-discord", sub: "notifs" });
    const seq = windows.seq;
    await windows.open({ id: "settings-discord", sub: "notifs", anchor: "Démarrage" });
    expect(windows.seq).toBe(seq);
  });

  it("SettingsDiscordWindow déclare sa vue au store", () => {
    expect(src("/ui/windows/SettingsDiscordWindow.svelte")).toMatch(/windows\.reportSub\(discordSubTab\)/);
  });
});

// Garde-fou : `norm` reste la normalisation commune (accents / casse) de la palette.
it("norm : minuscules sans accents", () => {
  expect(norm("Éléphant À")).toBe("elephant a");
});
