import { describe, it, expect } from "vitest";
import { DEFAULT_APPEARANCE, cssVars, sanitizeAppearance } from "../appearance/appearanceModel";

describe("sanitizeAppearance › systemAccent (accent « couleur de Windows »)", () => {
  it("sanitizeAppearance › systemAccent (accent « couleur de Windows »)", () => {
    // désactivé par défaut : rien ne change sans action de l'utilisateur
    {
      expect(DEFAULT_APPEARANCE.systemAccent).toBe(false);
      expect(sanitizeAppearance(null).systemAccent).toBe(false);
      expect(sanitizeAppearance({}).systemAccent).toBe(false);
    }
    // anciennes configurations (sans la clé) : désactivé
    {
      expect(sanitizeAppearance({ uiScale: 110, density: "compact" }).systemAccent).toBe(false);
    }
    // seul `true` active l'option ; toute autre valeur la désactive
    {
      expect(sanitizeAppearance({ systemAccent: true }).systemAccent).toBe(true);
      for (const v of [false, "true", 1, null, undefined, {}]) {
        expect(sanitizeAppearance({ systemAccent: v }).systemAccent).toBe(false);
      }
    }
  });
});

describe("listLines (lignes de la liste de fichiers)", () => {
  it("listLines (lignes de la liste de fichiers)", () => {
    // deux lignes par défaut ; une valeur enregistrée « one » ou « two » est reprise
    {
      expect(DEFAULT_APPEARANCE.listLines).toBe("two");
      expect(sanitizeAppearance(null).listLines).toBe("two");
      expect(sanitizeAppearance({ listLines: "one" }).listLines).toBe("one");
      expect(sanitizeAppearance({ listLines: "two" }).listLines).toBe("two");
      for (const v of ["", "single", 1, null, {}]) expect(sanitizeAppearance({ listLines: v }).listLines).toBe("two");
    }
    // pilote la hauteur d'une ligne, combinée à la densité
    {
      const two = cssVars({ ...DEFAULT_APPEARANCE, listLines: "two" });
      const one = cssVars({ ...DEFAULT_APPEARANCE, listLines: "one" });
      expect(two["--row-h-done"]).toBe("56px");
      expect(one["--row-h-done"]).toBe("32px");
      expect(cssVars({ ...DEFAULT_APPEARANCE, listLines: "one", density: "compact" })["--row-h-done"]).toBe("27.2px");
    }
  });
});

describe("vue grille et densité", () => {
  it("la taille des cellules suit la densité", () => {
    expect(cssVars({ ...DEFAULT_APPEARANCE, density: "normal" })["--cell-min"]).toBe("300px");
    expect(cssVars({ ...DEFAULT_APPEARANCE, density: "compact" })["--cell-min"]).toBe("255px");
    expect(cssVars({ ...DEFAULT_APPEARANCE, density: "comfortable" })["--cell-thumb"]).toBe("110.4px");
  });
});
