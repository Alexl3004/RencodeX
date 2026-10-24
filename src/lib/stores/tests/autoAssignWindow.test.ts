// « Attribution automatique… » : ouvre directement SES réglages (fenêtre dédiée), sans modale intermédiaire,
// sans la liste des presets et sans bouton « Liste des presets » de retour.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AUTO_ASSIGN_WINDOW, openPresetsSection, type WindowsPort } from "../app/presetsCreate";
import { AUTO_ASSIGN_ANCHORS, AUTO_ASSIGN_LABEL } from "../app/presetsMenuModel";
import { MENUS, submenuEntries, topEntries } from "../app/windowsModel";
import { windows } from "../app/windows.svelte";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => undefined) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => vi.fn()) }));

const raw = import.meta.glob<string>(["/src/**/*.{ts,svelte}", "!/src/**/tests/**"], { query: "?raw", import: "default", eager: true });
const src = (suffix: string): string => raw[Object.keys(raw).find((p) => p.endsWith(suffix))!];
const code = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

beforeEach(() => windows.close());

describe("Entrée de menu « Attribution automatique… »", () => {
  const encoding = MENUS.find((m) => m.id === "encoding")!;
  const bar = code(src("/ui/MenuBar.svelte"));

  it("fenêtre dédiée, hors du sous-menu Presets et des entrées génériques", () => {
    expect(submenuEntries(encoding, "presets").map((e) => e.windowId)).toEqual(["encoding-presets"]);
    expect(topEntries(encoding)[0].windowId).toBe("encoding-audio");
    expect(encoding.entries.some((e) => e.windowId === AUTO_ASSIGN_WINDOW)).toBe(true);
    expect(bar).toContain('sub="auto-assign"'); // sous-menu de bascule rapide conservé
  });

  it("sous-menu de 1er niveau à la place du simple bouton (plus de modale) : après Presets ▸, avant les entrées suivantes, icône Sparkles", () => {
    expect(bar).not.toMatch(/autoAssignUi|AutoAssignmentModal/);
    const iPresets = bar.indexOf('sub="presets"');
    const iEntry = bar.indexOf('<MenuItem sub="auto-assign"');
    const iTop = bar.indexOf("{#each topEntries(def)");
    expect(iPresets).toBeLessThan(iEntry);
    expect(iEntry).toBeLessThan(iTop);
    const entry = bar.slice(iEntry, bar.indexOf("</MenuItem>", iEntry));
    expect(entry).toContain("<Sparkles");
    expect(entry).toContain("{AUTO_ASSIGN_LABEL}");
    expect(entry).toContain("<ChevronRight");
  });
});

describe("Fenêtre « Attribution automatique »", () => {
  it("openPresetsSection sans ancre : ouvre encoding-auto-assign", async () => {
    const p: WindowsPort = { current: null, requestClose: vi.fn(async () => true), open: vi.fn(async () => true) };
    expect(await openPresetsSection(p)).toBe(true);
    expect(p.open).toHaveBeenCalledWith({ id: "encoding-auto-assign" });
  });

  it("avec le vrai store : « Configurer… » ouvre la fenêtre sur la section du mode", async () => {
    await openPresetsSection(windows, AUTO_ASSIGN_ANCHORS.rules);
    expect(windows.current).toMatchObject({ id: "encoding-auto-assign", anchor: "Règles selon la source" });
  });

  it("la fenêtre n'affiche QUE l'attribution : ni liste, ni éditeur, ni bouton de retour", () => {
    const w = code(src("/ui/windows/EncodingAutoAssignWindow.svelte"));
    expect(w).toContain("<AutoAssignment />");
    expect(w).not.toMatch(/PresetsList|PresetsTab|ArrowLeft|Liste des presets/);
    const t = code(src("/ui/encoding/PresetsTab.svelte"));
    expect(t).not.toMatch(/AutoAssignment|autoOpen|ArrowLeft|Liste des presets/);
  });

  it("libellé du menu = libellé de la section", () => {
    expect(AUTO_ASSIGN_LABEL).toBe("Attribution automatique");
  });
});
