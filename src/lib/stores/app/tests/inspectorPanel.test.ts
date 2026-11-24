import { describe, expect, it } from "vitest";
import { inspectorPanelShown, INSPECTOR_MIN_WIDTH } from "../inspectorPanel.svelte";

describe("inspectorPanelShown", () => {
  it("affiché si l'utilisateur ne l'a pas replié et que la fenêtre est assez large", () => {
    expect(inspectorPanelShown(false, INSPECTOR_MIN_WIDTH)).toBe(true);
  });
  it("replié par l'utilisateur : masqué quelle que soit la largeur", () => {
    expect(inspectorPanelShown(true, 2560)).toBe(false);
  });
  it("fenêtre étroite : replié d'office sans changer le choix enregistré", () => {
    expect(inspectorPanelShown(false, INSPECTOR_MIN_WIDTH - 1)).toBe(false);
  });
});
