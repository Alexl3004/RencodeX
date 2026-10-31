import { describe, it, expect } from "vitest";
import { DEFAULT_APPEARANCE, sanitizeAppearance } from "../appearance/appearanceModel";

describe("sanitizeAppearance › systemAccent (accent « couleur de Windows »)", () => {
  it("désactivé par défaut : rien ne change sans action de l'utilisateur", () => {
    expect(DEFAULT_APPEARANCE.systemAccent).toBe(false);
    expect(sanitizeAppearance(null).systemAccent).toBe(false);
    expect(sanitizeAppearance({}).systemAccent).toBe(false);
  });

  it("anciennes configurations (sans la clé) : désactivé", () => {
    expect(sanitizeAppearance({ uiScale: 110, density: "compact" }).systemAccent).toBe(false);
  });

  it("seul `true` active l'option ; toute autre valeur la désactive", () => {
    expect(sanitizeAppearance({ systemAccent: true }).systemAccent).toBe(true);
    for (const v of [false, "true", 1, null, undefined, {}]) {
      expect(sanitizeAppearance({ systemAccent: v }).systemAccent).toBe(false);
    }
  });
});
