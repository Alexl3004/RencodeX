import { describe, it, expect } from "vitest";
import { autoAssignEntries, buildPresetMenuItems, presetButtonLabel } from "../presetsMenuModel";

const PRESETS = [
  { id: "fast", label: "Rapide" },
  { id: "balanced", label: "Équilibré" },
];

describe("presetButtonLabel", () => {
  it("presetButtonLabel", () => {
    // préréglage fixe : son libellé
    {
      const items = buildPresetMenuItems(PRESETS, "balanced", "none", null);
      expect(presetButtonLabel("none", items)).toBe("Équilibré");
    }
    // préréglage modifié à la main : « Personnalisé »
    {
      const items = buildPresetMenuItems(PRESETS, null, "none", null);
      expect(presetButtonLabel("none", items)).toBe("Personnalisé");
    }
    // identifiant inconnu : « Personnalisé » plutôt que « Aucune »
    {
      const items = buildPresetMenuItems(PRESETS, "disparu", "none", null);
      expect(presetButtonLabel("none", items)).toBe("Personnalisé");
    }
    // mode automatique : « Auto · Règles », aucun préréglage fixe coché
    {
      const items = buildPresetMenuItems(PRESETS, "balanced", "rules", null);
      expect(items.some((i) => i.active)).toBe(false);
      expect(presetButtonLabel("rules", items)).toBe("Auto · Règles");
    }
  });
});

describe("autoAssignEntries", () => {
  it("autoAssignEntries", () => {
    // une entrée « Automatique (Règles) », non cochée en mode fixe
    {
      const e = autoAssignEntries("none");
      expect(e.map((x) => x.label)).toEqual(["Automatique (Règles)"]);
      expect(e.some((x) => x.checked)).toBe(false);
    }
    // coche l'entrée en mode automatique
    {
      expect(autoAssignEntries("rules").find((x) => x.checked)?.mode).toBe("rules");
    }
  });
});
