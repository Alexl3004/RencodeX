// Lot 2 — après la création d'un preset (éditeur de Préréglages), il apparaît dans le sous-menu Presets, coché.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildPresetMenuItems } from "../app/presetsMenuModel";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => undefined) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => vi.fn()) }));

function stubLocalStorage() {
  const mem = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
  });
}
async function freshPrefs() {
  vi.resetModules();
  stubLocalStorage();
  return (await import("../prefs/prefs.store.svelte")).prefs;
}

beforeEach(() => vi.unstubAllGlobals());

describe("préréglage créé → sous-menu Presets", () => {
  it("apparaît en dernier (après les intégrés), avec son icône, et porte la coche + le binding", async () => {
    const prefs = await freshPrefs();
    const before = prefs.allEncodePresets();
    const created = prefs.saveEncodePreset("Mon preset")!;
    prefs.setEncodePresetIcon(created.id, "star");

    const presets = prefs.allEncodePresets();
    const items = buildPresetMenuItems(presets, prefs.activePresetId, "none", "Ctrl+P");

    expect(items).toHaveLength(before.length + 1);
    expect(items.at(-1)).toMatchObject({ id: created.id, label: "Mon preset", iconKey: "star", active: true, hint: "Ctrl+P" });
    expect(items.slice(0, -1).some((i) => i.active)).toBe(false);
  });

  it("pendant la création (réglages « Personnalisé ») aucune entrée n'est cochée", async () => {
    const prefs = await freshPrefs();
    prefs.markCustom();
    const items = buildPresetMenuItems(prefs.allEncodePresets(), prefs.activePresetId, "none", "Ctrl+P");
    expect(items.some((i) => i.active)).toBe(false);
  });
});
