// Onglets internes des fenêtres d'outils (lot « internal tabs », partie 2).
// Les .svelte ne se chargent pas sous Vitest : on teste la logique pure (tabsModel, windowTabs) et on lit les sources en texte brut.
import { describe, expect, it } from "vitest";
import { REVEAL_TAB_EVENT, resolveActiveTab } from "$lib/ui/tabsModel";
import { DISCORD_TABS, WINDOW_TABS, tabLabel } from "$lib/ui/windowTabs";
import { WINDOW_IDS } from "$lib/stores/app/windowsModel";
import { NAV_ALLOWED } from "$lib/stores/app/navModel";

const raw = import.meta.glob<string>(["/src/**/*.{ts,svelte}", "!/src/**/tests/**"], { query: "?raw", import: "default", eager: true });
const src = (suffix: string): string => {
  const k = Object.keys(raw).filter((p) => p.endsWith(suffix));
  expect(k.length, `${suffix} : exactement un fichier`).toBe(1);
  return raw[k[0]];
};
const code = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("WINDOW_TABS — découpages validés", () => {
  const expected: Record<string, string[]> = {
    "encoding-verify": ["Contrôle", "Taille et source"],
    "renaming-langtags": ["Aperçu et règles", "Alias"],
    "renaming-format-team": ["Format", "Qualité et source", "Team"],
    "renaming-preview": ["Test", "Noms générés"],
    "settings-appearance": ["Thème", "Interface", "Animations", "Réinitialisation"],
    "settings-transfer": ["Exporter", "Importer"],
  };
  it("libellés et ordre figés", () => {
    for (const [id, labels] of Object.entries(expected)) {
      expect((WINDOW_TABS as Record<string, readonly { label: string }[]>)[id].map((t) => t.label), id).toEqual(labels);
    }
    expect(Object.keys(WINDOW_TABS).sort()).toEqual(Object.keys(expected).sort());
  });
  it("chaque clé est un WindowId ; ids d'onglet uniques par fenêtre", () => {
    for (const [id, tabs] of Object.entries(WINDOW_TABS)) {
      expect(WINDOW_IDS as readonly string[], id).toContain(id);
      const ids = (tabs as readonly { id: string }[]).map((t) => t.id);
      expect(new Set(ids).size, id).toBe(ids.length);
    }
  });
  it("jamais d'onglets pour les fenêtres qui tiennent (< 700 px) ni pour celles en attente de mesure", () => {
    const NOT_TABBED = [
      "settings-paths", "settings-ffmpeg", "encoding-audio", "help-about",           // < 700 px : pas d'onglets
      "encoding-presets", "renaming-exclusions", "settings-notifications",            // adaptatives : en attente du viewport final
      "renaming-template", "settings-shortcuts",                                      // en attente de la mesure par groupe
      "stats-encoding", "stats-extraction", "stats-history", "stats-files", "help-tour", // mesure requise
      "help-changelog",                                                               // accordéon, pas d'onglets
    ];
    for (const id of NOT_TABBED) expect(Object.keys(WINDOW_TABS), id).not.toContain(id);
  });
  it("Discord garde les valeurs de NAV_ALLOWED.settingsDiscord", () => {
    expect(DISCORD_TABS.map((t) => t.id)).toEqual([...NAV_ALLOWED.settingsDiscord]);
  });
  it("tabLabel : libellé, ou erreur claire", () => {
    expect(tabLabel("settings-transfer", "import")).toBe("Importer");
    expect(() => tabLabel("settings-transfer", "nope")).toThrow(/onglet inconnu/);
  });
});

describe("resolveActiveTab", () => {
  const T = [{ id: "a" }, { id: "b" }];
  it("onglet connu → lui-même ; inconnu / vide → le premier", () => {
    expect(resolveActiveTab(T, "b")).toBe("b");
    expect(resolveActiveTab(T, "zzz")).toBe("a");
    expect(resolveActiveTab(T, "")).toBe("a");
    expect(resolveActiveTab(T, undefined)).toBe("a");
  });
  it("liste vide → chaîne vide (pas d'exception)", () => {
    expect(resolveActiveTab([], "a")).toBe("");
  });
});

describe("branchement des onglets (sources)", () => {
  const SECTIONS: [string, string, string[]][] = [
    ["encoding-verify", "/ui/encoding/VerifyTab.svelte", ["tabCheck", "tabSize"]],
    ["renaming-langtags", "/ui/renaming/LangTagsTab.svelte", ["tabRules", "tabAliases"]],
    ["renaming-format-team", "/ui/renaming/FormatTab.svelte", ["tabFormat", "tabQuality", "tabTeam"]],
    ["renaming-preview", "/ui/renaming/PreviewTab.svelte", ["tabTest", "tabNames"]],
    ["settings-appearance", "/ui/setting/AppearanceTab.svelte", ["tabTheme", "tabInterface", "tabMotion", "tabReset"]],
    ["settings-transfer", "/ui/setting/ConfigTransfer.svelte", ["tabExport", "tabImport"]],
  ];
  it.each(SECTIONS)("%s : un <TabView> alimenté par WINDOW_TABS, un snippet par onglet, dans l'ordre", (win, file, snippets) => {
    const c = code(src(file));
    expect(c).toMatch(/<TabView\b/);
    expect(c).toContain(`WINDOW_TABS["${win}"]`);
    for (const n of snippets) expect(c, n).toMatch(new RegExp(`\\{#snippet ${n}\\(\\)\\}`));
    const used = [...c.matchAll(/content: (\w+)/g)].map((m) => m[1]);
    expect(used).toEqual(snippets);
    // Pas de rôle tab écrit à la main ni de boutons d'onglets maison.
    expect(c).not.toMatch(/role="tab(list)?"/);
  });

  it("TabView : panneaux tous montés, inactifs `hidden`, écoute REVEAL_TAB_EVENT et force le rendu (flushSync)", () => {
    const c = code(src("/ui/base/TabView.svelte"));
    expect(c).toMatch(/role="tabpanel"/);
    expect(c).toMatch(/hidden=\{t\.id !== current\}/);
    expect(c).toMatch(/data-tab-panel=/);
    expect(c).toContain("REVEAL_TAB_EVENT");
    expect(c).toMatch(/flushSync\(\)/);
    expect(c).not.toMatch(/\{#if t\.id === current\}/); // surtout pas de rendu conditionnel : l'état local doit survivre
  });

  it("recherche / palette : revealElement active les onglets cachés, findByText ignore les libellés d'onglets", () => {
    const c = code(src("/lib/searchHighlight.ts"));
    expect(c).toMatch(/export function openAncestorTabs/);
    expect(c.indexOf("openAncestorTabs(el)")).toBeGreaterThan(c.indexOf("export function revealElement"));
    expect(c).toContain("[data-tab-panel]");
    expect(c).toContain(REVEAL_TAB_EVENT);
    expect(c).toMatch(/closest\('\[role="tablist"\]'\)/);
  });

  it("AppWindow : les fenêtres à onglets ne sautent pas de taille au changement d'onglet (SETTLE_MS)", () => {
    const c = code(src("/ui/AppWindow.svelte"));
    expect(c).toMatch(/Object\.keys\(WINDOW_TABS\)/);
    expect(c).toContain('"settings-discord": 1000');
  });

  it("Vérification : les pastilles de synthèse activent l'onglet de leur étape avant de défiler", () => {
    const c = code(src("/ui/encoding/VerifyTab.svelte"));
    expect(c).toMatch(/"step-check": "check", "step-measure": "check", "step-guard": "size", "step-source": "size"/);
    expect(c).toMatch(/tab = STEP_TAB\[id\] \?\? tab;\s*await tick\(\)/);
  });

  it("Format : l'aperçu en direct est AU-DESSUS des onglets ; la réinitialisation est dans « Format », pas dans « Team »", () => {
    const c = code(src("/ui/renaming/FormatTab.svelte"));
    expect(c.indexOf('title="Aperçu en direct"')).toBeGreaterThan(c.indexOf("<SettingPage"));
    expect(c.indexOf('title="Aperçu en direct"')).toBeLessThan(c.indexOf("<TabView"));
    const fmt = c.slice(c.indexOf("{#snippet tabFormat()}"), c.indexOf("{#snippet tabQuality()}"));
    expect(fmt).toContain('title="Réinitialisation"');
    const team = c.slice(c.indexOf("{#snippet tabTeam()}"), c.indexOf("<SettingPage"));
    expect(team).not.toContain('title="Réinitialisation"');
  });

  it("Transfert : les Sauvegardes sont dans « Importer » (restaurer ouvre l'aperçu d'import)", () => {
    const c = code(src("/ui/setting/ConfigTransfer.svelte"));
    const imp = c.slice(c.indexOf("{#snippet tabImport()}"), c.indexOf("<TabView"));
    expect(imp).toContain("<BackupsPanel");
    const exp = c.slice(c.indexOf("{#snippet tabExport()}"), c.indexOf("{#snippet tabImport()}"));
    expect(exp).not.toContain("<BackupsPanel");
  });
});

describe("Journal des modifications : accordéon, pas d'onglets", () => {
  const c = code(src("/ui/setting/Changelog.svelte"));
  it("dernières versions visibles, « Versions précédentes » repliées (ouvertes seulement si la version installée s'y trouve)", () => {
    expect(c).toMatch(/RECENT_COUNT = 3/);
    expect(c).toMatch(/<details class="older" open=\{older\.some\(\(r\) => r\.version === about\.version\)\}>/);
    expect(c).toContain("Versions précédentes");
    expect(c).not.toMatch(/<TabView|<Tabs\b/);
  });
  it("aucune version n'est perdue : récentes + anciennes = toutes", () => {
    expect(c).toMatch(/changelog\.releases\.slice\(0, RECENT_COUNT\)/);
    expect(c).toMatch(/changelog\.releases\.slice\(RECENT_COUNT\)/);
  });
});
