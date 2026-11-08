import { describe, it, expect } from "vitest";
import { autoAssignEntries, buildPresetMenuItems, presetButtonLabel } from "../presetsMenuModel";

const PRESETS = [
  { id: "fast", label: "Rapide" },
  { id: "balanced", label: "Équilibré" },
];

describe("presetButtonLabel", () => {
  it("préréglage fixe : son libellé", () => {
    const items = buildPresetMenuItems(PRESETS, "balanced", "none", null);
    expect(presetButtonLabel("none", items)).toBe("Équilibré");
  });
  it("préréglage modifié à la main : « Personnalisé »", () => {
    const items = buildPresetMenuItems(PRESETS, null, "none", null);
    expect(presetButtonLabel("none", items)).toBe("Personnalisé");
  });
  it("identifiant inconnu : « Personnalisé » plutôt que « Aucune »", () => {
    const items = buildPresetMenuItems(PRESETS, "disparu", "none", null);
    expect(presetButtonLabel("none", items)).toBe("Personnalisé");
  });
  it("mode automatique : « Auto · Profils » / « Auto · Règles »", () => {
    const items = buildPresetMenuItems(PRESETS, "balanced", "profiles", null);
    expect(presetButtonLabel("profiles", items)).toBe("Auto · Profils");
    expect(presetButtonLabel("rules", items)).toBe("Auto · Règles");
  });
});

describe("autoAssignEntries", () => {
  it("deux entrées « Automatique (…) », aucune cochée en mode fixe", () => {
    const e = autoAssignEntries("none");
    expect(e.map((x) => x.label)).toEqual(["Automatique (Profils)", "Automatique (Règles)"]);
    expect(e.some((x) => x.checked)).toBe(false);
  });
  it("coche l'entrée du mode courant", () => {
    expect(autoAssignEntries("rules").find((x) => x.checked)?.mode).toBe("rules");
    expect(autoAssignEntries("profiles").find((x) => x.checked)?.mode).toBe("profiles");
  });
});
