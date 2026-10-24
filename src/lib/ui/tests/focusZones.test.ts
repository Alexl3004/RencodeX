import { describe, it, expect } from "vitest";
import { cycleIndex, isEditableTarget, nextZone } from "#lib/ui/focusZones";

describe("focusZones", () => {
  it("F6 : table → inspecteur → barre d'outils → table", () => {
    expect(nextZone("table", false)).toBe("inspector");
    expect(nextZone("inspector", false)).toBe("toolbar");
    expect(nextZone("toolbar", false)).toBe("table");
  });
  it("Maj+F6 : sens inverse", () => {
    expect(nextZone("table", true)).toBe("toolbar");
    expect(nextZone("inspector", true)).toBe("table");
  });
  it("hors zone : entre par la table (ou la barre en inverse)", () => {
    expect(nextZone(null, false)).toBe("table");
    expect(nextZone(null, true)).toBe("toolbar");
  });
  it("cycleIndex", () => {
    expect(cycleIndex(5, 1, 6)).toBe(0);
    expect(cycleIndex(0, -1, 6)).toBe(5);
    expect(cycleIndex(0, 1, 0)).toBe(0);
  });
  it("isEditableTarget", () => {
    expect(isEditableTarget({ tagName: "input" } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: "BUTTON" } as unknown as EventTarget)).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});
