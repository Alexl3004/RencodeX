import { describe, it, expect } from "vitest";
import { autoAssignEntries, buildAutoAssignMenu, buildPresetMenuItems, presetButtonLabel } from "../presetsMenuModel";

const PRESETS = [
  { id: "fast", label: "Rapide" },
  { id: "balanced", label: "Équilibré" },
];

describe("buildPresetMenuItems", () => {
  it("coche le préréglage global, quel que soit le mode", () => {
    const items = buildPresetMenuItems(PRESETS, "balanced", "Ctrl+P");
    expect(items.find((i) => i.active)?.id).toBe("balanced");
    expect(items.find((i) => i.active)?.hint).toBe("Ctrl+P");
  });
  it("ajoute la ligne « Réglages modifiés » quand aucun préréglage n'est actif ou que l'id a disparu", () => {
    for (const id of [null, "disparu"]) {
      const items = buildPresetMenuItems(PRESETS, id, null);
      expect(items[0]).toMatchObject({ label: "Réglages modifiés", active: true, readOnly: true });
      expect(items.filter((i) => i.active)).toHaveLength(1);
    }
  });
});

describe("presetButtonLabel", () => {
  it("un seul préréglage : le préréglage global (ou « Réglages modifiés »)", () => {
    expect(presetButtonLabel("none", buildPresetMenuItems(PRESETS, "balanced", null))).toBe("Équilibré");
    expect(presetButtonLabel("none", buildPresetMenuItems(PRESETS, null, null))).toBe("Réglages modifiés");
  });
  it("selon des règles : « Règles · sinon » suivi du préréglage de « Sinon », par défaut le global", () => {
    const items = buildPresetMenuItems(PRESETS, "balanced", null);
    expect(presetButtonLabel("rules", items)).toBe("Règles · sinon Équilibré");
    expect(presetButtonLabel("rules", items, "Rapide")).toBe("Règles · sinon Rapide");
  });
});

describe("modes d'attribution", () => {
  it("les deux modes, mêmes libellés partout, le courant coché", () => {
    const e = autoAssignEntries("rules");
    expect(e.map((x) => x.label)).toEqual(["Un seul préréglage", "Selon des règles"]);
    expect(e.find((x) => x.checked)?.mode).toBe("rules");
    expect(autoAssignEntries("none").find((x) => x.checked)?.mode).toBe("none");
  });
  it("« Configurer les règles… » est toujours proposé et vise la liste de règles", () => {
    expect(buildAutoAssignMenu("none").configure).toEqual({ label: "Configurer les règles…", anchor: "Règles · par priorité" });
  });
});
