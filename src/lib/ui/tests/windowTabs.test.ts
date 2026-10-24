// Onglets internes des fenêtres d'outils (lot « internal tabs », partie 2).
// Les .svelte ne se chargent pas sous Vitest : on teste la logique pure (tabsModel, windowTabs) et on lit les sources en texte brut.
import { describe, expect, it } from "vitest";
import { resolveActiveTab } from "#lib/ui/tabsModel";
import { DISCORD_TABS, PRESET_EDITOR_TABS, SHORTCUTS_FILTER_TAB, WINDOW_TABS, tabLabel } from "#lib/ui/windowTabs";
import { SHORTCUT_GROUP_TAB, shortcutTabOf } from "#lib/ui/shortcutsTabs";
import { DEFAULTS as SHORTCUT_DEFAULTS } from "#lib/stores/prefs/shortcuts.store.svelte";
import { WINDOW_IDS } from "#lib/stores/app/windowsModel";
import { NAV_ALLOWED } from "#lib/stores/app/navModel";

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
    "encoding-presets": ["Actuel", "Attribution", "Intégrés", "Mes préréglages"],
    "renaming-langtags": ["Aperçu et règles", "Alias"],
    "renaming-format-team": ["Format", "Qualité et source", "Team"],
    "renaming-exclusions": ["Groupes", "Tags", "Providers", "Sources"],
    "renaming-preview": ["Test", "Noms générés"],
    "settings-appearance": ["Thème", "Interface", "Animations", "Réinitialisation"],
    "settings-transfer": ["Exporter", "Importer"],
    "settings-shortcuts": ["Navigation et interface", "Fichiers", "Encodage", "Sélection clavier", "Inspecteur"],
  };
  it("libellés et ordre figés", () => {
    for (const [id, labels] of Object.entries(expected)) {
      expect((WINDOW_TABS as Record<string, readonly { label: string }[]>)[id].map((t) => t.label), id).toEqual(labels);
    }
    expect(Object.keys(WINDOW_TABS).sort()).toEqual(Object.keys(expected).sort());
  });
  it("Préréglages : éditeur en 9 onglets, ids uniques, « Qualité » masquable", () => {
    expect(PRESET_EDITOR_TABS.map((t) => t.label)).toEqual([
      "Général", "Vidéo & audio", "Qualité", "Format", "Métadonnées", "Pistes", "Audio : règles", "Audio : démarrage", "Sous-titres",
    ]);
    const ids = PRESET_EDITOR_TABS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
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
      "settings-notifications",                                                         // adaptatives : en attente du viewport final
      "renaming-template",                                                            // accordéon (mode template / mode tags), pas d'onglets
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
    // Filtre actif : l'onglet « Résultats filtrés » est déclaré en premier (branche `filtering ?` du tableau d'onglets).
    ["settings-shortcuts", "/ui/setting/ShortcutsTab.svelte", ["tabResults", "tabNav", "tabFiles", "tabEncoding", "tabKeyboard", "tabInspector"]],
  ];
  it.each(SECTIONS)("%s : un <TabView> alimenté par WINDOW_TABS, un snippet par onglet, dans l'ordre", (win, file, snippets) => {
    const c = code(src(file));
    expect(c).toMatch(/<TabView\b/);
    expect(c).toContain(`WINDOW_TABS["${win}"]`);
    for (const n of snippets) expect(c, n).toMatch(new RegExp(`\\{#snippet ${n}\\(\\)\\}`));
    // Balisage seulement : `justify-content: …` des blocs <style> ne doit pas compter.
    const used = [...c.replace(/<style[\s\S]*?<\/style>/g, "").matchAll(/content: (\w+)/g)].map((m) => m[1]);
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
    expect(c).toMatch(/import \{[^}]*REVEAL_TAB_EVENT[^}]*\} from "\.\/ui\/tabsModel"/);
    expect(c).toContain("new CustomEvent(REVEAL_TAB_EVENT)");
    expect(c).toMatch(/closest\('\[role="tablist"\]'\)/);
  });

  it("TabView : en fenêtre, les panneaux sont empilés → la hauteur ne saute pas au changement d'onglet (sans JS)", () => {
    const c = code(src("/ui/base/TabView.svelte"));
    expect(c).toContain('data-surface="window"');
    expect(c).toMatch(/grid-area: 1 \/ 1/);
    expect(c).toMatch(/visibility: hidden/);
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

  it("Transfert : les Sauvegardes ont leur onglet, hors d'« Importer » ; restaurer bascule sur « Importer » (l'aperçu y vit)", () => {
    const c = code(src("/ui/setting/ConfigTransfer.svelte"));
    const exp = c.slice(c.indexOf("{#snippet tabExport()}"), c.indexOf("{#snippet tabImport()}"));
    const imp = c.slice(c.indexOf("{#snippet tabImport()}"), c.indexOf("<TabView"));
    // Sauvegardes a sa propre fenêtre (settings-backups) : plus de panneau ni d'onglet ici.
    expect(c).not.toContain("BackupsPanel");
    expect(c).not.toContain("tabBackups");
    expect(exp).not.toContain("Sauvegardes");
    expect(c).toMatch(/<TabView[^>]*bind:active=\{tab\}/);
    // prepareImport (fichier choisi OU sauvegarde restaurée) active « Importer » avant de faire défiler jusqu'à l'aperçu.
    expect(c).toMatch(/tab = WINDOW_TABS\["settings-transfer"\]\[1\]\.id;\s*await tick\(\);/);
    expect(WINDOW_TABS["settings-transfer"][1].id).toBe("import");
  });

  it("Réinitialisations : les boutons disent ce qu'ils remettent à zéro (Format et Qualité ; règles et alias)", () => {
    expect(code(src("/ui/renaming/FormatTab.svelte"))).toMatch(/resetFormatOptions\(\)\}>[^<]*<RotateCcw class="ico" \/> Réinitialiser Format et Qualité<\/Button>/);
    expect(code(src("/ui/renaming/LangTagsTab.svelte"))).toMatch(/resetLangTagMapping\(\)\}>[^<]*<RotateCcw class="ico" \/> Réinitialiser règles et alias<\/Button>/);
  });
});

describe("Modèle de nommage : accordéon dans une page unique (pas d'onglets)", () => {
  const c = code(src("/ui/renaming/TemplateEditor.svelte"));
  it("deux <details> : le moteur inactif est replié selon useTemplate, jamais supprimé", () => {
    expect(c).toMatch(/<details class="eng" bind:open=\{tplOpen\}>/);
    expect(c).toMatch(/<details class="eng" bind:open=\{tagsOpen\}>/);
    expect(c).toMatch(/let tplOpen = \$state\(encoder\.useTemplate\)/);
    expect(c).toMatch(/let tagsOpen = \$state\(!encoder\.useTemplate\)/);
    expect(c).toMatch(/const on = encoder\.useTemplate;\s*tplOpen = on;\s*tagsOpen = !on;/);
    expect(c).not.toMatch(/<TabView|<Tabs\b/);
  });
  it("les deux moteurs restent montés : TagOrderGroups n'est plus conditionné par useTemplate", () => {
    expect(c.match(/<TagOrderGroups \/>/g)).toHaveLength(1);
    expect(c).not.toMatch(/\{#if !?encoder\.useTemplate\}<TagOrderGroups/);
    // les deux ordres d'affichage (actif d'abord) rendent les deux moteurs
    expect(c).toMatch(/\{#if encoder\.useTemplate\}\s*\{@render engineTemplate\(\)\}\s*\{@render engineTags\(\)\}\s*\{:else\}\s*\{@render engineTags\(\)\}\s*\{@render engineTemplate\(\)\}\s*\{\/if\}/);
  });
  it("AppWindow : pas de mesure JS, donc un pli / dépli ne peut pas redimensionner par un calcul", () => {
    expect(code(src("/ui/AppWindow.svelte"))).not.toMatch(/ResizeObserver|SETTLE_MS/);
  });
});

describe("Raccourcis : 5 onglets par groupe, un seul onglet « Résultats filtrés » quand le filtre est actif", () => {
  const tabIds = WINDOW_TABS["settings-shortcuts"].map((t) => t.id as string);
  const groups = [...new Set(SHORTCUT_DEFAULTS.map((d) => d.group))];
  it("chaque groupe de raccourcis va dans un onglet existant ; aucun onglet n'est vide", () => {
    for (const g of groups) expect(tabIds, g).toContain(shortcutTabOf(g));
    for (const id of tabIds) expect(groups.some((g) => shortcutTabOf(g) === id), id).toBe(true);
  });
  it("aucun raccourci perdu : un groupe inconnu tombe dans le premier onglet", () => {
    expect(shortcutTabOf("Groupe inventé")).toBe(tabIds[0]);
    expect(Object.keys(SHORTCUT_GROUP_TAB).sort()).toEqual([...groups].sort());
  });
  it("« Encodage » garde son onglet (le fondre dans « Sélection clavier » dépasse le plafond de 653 px)", () => {
    expect(shortcutTabOf("Encodage")).toBe("encoding");
    expect(shortcutTabOf("Encodage")).not.toBe(shortcutTabOf("Sélection clavier (liste de fichiers)"));
  });
  it("filtre actif : un seul onglet « Résultats filtrés », qui n'est pas un des onglets permanents", () => {
    expect(SHORTCUTS_FILTER_TAB.label).toBe("Résultats filtrés");
    expect(tabIds).not.toContain(SHORTCUTS_FILTER_TAB.id);
    const c = code(src("/ui/setting/ShortcutsTab.svelte"));
    expect(c).toMatch(/const filtering = \$derived\(terms\.length > 0\)/);
    expect(c).toMatch(/tabs=\{filtering\s*\?\s*\[\{ \.\.\.SHORTCUTS_FILTER_TAB, content: tabResults \}\]/);
  });
  it("le message « Aucun raccourci ne correspond » vit dans l'onglet des résultats", () => {
    const c = code(src("/ui/setting/ShortcutsTab.svelte"));
    const res = c.slice(c.indexOf("{#snippet tabResults()}"), c.indexOf("<section"));
    expect(res).toContain("Aucun raccourci ne correspond");
    expect(res).toContain("@render groupList(groups)");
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
