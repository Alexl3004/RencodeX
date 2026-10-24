// Lot 2 — Encodage › Presets › Créer un preset… : ouvre la fenêtre de l'éditeur (distincte de la liste) en création.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openPresetCreator, type WindowsPort } from "../app/presetsCreate";
import { presetsEditorRequest, requestEditPreset, requestNewPreset, requestPresetsEditor } from "../app/presetsEditor.svelte";
import { windows } from "../app/windows.svelte";
import { tour } from "../app/tour.svelte";
import type { WindowId } from "../app/windowsModel";

const raw = import.meta.glob<string>(["/src/**/*.{ts,svelte}", "!/src/**/tests/**"], { query: "?raw", import: "default", eager: true });
const src = (suffix: string): string => {
  const k = Object.keys(raw).find((p) => p.endsWith(suffix));
  expect(k, `${suffix} introuvable`).toBeDefined();
  return raw[k!];
};
const code = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

beforeEach(() => {
  windows.close();
  tour.close();
  presetsEditorRequest.pending = false;
  presetsEditorRequest.create = false;
  presetsEditorRequest.editId = null;
});

/** Faux store de fenêtres : trace les appels, refus configurables. */
function fakeWindows(current: WindowId | null, o: { closeOk?: boolean; openOk?: boolean } = {}) {
  const calls: string[] = [];
  const port: WindowsPort = {
    current: current ? { id: current } : null,
    requestClose: vi.fn(async () => { calls.push("close"); return o.closeOk ?? true; }),
    open: vi.fn(async (r) => { calls.push(`open:${r.id}`); return o.openOk ?? true; }),
  };
  return { port, calls };
}

describe("openPresetCreator — enchaînement", () => {
  it("aucune fenêtre ouverte : ouvre l'éditeur puis demande la création", async () => {
    const { port, calls } = fakeWindows(null);
    const req = vi.fn(() => calls.push("flag"));
    await expect(openPresetCreator(port, req)).resolves.toBe(true);
    expect(calls).toEqual(["open:encoding-preset-editor", "flag"]);
  });

  it("un autre outil est ouvert : requestClose, puis ouverture, puis création", async () => {
    const { port, calls } = fakeWindows("settings-ffmpeg");
    const req = vi.fn(() => calls.push("flag"));
    await expect(openPresetCreator(port, req)).resolves.toBe(true);
    expect(calls).toEqual(["close", "open:encoding-preset-editor", "flag"]);
  });

  it("la garde de l'autre outil refuse la fermeture : rien ne s'ouvre, aucun drapeau", async () => {
    const { port, calls } = fakeWindows("settings-discord", { closeOk: false });
    const req = vi.fn();
    await expect(openPresetCreator(port, req)).resolves.toBe(false);
    expect(calls).toEqual(["close"]);
    expect(req).not.toHaveBeenCalled();
  });

  it("éditeur déjà affiché : pas de fermeture (pas de remontage), création demandée", async () => {
    const { port, calls } = fakeWindows("encoding-preset-editor");
    const req = vi.fn(() => calls.push("flag"));
    await expect(openPresetCreator(port, req)).resolves.toBe(true);
    expect(calls).toEqual(["open:encoding-preset-editor", "flag"]);
  });

  it("ouverture refusée : aucun drapeau qui traînerait jusqu'à la prochaine ouverture", async () => {
    const { port } = fakeWindows(null, { openOk: false });
    const req = vi.fn();
    await expect(openPresetCreator(port, req)).resolves.toBe(false);
    expect(req).not.toHaveBeenCalled();
  });
});

describe("avec le vrai store des fenêtres", () => {
  it("depuis la LISTE des presets : elle est fermée, l'éditeur s'ouvre (deux fenêtres distinctes)", async () => {
    await windows.open({ id: "encoding-presets" });
    await expect(openPresetCreator(windows, requestNewPreset)).resolves.toBe(true);
    expect(windows.current?.id).toBe("encoding-preset-editor");
    expect(windows.isOpen("encoding-presets")).toBe(false);
  });

  it("depuis un autre outil : il est fermé, l'éditeur s'ouvre, la création est demandée", async () => {
    await windows.open({ id: "encoding-audio" });
    await expect(openPresetCreator(windows, requestNewPreset)).resolves.toBe(true);
    expect(windows.current?.id).toBe("encoding-preset-editor");
    expect(presetsEditorRequest).toMatchObject({ pending: true, create: true });
  });

  it("depuis l'accueil : l'éditeur s'ouvre en création", async () => {
    await openPresetCreator(windows, requestNewPreset);
    expect(windows.current?.id).toBe("encoding-preset-editor");
    expect(presetsEditorRequest).toMatchObject({ pending: true, create: true });
  });

  it("éditeur déjà ouvert : il reste ouvert et reçoit la demande", async () => {
    await windows.open({ id: "encoding-preset-editor" });
    const seq = windows.seq;
    await openPresetCreator(windows, requestNewPreset);
    expect(windows.seq).toBe(seq);
    expect(presetsEditorRequest.create).toBe(true);
  });
});

describe("presetsEditorRequest — création ≠ édition du preset courant", () => {
  it("requestEditPreset : modification du preset visé, sans création", () => {
    requestEditPreset("quality");
    expect(presetsEditorRequest).toMatchObject({ pending: true, create: false, editId: "quality" });
    requestNewPreset();
    expect(presetsEditorRequest).toMatchObject({ create: true, editId: null });
  });

  it("requestNewPreset : création forcée ; requestPresetsEditor la retire", () => {
    requestNewPreset();
    expect(presetsEditorRequest).toMatchObject({ pending: true, create: true });
    requestPresetsEditor();
    expect(presetsEditorRequest).toMatchObject({ pending: true, create: false });
  });

  it("une ligne d'éditeur (ancre) ne demande pas la création", async () => {
    await windows.open({ id: "encoding-preset-editor", anchor: "Format de sortie", editor: true });
    expect(presetsEditorRequest).toMatchObject({ pending: true, create: false });
  });
});

describe("câblage (sources)", () => {
  const bar = code(src("/ui/MenuBar.svelte"));
  const tab = code(src("/ui/encoding/PresetsTab.svelte"));

  it("MenuBar : « Créer un preset… » (icône Plus) entre la liste et « Liste des presets… », séparés", () => {
    expect(bar).toMatch(/import \{[^}]*\bPlus\b[^}]*\} from "@lucide\/svelte"/);
    const iList = bar.indexOf("{#each presetItems");
    const iCreate = bar.indexOf("Créer un preset…");
    const iEntries = bar.indexOf("{#each presetsSubEntries");
    expect(iList).toBeGreaterThan(-1);
    expect(iList).toBeLessThan(iCreate);
    expect(iCreate).toBeLessThan(iEntries);
    expect(bar).toMatch(/<\/MenuItem>\s*<MenuSeparator \/>\s*\{#each presetsSubEntries/);
    expect(bar).toMatch(/\{\/each\}\s*<MenuSeparator \/>\s*<MenuItem[^>]*onclick=\{createPreset\}/);
  });

  it("MenuBar : le clic passe par openPresetCreator (store des fenêtres + requestNewPreset), menu fermé", () => {
    const fn = bar.match(/function createPreset\(\)\s*\{[\s\S]*?\n  \}/)?.[0] ?? "";
    expect(fn).toContain("openMenu = null");
    expect(fn).toContain("openPresetCreator(windows, requestNewPreset)");
  });

  it("PresetsTab : la demande « create » ouvre l'éditeur vierge, sans dépendre de activePresetId", () => {
    const eff = tab.match(/\$effect\(\(\) => \{\s*if \(!presetsEditorRequest\.pending\)[\s\S]*?\n  \}\);/)?.[0] ?? "";
    expect(eff).toContain("presetsEditorRequest.create");
    expect(eff).toMatch(/if \(create\) startNew\(\)/);
    expect(eff).not.toContain("activePresetId");
  });

  it("la liste des presets n'embarque ni éditeur ni attribution automatique : « Créer » / « Modifier » ouvrent la fenêtre de l'éditeur", () => {
    const win = code(src("/ui/windows/EncodingPresetsWindow.svelte"));
    expect(win).toContain("<PresetsList");
    expect(win).not.toMatch(/PresetsTab|AutoAssignment/);
    expect(win).toContain("openPresetEditor(windows, requestNewPreset)");
    expect(win).toContain("requestEditPreset(p.id)");
  });

  it("lot 1 intact : « Liste des presets… » et la liste ne sont pas modifiées", () => {
    expect(bar).toContain("{#each presetsSubEntries as entry (entry.windowId)}");
    expect(bar).toContain("{#each presetItems as p (p.id)}");
  });
});
