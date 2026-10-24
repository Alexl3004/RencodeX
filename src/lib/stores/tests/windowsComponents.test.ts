// Refactor nav (2/3) — un composant par fenêtre, plus de barre latérale interne.
// Sources lues en texte brut (les .svelte ne se chargent pas sous Vitest : `ldrs` enregistre des éléments personnalisés).
import { describe, expect, it } from "vitest";
import { WINDOWS_CONTENT, WINDOW_IDS, isOverlayWindow, type WindowId } from "../app/windowsModel";

const raw = import.meta.glob<string>(["/src/**/*.{ts,svelte}", "!/src/**/tests/**"], { query: "?raw", import: "default", eager: true });
const paths = Object.keys(raw);
const find = (suffix: string): string[] => paths.filter((p) => p.endsWith(suffix));
const src = (suffix: string): string => {
  const k = find(suffix);
  expect(k.length, `${suffix} : exactement un fichier`).toBe(1);
  return raw[k[0]];
};
// Sans commentaires HTML / bloc / ligne : on teste le code, pas la documentation.
const code = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const pascal = (id: string) => id.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join("");
/** Wrapper attendu pour un id : `encoding-audio` → `EncodingAudioWindow`. */
const wrapperOf = (id: WindowId) => `${pascal(id)}Window`;

/** Ids rendus par un wrapper (tous sauf Logs = LogConsole inchangé et la visite = recouvrement). */
const WRAPPED = WINDOW_IDS.filter((id) => id !== "logs" && !isOverlayWindow(id));

/** Section(s) rendue(s) par chaque wrapper, selon la spec du lot 2/3 (nom du composant → fichier sous src/ui). */
const SECTIONS: Record<string, Record<string, string>> = {
  "encoding-presets": { PresetsList: "encoding/PresetsList" },
  "encoding-preset-editor": { PresetsTab: "encoding/PresetsTab" },
  "encoding-auto-assign": { AutoAssignment: "encoding/AutoAssignment" },
  "encoding-audio": { AudioTab: "encoding/AudioTab" },
  "encoding-verify": { VerifyTab: "encoding/VerifyTab" },
  "renaming-template": { TemplateEditor: "renaming/TemplateEditor" },
  "renaming-langtags": { LangTagsTab: "renaming/LangTagsTab" },
  // « Format » et « Team » : un seul composant (le groupe « Team » est DANS FormatTab) — voir test dédié.
  "renaming-format-team": { FormatTab: "renaming/FormatTab" },
  "renaming-exclusions": { GroupsTab: "renaming/GroupsTab" },
  "renaming-preview": { PreviewTab: "renaming/PreviewTab" },
  "stats-encoding": { EncodageTab: "dashboard/EncodageTab" },
  "stats-extraction": { ExtractionTab: "dashboard/ExtractionTab" },
  "stats-history": { HistoryTab: "dashboard/HistoryTab" },
  "stats-files": { FilesTab: "dashboard/FilesTab" },
  "settings-appearance": { AppearanceTab: "setting/AppearanceTab" },
  "settings-notifications": { NotificationsTab: "setting/NotificationsTab" },
  "settings-ffmpeg": { FfmpegTab: "setting/FfmpegTab" },
  "settings-paths": { PathsTab: "setting/PathsTab", OutputExistsGroup: "setting/OutputExistsGroup" },
  "settings-shortcuts": { ShortcutsTab: "setting/ShortcutsTab" },
  "settings-discord": { BotTab: "setting/BotTab", DiscordTab: "setting/DiscordTab" },
  "settings-transfer": { ConfigTransfer: "setting/ConfigTransfer" },
  "settings-backups": { BackupsPanel: "setting/BackupsPanel" },
  "help-about": { AboutTab: "setting/AboutTab" },
  "help-changelog": { Changelog: "setting/Changelog" },
};

/** Fichiers sous src/ui/windows/ qui sont des wrappers de fenêtre (…Window.svelte). */
const wrapperFiles = paths.filter((p) => /\/ui\/windows\/[A-Za-z]+Window\.svelte$/.test(p));
/** Aides partagées de la couche fenêtres (pas des wrappers) : cadre, pied, recherche locale, filtres Statistiques. */
const HELPERS = ["/ui/windows/WindowBody.svelte", "/ui/windows/SaveBar.svelte", "/ui/dashboard/parts/StatsFrame.svelte"];

describe("chaque WindowId correspond à exactement un wrapper", () => {
  it("le tableau SECTIONS couvre tous les ids, sauf Logs et la visite", () => {
    expect(Object.keys(SECTIONS).sort()).toEqual([...WRAPPED].sort());
  });

  it.each(WRAPPED)("%s → son wrapper existe, en un seul exemplaire, sous le nom attendu", (id) => {
    const key = WINDOWS_CONTENT[id];
    expect(key).toBe(wrapperOf(id));
    expect(find(`/ui/windows/${key}.svelte`)).toHaveLength(1);
  });

  it("aucune clé partagée entre deux ids (relation 1 ↔ 1)", () => {
    const keys = WINDOW_IDS.map((id) => WINDOWS_CONTENT[id]);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("aucun wrapper orphelin ni en trop : les fichiers …Window.svelte = les clés de WINDOWS_CONTENT (hors Logs / visite)", () => {
    const files = wrapperFiles.map((p) => p.replace(/^.*\/windows\//, "").replace(/\.svelte$/, "")).sort();
    expect(files).toEqual(WRAPPED.map(wrapperOf).sort());
  });

  it("Logs garde LogConsole (inchangé) et la visite guidée reste un recouvrement, sans wrapper", () => {
    expect(WINDOWS_CONTENT.logs).toBe("LogConsole");
    expect(find("/ui/Log/LogConsole.svelte")).toHaveLength(1);
    expect(WINDOWS_CONTENT["help-tour"]).toBe("tour");
    expect(isOverlayWindow("help-tour")).toBe(true);
    expect(find("/ui/windows/HelpTourWindow.svelte")).toHaveLength(0);
  });

  it("AppWindow importe et enregistre chaque wrapper (COMPONENTS), et résout via WINDOWS_CONTENT", () => {
    const app = code(src("/ui/AppWindow.svelte"));
    for (const id of WRAPPED) {
      const k = wrapperOf(id);
      expect(app, `import ${k}`).toContain(`import ${k} from "#components/windows/${k}.svelte"`);
      expect(app, `${k} dans COMPONENTS`).toMatch(new RegExp(`COMPONENTS[^=]*=\\s*\\{[^}]*\\b${k}\\b`));
    }
    expect(app).toContain("WINDOWS_CONTENT[id]");
  });
});

describe("chaque wrapper rend UNE section (et rien d'autre)", () => {
  it.each(WRAPPED)("%s : importe et affiche exactement les composants de sa section", (id) => {
    const c = code(src(`/ui/windows/${wrapperOf(id)}.svelte`));
    const expected = SECTIONS[id];
    // Imports de composants de section (encoding/, renaming/, dashboard/ hors parts/, setting/).
    const imported = [...c.matchAll(/import (\w+) from "#components\/((?:encoding|renaming|dashboard|setting)\/\w+)\.svelte"/g)]
      .map((m) => [m[1], m[2]] as const);
    expect(Object.fromEntries(imported), id).toEqual(expected);
    for (const name of Object.keys(expected)) expect(c, `${id} : <${name} /> rendu`).toMatch(new RegExp(`<${name}[\\s/>]`));
  });

  it("Encodage › Règles audio = Audio seul (ni Préréglages ni Vérification)", () => {
    const c = code(src("/ui/windows/EncodingAudioWindow.svelte"));
    expect(c).toMatch(/<AudioTab\s*\/>/);
    expect(c).not.toMatch(/PresetsTab|VerifyTab/);
  });

  it("Nommage › Format, qualité et team = FormatTab, qui contient déjà le groupe « Team » (aucun TeamTab, aucune fusion)", () => {
    const w = code(src("/ui/windows/RenamingFormatTeamWindow.svelte"));
    expect(w).toMatch(/<FormatTab[\s/]/);
    expect(w).not.toMatch(/PreviewTab|GroupsTab|TemplateEditor|LangTagsTab/);
    expect(find("/TeamTab.svelte")).toHaveLength(0);
    expect(code(src("/ui/renaming/FormatTab.svelte"))).toMatch(/title="Team"/);
    expect(w).toMatch(/team=\{encoder\.team\}/);
  });

  it("le Journal des modifications n'est plus dans « À propos » (une section par fenêtre)", () => {
    expect(code(src("/ui/setting/AboutTab.svelte"))).not.toMatch(/changelog|Journal des modifications/);
    expect(code(src("/ui/setting/Changelog.svelte"))).toMatch(/Journal des modifications/);
  });

  it("Paramètres › Dossiers et chemins : le composant « Chemins » s'appelle PathsTab (plus de PresetsTab dans setting/)", () => {
    expect(find("/ui/setting/PathsTab.svelte")).toHaveLength(1);
    expect(find("/ui/setting/PresetsTab.svelte")).toHaveLength(0);
    expect(find("/ui/encoding/PresetsTab.svelte")).toHaveLength(1);
  });
});

describe("aucun wrapper ne rend de sidebar ni de navigation maison", () => {
  const FILES = [...wrapperFiles, ...HELPERS.flatMap((h) => find(h))];
  const FORBIDDEN =
    /<aside|class="sidebar|sidebarCollapsed|SidebarToggle|sidebar\.svelte|nav-item|nav-group-label|activeSection|activeTab|SettingsSearch|navMemory\.(encoding|renaming|dashboard|settings)\b|SECTION_TAB/;

  it("la couche fenêtres existe (24 wrappers + 3 aides)", () => {
    expect(wrapperFiles).toHaveLength(24);
    expect(FILES).toHaveLength(27);
  });

  it.each(FILES.map((p) => p.replace(/^.*\/src/, "")))("%s : ni barre latérale, ni navigation maison, ni ancien SettingsSearch", (p) => {
    const full = paths.find((x) => x.endsWith(p))!;
    expect(code(raw[full])).not.toMatch(FORBIDDEN);
  });

  it("aucun wrapper n'ouvre ni ne remplace de fenêtre dans une fenêtre (pas de windows.open, pas d'import d'AppWindow / d'un autre wrapper)", () => {
    for (const p of wrapperFiles) {
      const c = code(raw[p]);
      expect(c, p).not.toMatch(/windows\.open\(|AppWindow|requestClose\(/);
      expect(c, p).not.toMatch(/from "\.\/\w+Window\.svelte"/);
    }
  });

  it("aucun wrapper n'a de <nav> ni de rôle tab écrit à la main : les onglets passent par base/Tabs (Discord) ou base/TabView (composants de section)", () => {
    for (const p of wrapperFiles) expect(code(raw[p]), p).not.toMatch(/<nav\b|role="tablist"|role="tab"/);
    const withTabs = wrapperFiles.filter((p) => /<Tabs\b/.test(code(raw[p]))).map((p) => p.replace(/^.*\//, ""));
    expect(withTabs).toEqual(["SettingsDiscordWindow.svelte"]);
  });

  it("Discord : deux vues (Connexion / Notifications, contrat `sub` du lot 1/3) rendues par <Tabs>, pas de boutons maison", () => {
    const d = code(src("/ui/windows/SettingsDiscordWindow.svelte"));
    expect(d).toMatch(/<Tabs\b/);
    expect(d).not.toMatch(/<button\b|discord-subtab/);
    const t = code(src("/lib/ui/windowTabs.ts"));
    const m = t.slice(t.indexOf("DISCORD_TABS"));
    expect([...m.matchAll(/\{ id: "(\w+)", label:/g)].map((x) => x[1])).toEqual(["bot", "notifs"]);
  });

  it("chaque wrapper passe par WindowBody ou StatsFrame (un conteneur défilant, avec data-anchor-root)", () => {
    for (const p of wrapperFiles) expect(code(raw[p]), p).toMatch(/<(WindowBody|StatsFrame)[\s>]/);
    expect(code(src("/ui/windows/WindowBody.svelte"))).toContain("data-anchor-root");
  });
});

describe("windowsModel ne référence plus aucune coquille supprimée", () => {
  const SHELLS = ["EncodingSettings", "RenamingSettings", "Dashboard", "Settings"];

  it("WINDOWS_CONTENT : aucune valeur n'est une coquille (ni AboutTab, partagé par deux fenêtres avant le 2/3)", () => {
    for (const id of WINDOW_IDS) {
      expect(SHELLS, id).not.toContain(WINDOWS_CONTENT[id]);
      expect(WINDOWS_CONTENT[id], id).not.toBe("AboutTab");
    }
  });

  it("le code de windowsModel.ts ne nomme aucune coquille", () => {
    const c = code(src("/lib/stores/app/windowsModel.ts"));
    expect(c).not.toMatch(/EncodingSettings|RenamingSettings|"Dashboard"|"Settings"|"AboutTab"/);
  });

  it("les quatre fichiers coquilles n'existent plus et plus aucun import ne les vise", () => {
    for (const f of ["encoding/EncodingSettings", "renaming/RenamingSettings", "dashboard/Dashboard", "setting/Settings"]) {
      expect(find(`/ui/${f}.svelte`), f).toHaveLength(0);
    }
    const importing = paths.filter((p) => /EncodingSettings\.svelte|RenamingSettings\.svelte|dashboard\/Dashboard\.svelte|setting\/Settings\.svelte/.test(code(raw[p])));
    expect(importing).toEqual([]);
  });
});

describe("composants partagés : rien de cassé, orphelins connus", () => {
  /** Fichiers qui importent `name` (basename, sans extension) — hors tests. */
  const importers = (name: string): string[] =>
    paths.filter((p) => new RegExp(`from "[^"]*/${name}(\\.svelte)?"`).test(code(raw[p]))).map((p) => p.replace(/^.*\/src/, ""));

  it("SidebarToggle et le store sidebar vivent encore : LogConsole (inchangé) est leur seul consommateur interactif", () => {
    expect(importers("SidebarToggle")).toEqual(["/ui/Log/LogConsole.svelte"]);
    expect(importers("sidebar.svelte").sort()).toEqual([
      "/lib/stores/prefs/backup.ts", "/lib/stores/prefs/resetApp.ts", "/ui/Log/LogConsole.svelte", "/ui/SidebarToggle.svelte", "/ui/setting/ConfigTransfer.svelte",
    ]);
  });

  it("AppearanceNavGroup n'existe plus (déjà supprimé au 1/3) et rien ne l'importe", () => {
    expect(find("/AppearanceNavGroup.svelte")).toHaveLength(0);
    expect(paths.filter((p) => /AppearanceNavGroup/.test(code(raw[p])))).toEqual([]);
  });

  it("SettingsSearch et WindowSearch n'existent plus : plus de recherche locale (Ctrl+K reste la seule entrée)", () => {
    expect(find("/ui/setting/SettingsSearch.svelte")).toHaveLength(0);
    expect(find("/ui/windows/WindowSearch.svelte")).toHaveLength(0);
    expect(paths.filter((p) => /SettingsSearch|WindowSearch/.test(code(raw[p])))).toEqual([]);
  });

  it("tout composant .svelte de src/ui est importé quelque part, sauf les orphelins connus et assumés", () => {
    // Lot 3 (liste compacte) : la vue liste ne montre plus l'attribution automatique ni l'ancien comparateur en carte.
    // AutoAssignment est de nouveau affiché (lot 4) : vue « Attribution automatique » de Préréglages.
    const KNOWN_ORPHANS = new Set<string>(["/ui/encoding/PresetCompare.svelte"]);
    const ENTRY = new Set(["/routes/+layout.svelte", "/routes/+page.svelte"]);
    const orphans = paths
      .filter((p) => p.endsWith(".svelte"))
      .map((p) => p.replace(/^.*\/src/, ""))
      .filter((p) => !ENTRY.has(p))
      .filter((p) => importers(p.replace(/^.*\//, "").replace(/\.svelte$/, "")).length === 0)
      .filter((p) => !KNOWN_ORPHANS.has(p));
    expect(orphans).toEqual([]);
  });
});
