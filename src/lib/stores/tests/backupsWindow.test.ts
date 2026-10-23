// Lot 1 — Sauvegardes sorties de Transfert : fenêtre `settings-backups`, relais de restauration, index.
import { beforeEach, describe, expect, it } from "vitest";
import { MENUS, WINDOWS_CONTENT, WINDOW_IDS, WINDOW_META, SETTINGS_WINDOW_IDS } from "../app/windowsModel";
import { buildNavEntries } from "../app/paletteModel";
import { SETTINGS_INDEX, searchEntries } from "../prefs/settingsIndex";
import { setImportHandoff, takeImportHandoff } from "../app/importHandoff";
import { WINDOW_TABS } from "../../ui/windowTabs";
import { windows } from "../app/windows.svelte";
import { restoreBackupIntoTransfer } from "../../actions/restoreBackup";

const raw = import.meta.glob<string>(["/src/ui/**/*.svelte", "!/src/**/tests/**"], { query: "?raw", import: "default", eager: true });
const code = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const src = (suffix: string) => code(raw[Object.keys(raw).find((p) => p.endsWith(suffix))!]);

describe("settings-backups : enregistrement", () => {
  it("id, titre, contenu, groupe Paramètres", () => {
    expect(WINDOW_IDS).toContain("settings-backups");
    expect(SETTINGS_WINDOW_IDS).toContain("settings-backups");
    expect(WINDOW_META["settings-backups"].title).toBe("Paramètres › Sauvegardes");
    expect(WINDOWS_CONTENT["settings-backups"]).toBe("SettingsBackupsWindow");
  });

  it("MenuBar : entrée « Sauvegardes » dans Paramètres, juste après Transfert", () => {
    const entries = MENUS.find((m) => m.id === "settings")!.entries.map((e: any) => e.label);
    expect(entries.indexOf("Sauvegardes")).toBe(entries.indexOf("Export et import") + 1);
  });

  it("palette Ctrl+K : l'entrée de fenêtre et les lignes ancrées existent", () => {
    const nav = buildNavEntries().filter((e) => e.target.id === "settings-backups");
    expect(nav.length).toBeGreaterThan(1);
    const rows = SETTINGS_INDEX.filter((e) => e.window === "settings-backups");
    expect(rows.map((r) => r.label)).toEqual(["Sauvegarde automatique", "Fréquence", "Sauvegarder maintenant", "Sauvegardes disponibles"]);
    expect(searchEntries("restaurer", rows, 8).length).toBeGreaterThan(0);
  });

  it("les lignes d'index Transfert ne parlent plus de sauvegarde ; plus d'onglet Sauvegardes dans Transfert", () => {
    expect(WINDOW_TABS["settings-transfer"].map((t) => t.id)).toEqual(["export", "import"]);
    expect(src("/setting/ConfigTransfer.svelte")).not.toContain("BackupsPanel");
  });

  it("la fenêtre monte BackupsPanel et n'ouvre aucune autre fenêtre elle-même", () => {
    const c = src("/windows/SettingsBackupsWindow.svelte");
    expect(c).toContain("<BackupsPanel");
    expect(c).not.toMatch(/windows\.open\(/);
  });
});

describe("relais de restauration (importHandoff)", () => {
  beforeEach(() => { takeImportHandoff(); windows.close(); });

  it("une valeur, reprise une seule fois", () => {
    expect(takeImportHandoff()).toBeNull();
    setImportHandoff('{"a":1}');
    expect(takeImportHandoff()).toBe('{"a":1}');
    expect(takeImportHandoff()).toBeNull();
  });

  it("Restaurer : ferme Sauvegardes, ouvre Transfert, le JSON attend l'onglet Importer", async () => {
    await windows.open({ id: "settings-backups" });
    expect(await restoreBackupIntoTransfer("{}")).toBe(true);
    expect(windows.current?.id).toBe("settings-transfer");
    expect(takeImportHandoff()).toBe("{}");
  });

  it("ouverture refusée (autre fenêtre ouverte) : relais vidé, pas d'import fantôme", async () => {
    await windows.open({ id: "settings-ffmpeg" });
    expect(await restoreBackupIntoTransfer("{}")).toBe(false);
    expect(takeImportHandoff()).toBeNull();
  });
});
